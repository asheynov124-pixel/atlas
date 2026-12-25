// SHARED CONTRACT (signatures) — implementation owned by the design-shell agent.
// Every screen reads app-wide state from `AppModel` via `@Environment(AppModel.self)`.

import SwiftUI
import UIKit
import Observation
import os

enum MainTab: String, Hashable, CaseIterable {
    case library, collections, studio, search
}

/// Something a screen wants to open over everything else.
enum AppSheet: Identifiable, Equatable {
    case importer               // photo picker + progress + delete-originals prompt
    case camera                 // private camera
    case settings
    case recoveryKey(isFirstKey: Bool)  // a new Recovery Key, start to finish (notice after an unlock)
    case editor(UUID)           // on-device touch-up editor for an item
    case studioComposer(UUID?)  // generator, optionally seeded with an item to edit / animate
    case nightShift([UUID])     // restyle on the paired Mac overnight (sheet)
    case multiverse(UUID?)      // one prompt → several providers, optionally seeded with a photo (full-screen cover)
    case bringToLife(UUID)      // "✦ Bring to life" for a photo (sheet)
    var id: String {
        switch self {
        case .importer: return "importer"
        case .camera: return "camera"
        case .settings: return "settings"
        case .recoveryKey: return "recovery-key"
        case .editor(let id): return "editor-\(id)"
        case .studioComposer(let id): return "composer-\(id?.uuidString ?? "new")"
        case .nightShift: return "nightshift"
        case .multiverse(let id): return "multiverse-\(id?.uuidString ?? "new")"
        case .bringToLife(let id): return "bring-to-life-\(id.uuidString)"
        }
    }
}

/// Erase Everything destroyed the vaults and keys, but an exported backup file is still there. The next launch tries
/// again.
struct BackupsNotErased: Error {}

@MainActor
@Observable
final class AppModel {
    let lock: LockManager
    /// Non-nil only while unlocked.
    private(set) var store: VaultStore? = nil
    private(set) var importer: ImportCoordinator? = nil
    private(set) var indexer: SearchIndexer? = nil

    var selectedTab: MainTab = .library
    var sheet: AppSheet? = nil
    /// Covers the UI when the app is not active (app switcher, Control Centre) or screen recording is on.
    /// Mirrored into `PrivacyShieldWindow`, a window above every sheet, cover, alert and share sheet.
    var isPrivacyShieldVisible: Bool = false
    /// A transient banner ("214 items secured", "Saved to Studio").
    var toast: String? = nil

    /// Demo mode (launch argument `-SanctumDemo`): isolated temp vault, PIN "1470", seeded with sample media.
    let isDemo: Bool
    /// Where exported backups wait to be saved or shared.
    let backups: BackupFolder

    // MARK: Shell state (design-shell additions)

    /// True while demo mode prepares its vault at launch; RootView shows a splash meanwhile.
    private(set) var isBootstrapping: Bool = false
    /// Set by onboarding before `lock.setUp` so RootView keeps showing onboarding (Recovery Key step)
    /// even though the vault is already unlocked.
    var isCompletingOnboarding: Bool = false
    /// The user chose a new PIN after a recovery-key / passcode unlock in this session.
    private(set) var hasChosenNewPIN: Bool = false
    /// Screen recording or mirroring is active.
    private(set) var isScreenCaptured: Bool = false

    static let demoPIN = "1470"

    @ObservationIgnored private var isOpening = false
    /// A newer unlock arrived while an open was running and asked to start background work (LOCK-13).
    @ObservationIgnored private var reopenStartsBackgroundWork = false
    /// Bumped by every lock, failed open and erase. An open that started under an older generation abandons
    /// its store after any await instead of installing it (LOCK-05).
    @ObservationIgnored private var sessionGeneration = 0
    @ObservationIgnored private var isSceneActive = true
    /// The scene is in `.background` (set with `backgroundedAt`, cleared on return to `.active`).
    @ObservationIgnored private var isSceneInBackground = false
    /// An unlock finished while the scene was inactive (the Face ID or passcode sheet going away): the store opens
    /// on the next activation instead (LOCK-12).
    @ObservationIgnored private var opensWhenActive = false
    @ObservationIgnored private var backgroundedAt: Date? = nil
    /// The auto-lock delay in force when the app went to the background.
    @ObservationIgnored private var backgroundGraceSeconds = 0
    @ObservationIgnored private var autoLockTask: Task<Void, Never>? = nil
    @ObservationIgnored private var graceActivity: BackgroundActivity? = nil
    @ObservationIgnored private var indexTask: Task<Void, Never>? = nil
    /// Share-sheet / Night shift drops, then the Mac Mirror catch-up, after an unlock (cancelled on lock).
    @ObservationIgnored private var inboxTask: Task<Void, Never>? = nil
    @ObservationIgnored private var toastToken = UUID()
    @ObservationIgnored private var shieldState = PrivacyShieldState()
    @ObservationIgnored private var biometricGate = BiometricAutoPromptGate()
    @ObservationIgnored private var shieldWindow: PrivacyShieldWindow? = nil
    @ObservationIgnored private var systemObservers: [NSObjectProtocol] = []
    /// False for test instances: no shield window, no UIKit presentation walk, no notification observers.
    private let attachesToSystem: Bool
    private let logger = Logger(subsystem: "app.sanctum", category: "app")

    init(isDemo: Bool = ProcessInfo.processInfo.arguments.contains("-SanctumDemo")) {
        self.isDemo = isDemo
        self.attachesToSystem = true
        self.backups = isDemo ? .temporary("sanctum-demo-backups") : .documents
        let arguments = ProcessInfo.processInfo.arguments
        if isDemo {
            let root = FileManager.default.temporaryDirectory.appendingPathComponent("sanctum-demo", isDirectory: true)
            if arguments.contains("-SanctumDemoOnboarding") {
                try? FileManager.default.removeItem(at: root)
            }
            try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
            self.lock = LockManager(rootDirectory: root)
            let startsAtOnboarding = arguments.contains("-SanctumDemoOnboarding")
            let startsUnlocked = arguments.contains("-SanctumDemoUnlocked")
            if !startsAtOnboarding {
                isBootstrapping = true
                Task { [weak self] in
                    await self?.bootstrapDemo(startUnlocked: startsUnlocked)
                }
            }
        } else {
            self.lock = LockManager()
        }
        attachToSystem()
    }

    /// Unit tests: an AppModel over an injected LockManager, detached from scenes, windows and notifications, with
    /// its own folder for exported backups.
    init(lock: LockManager, isDemo: Bool = false, attachesToSystem: Bool = false, backups: BackupFolder? = nil) {
        self.isDemo = isDemo
        self.attachesToSystem = attachesToSystem
        self.backups = backups ?? .temporary("sanctum-test-backups-\(UUID().uuidString)")
        self.lock = lock
    }

    /// The pairings, API keys, share-sheet inbox, panic and disguise switches outside the vault folder belong to the
    /// real vault. Demo mode runs over a throwaway vault and test instances over a temporary one: neither clears them.
    private var ownsDeviceState: Bool { attachesToSystem && !isDemo }

    var isUnlocked: Bool {
        if case .unlocked = lock.state { return true }
        return false
    }

    // MARK: Contract

    /// Call after any successful unlock: builds store/importer/indexer and loads the index.
    /// An unlock that finished in the background, or while the screen is being recorded with "Lock when screen
    /// recording" on, locks again instead of opening; one that finished while the scene was inactive opens on the
    /// next activation (LOCK-12). Onboarding's own open is exempt.
    func didUnlock() async {
        if needsOpen {
            switch sessionOpenDecision {
            case .open:
                break
            case .waitUntilActive:
                opensWhenActive = true
                return
            case .lockInBackground:
                lockNow()
                return
            case .lockForScreenCapture:
                lockNow()
                showToast("Stop screen recording to open Sanctum", evenWhenLocked: true)
                Haptics.warning()
                return
            }
        }
        opensWhenActive = false
        await openSession(startBackgroundWork: true)
    }

    private var sessionOpenDecision: SessionOpenPolicy.Decision {
        SessionOpenPolicy.decide(isCompletingOnboarding: isCompletingOnboarding,
                                 sceneIsActive: isSceneActive,
                                 sceneIsInBackground: isSceneInBackground,
                                 isScreenCaptured: isScreenCaptured,
                                 locksOnScreenCapture: locksOnScreenRecording)
    }

    /// Locks immediately: tears down store, wipes plaintext temp, clears caches.
    func lockNow() {
        sessionGeneration &+= 1
        opensWhenActive = false
        // Background time so tearDown (flush, cache drop, plaintext wipe) finishes even when the lock starts as
        // the app leaves the foreground and iOS is about to suspend it (PRIV-3). Begun before the grace period's
        // task ends, so there is no moment without one. If even this runs out, the shared plaintext area goes
        // synchronously: those are decrypted originals (shares, exports, Studio results).
        let activity: BackgroundActivity? = (attachesToSystem && store != nil)
            ? BackgroundActivity(name: "sanctum.lock", onExpiration: { VaultFiles.wipePlaintextArea() })
            : nil
        autoLockTask?.cancel()
        autoLockTask = nil
        endGraceActivity()
        indexTask?.cancel()
        indexTask = nil
        inboxTask?.cancel()
        inboxTask = nil
        // A Mac Mirror run the user (or the unlock) started stops with the vault; a night-time background run,
        // which only reads ciphertext, is left alone.
        if attachesToSystem { MirrorEngine.shared.cancelForegroundRun() }
        indexer?.cancel()
        // Feature prints, captions and embeddings leave memory with the key (saved sealed first).
        Intelligence.stop()
        importer?.cancel()
        // Every UIKit presentation (sheets, covers, alerts, share sheets) goes at once, without animation, so
        // nothing stays above the lock screen and no snapshot catches a cover halfway down (PRIV-2, LOCK-02).
        if attachesToSystem { dismissAllPresentations() }
        if let store {
            Task {
                await store.tearDown()
                activity?.end()
            }
        }
        var transaction = Transaction()
        transaction.disablesAnimations = true
        withTransaction(transaction) {
            sheet = nil
            // A banner about this vault must not stay above the lock screen or the calculator cover.
            clearToast()
        }
        store = nil
        importer = nil
        indexer = nil
        hasChosenNewPIN = false
        isCompletingOnboarding = false
        StudioPromptMemory.clear()
        biometricGate.arm()
        lock.lock()
        updateShield()
    }

    /// The lock screen asks before auto-prompting Face ID: true at most once per lock event or foreground
    /// activation, only while the app is active, and never right after a failed open (LOCK-10, LOCK-11).
    func consumeBiometricAutoPrompt() -> Bool {
        // While the screen is recorded with "Lock when screen recording" on, an unlock can't open the vault
        // (LOCK-12): auto-prompting would loop prompt → unlock → lock → prompt. The gate stays armed for later.
        if isScreenCaptured, !isCompletingOnboarding, locksOnScreenRecording { return false }
        let appIsActive = attachesToSystem ? UIApplication.shared.applicationState == .active : isSceneActive
        return biometricGate.consume(appIsActive: appIsActive)
    }

    /// `store` is still the open vault: nothing locked, erased or switched slots since it was read. Work that
    /// outlives a screen (a mirror, a Night shift upload) checks this before it reports anything, because a toast
    /// would otherwise appear over the lock screen or the calculator cover.
    func isShowing(_ store: VaultStore?) -> Bool {
        guard let store else { return false }
        return isUnlocked && self.store === store
    }

    /// Banners are about the open vault, so nothing is shown once it has locked: work that ends late stays silent.
    /// `evenWhenLocked` is for the few that explain the lock screen itself and name nothing in a vault. Work that
    /// outlives a screen also checks `isShowing(_:)`, because another vault may be open by then.
    func showToast(_ text: String, evenWhenLocked: Bool = false) {
        guard evenWhenLocked || isUnlocked else { return }
        let token = UUID()
        toastToken = token
        toast = text
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(2.4))
            guard let self, self.toastToken == token else { return }
            self.toast = nil
        }
    }

    private func clearToast() {
        toastToken = UUID()
        toast = nil
    }

    // MARK: Session

    /// Opens the store for `lock.session`. A call that arrives while another open is running is not
    /// dropped: the running open re-checks the lock state when it finishes and opens whatever session is
    /// current by then (LOCK-13).
    private func openSession(startBackgroundWork: Bool) async {
        guard !isOpening else {
            reopenStartsBackgroundWork = reopenStartsBackgroundWork || startBackgroundWork
            return
        }
        isOpening = true
        defer { isOpening = false }

        var startsWork = startBackgroundWork
        var attempts = 0
        repeat {
            await openCurrentSession(startBackgroundWork: startsWork)
            startsWork = startsWork || reopenStartsBackgroundWork
            reopenStartsBackgroundWork = false
            attempts += 1
        } while needsOpen && attempts < 4
    }

    /// Unlocked, but no store is open for the current session.
    private var needsOpen: Bool {
        guard isUnlocked, let session = lock.session else { return false }
        return store?.session.directory != session.directory
    }

    /// One attempt. Re-checks the lock state after every await and abandons the store if anything changed
    /// (LOCK-05): a lock, a failed open or an unlock into another slot bumps or changes the session.
    private func openCurrentSession(startBackgroundWork: Bool) async {
        guard isUnlocked, let session = lock.session else { return }
        // Disguise and panic switches changed from the decoy were only on loan (DeviceSwitchLoan).
        if session.slot == .primary { DeviceSwitchLoan.returnToOwner() }
        if let existing = store {
            if existing.session.directory == session.directory { return }
            closeStoreForSessionChange()
        }
        let generation = sessionGeneration

        let store = VaultStore(session: session)
        do {
            try await store.load()
        } catch {
            logger.error("Vault index failed to load: \(String(describing: error), privacy: .private)")
            await store.tearDown()
            // Report the failure only if nothing else happened meanwhile (a lock, or another unlock).
            guard isCurrentSession(session, generation) else { return }
            sessionGeneration &+= 1
            biometricGate.disarm()   // no Face ID loop: prompt → open fails → new lock screen → prompt (LOCK-10)
            lock.lock()
            updateShield()
            showToast("Sanctum couldn't open your vault. Try again.", evenWhenLocked: true)
            Haptics.error()
            return
        }
        // The user may have locked (or backgrounded, or unlocked another slot) while the index was decrypting.
        guard isCurrentSession(session, generation) else {
            await store.tearDown()
            return
        }

        self.store = store
        mirrorLockSettings(from: store)
        if session.slot == .decoy, let switches = store.settings.ownSwitches?.device {
            DeviceSwitchLoan.lend(switches)
        }
        importer = ImportCoordinator(store: store)
        let indexer = SearchIndexer(store: store)
        self.indexer = indexer
        StudioPromptMemory.open()

        // From here on the store is installed: a lockNow during an await tears it down and nils it, so the
        // checks below just stop.
        if isDemo, session.slot == .primary, store.allItems.isEmpty {
            await DemoSeeder.seed(store)
            guard isCurrentStore(store, generation) else { return }
        }

        await importIntruderPhotos(into: store)
        guard isCurrentStore(store, generation) else { return }
        updateShield()

        // Sealed drops from the share sheet and Night shift results from the Mac, then the Mac Mirror catch-up.
        // Never delays the library: the network part runs after the store is installed, and a lock cancels it.
        // Test instances (not attached to the system) skip it: it touches the App Group and the network. So does
        // demo mode: its throwaway vault must never publish its inbox key over the real vault's in the App Group.
        inboxTask?.cancel()
        inboxTask = nil
        if attachesToSystem, !isDemo {
            inboxTask = Task { [weak self] in
                guard let self, self.isCurrentStore(store, generation) else { return }
                let collected = await InboxImporter.runAfterUnlock(store: store)
                guard !Task.isCancelled, self.isCurrentStore(store, generation) else { return }
                if collected > 0 {
                    self.showToast(collected == 1 ? "1 item arrived in your vault" : "\(collected) items arrived in your vault")
                }
                await MirrorEngine.shared.mirrorIfDue(store: store)
            }
        }

        indexTask?.cancel()
        indexTask = nil
        if startBackgroundWork, store.settings.searchIndexingEnabled {
            indexTask = Task(priority: .low) { [weak self] in
                guard let self, self.isCurrentStore(store, generation) else { return }
                await indexer.indexPendingItems()
            }
        }

        // On-device feature prints (Clean Up, Similar) and captions, in the background.
        if startBackgroundWork, attachesToSystem {
            Intelligence.start(store: store)
        }
    }

    private func isCurrentSession(_ session: VaultSession, _ generation: Int) -> Bool {
        generation == sessionGeneration && isUnlocked && lock.session?.directory == session.directory
    }

    private func isCurrentStore(_ store: VaultStore, _ generation: Int) -> Bool {
        generation == sessionGeneration && isUnlocked && self.store === store
    }

    /// Defensive: a store is open for a different session than the lock now reports.
    private func closeStoreForSessionChange() {
        sessionGeneration &+= 1
        indexTask?.cancel()
        indexTask = nil
        inboxTask?.cancel()
        inboxTask = nil
        if attachesToSystem { MirrorEngine.shared.cancelForegroundRun() }
        indexer?.cancel()
        Intelligence.stop()
        importer?.cancel()
        if let store {
            Task { await store.tearDown() }
        }
        store = nil
        importer = nil
        indexer = nil
        clearToast()
        StudioPromptMemory.clear()
    }

    private func importIntruderPhotos(into store: VaultStore) async {
        // The sealed originals stay on disk until the imported copies are durably in the index (LOCK-06, CK-11):
        // a lock or a store error mid-import leaves them for the next unlock.
        let photos = lock.takeIntruderPhotos()
        guard !photos.isEmpty else { return }
        var imported: [(photo: IntruderPhoto, itemID: UUID)] = []
        for photo in photos {
            let metadata = ImportMetadata(kind: .photo, uti: "public.jpeg", source: .intruder, createdAt: photo.date)
            do {
                let item = try await store.add(data: photo.jpeg, metadata: metadata)
                imported.append((photo: photo, itemID: item.id))
            } catch {
                logger.error("Break-in photo import failed: \(String(describing: error), privacy: .private)")
            }
        }
        guard !imported.isEmpty else { return }
        do {
            try await store.flushDurably(verifying: imported.map { $0.itemID })
            // Only delete from the slot the photos were read from; a lock or slot change since then keeps them.
            if lock.session?.directory == store.session.directory {
                lock.confirmIntruderPhotosImported(imported.map { $0.photo })
            }
        } catch {
            logger.error("Break-in photos not yet saved: \(String(describing: error), privacy: .private)")
        }
        guard isShowing(store) else { return }   // locked, or another vault opened, during the import
        Haptics.warning()
        showToast("Someone tried to open Sanctum")
    }

    private func bootstrapDemo(startUnlocked: Bool) async {
        defer { isBootstrapping = false }
        if lock.state == .needsSetup {
            do {
                _ = try await lock.setUp(pin: Self.demoPIN, enableBiometrics: false, enablePasscodeFallback: false)
                lock.confirmRecoveryKeySaved()   // the demo's throwaway key is nobody's to save
            } catch {
                logger.error("Demo vault setup failed: \(String(describing: error), privacy: .public)")
                return
            }
        }
        if lock.state == .locked {
            let result = await lock.unlock(pin: Self.demoPIN)
            guard result == .success else { return }
        }
        guard isUnlocked else { return }
        // Seeds on first launch (idempotent: only when the vault is empty).
        await openSession(startBackgroundWork: startUnlocked)
        if !startUnlocked {
            lockNow()
        }
    }

    // MARK: Shell helpers (design-shell additions)

    /// The owner has passed onboarding's Recovery Key check.
    func finishOnboarding() async {
        lock.confirmRecoveryKeySaved()
        await didUnlock()
        isCompletingOnboarding = false
    }

    func newPINChosen() {
        hasChosenNewPIN = true
    }

    /// RootView forwards scene phase changes here: privacy shield and auto-lock.
    func scenePhaseChanged(to phase: ScenePhase) {
        switch phase {
        case .active:
            sceneDidBecomeActive()
        case .inactive:
            isSceneActive = false
        case .background:
            sceneDidEnterBackground()
        @unknown default:
            break
        }
        updateShield()
    }

    /// Returning to the foreground: lock first (if the grace period ran out), then let the shield come down,
    /// so the lock screen is already in place underneath it.
    private func sceneDidBecomeActive() {
        autoLockTask?.cancel()
        autoLockTask = nil
        endGraceActivity()
        if AutoLockPolicy.shouldLockOnReturn(backgroundedAt: backgroundedAt, now: Date(),
                                             graceSeconds: backgroundGraceSeconds,
                                             isUnlocked: isUnlocked,
                                             isCompletingOnboarding: isCompletingOnboarding) {
            lockNow()
        }
        backgroundedAt = nil
        isSceneActive = true
        isSceneInBackground = false
        // An unlock that finished while the Face ID / passcode sheet was going away opens now (LOCK-12).
        if opensWhenActive {
            opensWhenActive = false
            if isUnlocked {
                Task { [weak self] in await self?.didUnlock() }
            }
        }
    }

    private func sceneDidEnterBackground() {
        isSceneActive = false
        isSceneInBackground = true
        // Re-arms the night-time Mac Mirror request (only when automatic mirroring is on and a Mac is paired).
        if attachesToSystem { MirrorBackground.scheduleIfEnabled() }
        biometricGate.arm()   // one Face ID auto-prompt per foreground activation
        if backgroundedAt == nil { backgroundedAt = Date() }
        guard isUnlocked else {
            // A PIN, Face ID or passcode check still running must not open the vault once it finishes (LOCK-12).
            lock.cancelPendingUnlocks()
            return
        }
        guard !isCompletingOnboarding else { return }
        let seconds = autoLockSeconds
        backgroundGraceSeconds = seconds
        if AutoLockPolicy.locksImmediatelyOnBackground(graceSeconds: seconds) {
            lockNow()
            return
        }
        // Grace period. It lasts only while iOS grants background time: a suspended process must never hold the
        // MasterKey, decrypted caches or plaintext temp (PRIV-3, CK-6). So the vault locks a few seconds before the
        // allowance runs out, and at the latest in the expiration handler; with no background time at all it locks
        // now. The timestamp check on return enforces the chosen delay. Locking the device locks at once (CK-6).
        // Plaintext temp is not wiped at the start of the grace period: in-flight vault work stages there.
        graceActivity?.end()
        graceActivity = nil
        var backgroundTimeRemaining = TimeInterval.infinity
        if attachesToSystem {
            let activity = BackgroundActivity(name: "sanctum.autolock", onExpiration: { [weak self] in
                self?.backgroundTimeExpired()
            })
            graceActivity = activity
            backgroundTimeRemaining = activity.isRunning ? UIApplication.shared.backgroundTimeRemaining : 0
        }
        let delay = AutoLockPolicy.lockDelayInBackground(graceSeconds: seconds,
                                                         backgroundTimeRemaining: backgroundTimeRemaining)
        guard delay > 0 else {
            lockNow()
            return
        }
        let rechecksBackgroundTime = attachesToSystem
        autoLockTask?.cancel()
        autoLockTask = Task { [weak self] in
            var remaining = delay
            while remaining > 0 {
                // Right at the switch to the background iOS can still report the foreground's unlimited
                // allowance, so the remaining background time is read again every second (PRIV-3).
                let step = rechecksBackgroundTime ? min(remaining, 1) : remaining
                try? await Task.sleep(for: .seconds(step))
                guard !Task.isCancelled, let self, self.backgroundedAt != nil, self.isUnlocked else { return }
                remaining -= step
                if rechecksBackgroundTime, remaining > 0 {
                    let allowed = AutoLockPolicy.lockDelayInBackground(
                        graceSeconds: Int(remaining.rounded(.up)),
                        backgroundTimeRemaining: UIApplication.shared.backgroundTimeRemaining)
                    remaining = min(remaining, allowed)
                }
            }
            guard !Task.isCancelled, let self, self.backgroundedAt != nil, self.isUnlocked else { return }
            self.lockNow()
        }
    }

    /// iOS is about to suspend Sanctum while a grace period is still running: lock before it does (PRIV-3, CK-6).
    private func backgroundTimeExpired() {
        guard backgroundedAt != nil, isUnlocked, !isCompletingOnboarding else { return }
        lockNow()
        // tearDown may not get to run before suspension: the decrypted originals in the shared plaintext area go now.
        VaultFiles.wipePlaintextArea()
    }

    private func endGraceActivity() {
        graceActivity?.end()
        graceActivity = nil
    }

    /// RootView forwards `UIScreen.isCaptured` changes here.
    func screenCaptureChanged(_ captured: Bool) {
        isScreenCaptured = captured
        if captured, !isCompletingOnboarding, locksOnScreenRecording {
            if isUnlocked {
                lockNow()
            } else {
                // A PIN or Face ID check still running must not open the vault during the recording (LOCK-12).
                lock.cancelPendingUnlocks()
            }
        }
        updateShield()
    }

    /// The open vault's setting, or before it is open the primary vault's mirrored one (on by default).
    private var locksOnScreenRecording: Bool {
        store?.settings.lockOnScreenRecording ?? lock.lockOnScreenRecording
    }

    /// Destroys every vault, key and Keychain item, then returns to onboarding.
    /// Refused from a decoy session: the decoy must never be able to destroy the real vault (DL-7).
    func eraseEverything() async throws {
        if lock.session?.slot == .decoy {
            throw LockManagerError.unavailableInThisVault
        }
        // An export that finished after the erase would leave a copy of the vault behind.
        await BackupExports.stop()
        sessionGeneration &+= 1
        opensWhenActive = false
        autoLockTask?.cancel()
        autoLockTask = nil
        endGraceActivity()
        indexTask?.cancel()
        indexTask = nil
        inboxTask?.cancel()
        inboxTask = nil
        indexer?.cancel()
        Intelligence.stop()
        importer?.cancel()
        if let store { await store.tearDown() }
        sheet = nil
        clearToast()
        store = nil
        importer = nil
        indexer = nil
        hasChosenNewPIN = false
        StudioPromptMemory.clear()
        // The extras' state outside the vault folder goes too.
        await eraseExtrasState()
        // The vaults and the exported backups are erased independently: one that can't be deleted never saves the
        // other. The error comes last, once everything that can go is gone.
        let folder = backups
        let backupsErased = await Task.detached(priority: .userInitiated) { () -> Bool in
            do { try folder.removeAll() } catch { return false }
            return true
        }.value
        if ownsDeviceState { UserDefaults.standard.set(!backupsErased, forKey: Self.eraseBackupsAgainKey) }
        do {
            try lock.eraseEverything()
        } catch {
            // Back to the lock screen, where the owner can get in and try again.
            lock.lock()
            updateShield()
            throw error
        }
        updateShield()
        if !backupsErased { throw BackupsNotErased() }
    }

    private static let eraseBackupsAgainKey = "backups.eraseAgain"

    /// At launch: finishes an erase that couldn't delete the exported backups, and drops forgotten ones.
    private func cleanUpBackupsAtLaunch() {
        let folder = backups
        let retryKey = Self.eraseBackupsAgainKey
        let erasesAll = !isDemo && UserDefaults.standard.bool(forKey: retryKey)
        Task.detached(priority: .utility) {
            guard erasesAll else {
                folder.cleanUpAtLaunch()
                return
            }
            if (try? folder.removeAll()) != nil {
                UserDefaults.standard.removeObject(forKey: retryKey)
            }
        }
    }

    /// Everything the extras keep outside the vault folder: every slot's Mac pairing (Keychain token, host),
    /// Studio computer addresses and Studio API keys, the per-slot mirror ids and run records, the mirror hash caches (a path list of the old vault), the background mirror
    /// request, Night shift job lists, the share extension's inbox key and any drops sealed to it, and the panic
    /// and disguise switches. A new vault set up afterwards starts clean: the extension can't keep sealing to the
    /// old key and the night mirror can't overwrite the old Mac copy under the old mirror id.
    private func eraseExtrasState() async {
        guard ownsDeviceState else { return }
        await MirrorEngine.shared.eraseLocalState()
        HarborSettings.clearAll()
        LocalBackendSettings.clearAll()
        APIKeyStore.clearAll()
        HarborVaultID.clearAll()
        NightShiftClient.forgetAll()
        InboxImporter.eraseSharedState()
        PanicSettings.resetToDefaults()
        DisguiseSettings.resetToDefaults()
        DeviceSwitchLoan.forget()
    }

    /// After the decoy vault is removed: forgets the per-slot state the extras kept for it outside the vault
    /// folder (its Mac pairing, Studio addresses and API keys, mirror id, mirror run record and hash cache, Night
    /// shift jobs) and its exported backups, so a decoy created later starts like a new vault and never mirrors over
    /// the old one's copy on the Mac. The primary's are untouched.
    func eraseExtrasState(for slot: VaultSlot) async {
        guard slot != .primary else { return }
        await BackupExports.stop(for: slot)
        do {
            try backups.removeAll(for: slot)
        } catch {
            logger.error("Exported backups not deleted: \(String(describing: error), privacy: .private)")
        }
        guard ownsDeviceState else { return }
        await MirrorEngine.shared.eraseLocalState(for: slot)
        HarborSettings.clear(slot: slot)
        LocalBackendSettings.clear(slot: slot)
        APIKeyStore.clear(slot: slot)
        HarborVaultID.clear(slot: slot)
        NightShiftClient.forgetAll(slot: slot)
    }

    /// Break-in photo settings live in the encrypted VaultSettings, but LockManager needs them while locked.
    /// Only the primary vault's settings count (the decoy must not be able to switch capture off).
    func mirrorLockSettings(from store: VaultStore) {
        guard store.session.slot == .primary else { return }
        lock.intruderCaptureEnabled = store.settings.intruderCaptureEnabled
        lock.intruderAttemptThreshold = store.settings.intruderAttemptThreshold
        lock.lockOnScreenRecording = store.settings.lockOnScreenRecording
    }

    private var autoLockSeconds: Int {
        store?.settings.autoLockSeconds ?? 0
    }

    // MARK: Privacy shield and system hooks

    /// Something private can be on screen: an open vault (including any sheet over it) or onboarding's
    /// Recovery Key step. The lock screen, splash and early onboarding are not.
    private var showsPrivateContent: Bool {
        !isBootstrapping && (isUnlocked || isCompletingOnboarding)
    }

    private func updateShield() {
        let isPrivate = showsPrivateContent
        shieldState.update(sceneIsActive: isSceneActive, showsPrivateContent: isPrivate)
        let hidesForCapture = isScreenCaptured && (store?.settings.lockOnScreenRecording ?? true)
        let visible = shieldState.isVisible(sceneIsActive: isSceneActive, showsPrivateContent: isPrivate,
                                            hidesForCapture: hidesForCapture)
        if isPrivacyShieldVisible != visible {
            isPrivacyShieldVisible = visible
        }
        if visible {
            shieldWindow?.show(isScreenCaptured: isScreenCaptured)
        } else {
            shieldWindow?.hide()
        }
    }

    private func attachToSystem() {
        // Plaintext left behind by a previous run (crash, jetsam, suspension) goes at launch.
        VaultFiles.wipeAllPlaintextTemp()
        cleanUpBackupsAtLaunch()
        StudioPromptMemory.purgeLegacyDefaults()
        shieldWindow = PrivacyShieldWindow()
        LibrarySharePresenter.currentStore = { [weak self] in self?.store }

        let center = NotificationCenter.default
        systemObservers = [
            // Synchronously, before the app-switcher card or the background snapshot is taken.
            center.addObserver(forName: UIScene.willDeactivateNotification, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    self?.sceneWillDeactivate()
                    return
                }
            },
            // The matching activation, in case SwiftUI's scenePhase never left .active for a brief deactivation
            // (a system sheet): an unlock waiting for activation must not wait forever (LOCK-12). Idempotent with
            // the scenePhase path.
            center.addObserver(forName: UIScene.didActivateNotification, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    self?.sceneDidActivate()
                    return
                }
            },
            // The device is locking: lock now, whatever the auto-lock grace period (CK-6).
            center.addObserver(forName: UIApplication.protectedDataWillBecomeUnavailableNotification,
                               object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    self?.deviceWillLock()
                    return
                }
            },
            // The device was unlocked again while Sanctum sat in its grace period: it had been locked meanwhile.
            center.addObserver(forName: UIApplication.protectedDataDidBecomeAvailableNotification,
                               object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    self?.deviceDidUnlock()
                    return
                }
            },
        ]
    }

    private func sceneWillDeactivate() {
        isSceneActive = false
        updateShield()
    }

    private func sceneDidActivate() {
        guard !isSceneActive else { return }
        scenePhaseChanged(to: .active)
    }

    private func deviceWillLock() {
        guard isUnlocked else {
            // A PIN or Face ID check still running must not open the vault on a locking phone (LOCK-12).
            lock.cancelPendingUnlocks()
            return
        }
        // Onboarding is exempt: its one-time Recovery Key must survive the phone auto-locking while the
        // owner writes it down (LOCK-09).
        guard !isCompletingOnboarding else { return }
        lockNow()
    }

    private func deviceDidUnlock() {
        guard isUnlocked, !isCompletingOnboarding, backgroundedAt != nil else { return }
        lockNow()
    }

    /// Dismisses every presented view controller in every window (SwiftUI sheets and covers, alerts,
    /// UIActivityViewController), without animation.
    private func dismissAllPresentations() {
        for scene in UIApplication.shared.connectedScenes {
            guard let windowScene = scene as? UIWindowScene else { continue }
            for window in windowScene.windows where !(shieldWindow?.owns(window) ?? false) {
                guard let root = window.rootViewController, root.presentedViewController != nil else { continue }
                root.dismiss(animated: false)
            }
        }
    }

}
