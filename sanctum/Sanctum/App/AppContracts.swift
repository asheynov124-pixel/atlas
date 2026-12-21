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
    case editor(UUID)           // on-device touch-up editor for an item
    case studioComposer(UUID?)  // generator, optionally seeded with an item to edit / animate
    var id: String {
        switch self {
        case .importer: return "importer"
        case .camera: return "camera"
        case .settings: return "settings"
        case .editor(let id): return "editor-\(id)"
        case .studioComposer(let id): return "composer-\(id?.uuidString ?? "new")"
        }
    }
}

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
    @ObservationIgnored private var backgroundedAt: Date? = nil
    /// The auto-lock delay in force when the app went to the background.
    @ObservationIgnored private var backgroundGraceSeconds = 0
    @ObservationIgnored private var autoLockTask: Task<Void, Never>? = nil
    @ObservationIgnored private var graceActivity: BackgroundActivity? = nil
    @ObservationIgnored private var indexTask: Task<Void, Never>? = nil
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

    /// Unit tests: an AppModel over an injected LockManager, detached from scenes, windows and notifications.
    init(lock: LockManager) {
        self.isDemo = false
        self.attachesToSystem = false
        self.lock = lock
    }

    var isUnlocked: Bool {
        if case .unlocked = lock.state { return true }
        return false
    }

    // MARK: Contract

    /// Call after any successful unlock: builds store/importer/indexer and loads the index.
    func didUnlock() async {
        await openSession(startBackgroundWork: true)
    }

    /// Locks immediately: tears down store, wipes plaintext temp, clears caches.
    func lockNow() {
        sessionGeneration &+= 1
        autoLockTask?.cancel()
        autoLockTask = nil
        endGraceActivity()
        indexTask?.cancel()
        indexTask = nil
        indexer?.cancel()
        importer?.cancel()
        // Every UIKit presentation (sheets, covers, alerts, share sheets) goes at once, without animation, so
        // nothing stays above the lock screen and no snapshot catches a cover halfway down (PRIV-2, LOCK-02).
        if attachesToSystem { dismissAllPresentations() }
        if let store {
            // Background time so tearDown (flush, cache drop, plaintext wipe) finishes even when the lock starts
            // as the app leaves the foreground and iOS is about to suspend it (PRIV-3).
            let activity = attachesToSystem ? BackgroundActivity(name: "sanctum.lock") : nil
            Task {
                await store.tearDown()
                activity?.end()
            }
        }
        var transaction = Transaction()
        transaction.disablesAnimations = true
        withTransaction(transaction) {
            sheet = nil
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
        let appIsActive = attachesToSystem ? UIApplication.shared.applicationState == .active : isSceneActive
        return biometricGate.consume(appIsActive: appIsActive)
    }

    func showToast(_ text: String) {
        let token = UUID()
        toastToken = token
        toast = text
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(2.4))
            guard let self, self.toastToken == token else { return }
            self.toast = nil
        }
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
            showToast("Sanctum couldn't open your vault. Try again.")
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

        indexTask?.cancel()
        indexTask = nil
        if startBackgroundWork, store.settings.searchIndexingEnabled {
            indexTask = Task(priority: .low) { [weak self] in
                guard let self, self.isCurrentStore(store, generation) else { return }
                await indexer.indexPendingItems()
            }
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
        indexer?.cancel()
        importer?.cancel()
        if let store {
            Task { await store.tearDown() }
        }
        store = nil
        importer = nil
        indexer = nil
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
        Haptics.warning()
        showToast("Someone tried to open Sanctum")
    }

    private func bootstrapDemo(startUnlocked: Bool) async {
        defer { isBootstrapping = false }
        if lock.state == .needsSetup {
            do {
                _ = try await lock.setUp(pin: Self.demoPIN, enableBiometrics: false, enablePasscodeFallback: false)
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

    /// Onboarding finished showing the Recovery Key.
    func finishOnboarding() async {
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
    }

    private func sceneDidEnterBackground() {
        isSceneActive = false
        biometricGate.arm()   // one Face ID auto-prompt per foreground activation
        if backgroundedAt == nil { backgroundedAt = Date() }
        guard isUnlocked && !isCompletingOnboarding else { return }
        let seconds = autoLockSeconds
        backgroundGraceSeconds = seconds
        if AutoLockPolicy.locksImmediatelyOnBackground(graceSeconds: seconds) {
            lockNow()
            return
        }
        // Grace period. A suspended app runs no timers, so the timestamp check on return is what enforces the
        // delay (PRIV-3); the timer only covers the background time iOS grants. Locking the device locks at
        // once (CK-6). Plaintext temp is not wiped here: in-flight vault work (imports, saves) stages there.
        graceActivity?.end()
        graceActivity = attachesToSystem ? BackgroundActivity(name: "sanctum.autolock") : nil
        autoLockTask?.cancel()
        autoLockTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled, let self, self.backgroundedAt != nil, self.isUnlocked else { return }
            self.lockNow()
        }
    }

    private func endGraceActivity() {
        graceActivity?.end()
        graceActivity = nil
    }

    /// RootView forwards `UIScreen.isCaptured` changes here.
    func screenCaptureChanged(_ captured: Bool) {
        isScreenCaptured = captured
        if captured, isUnlocked, !isCompletingOnboarding, store?.settings.lockOnScreenRecording ?? true {
            lockNow()
        }
        updateShield()
    }

    /// Destroys every vault, key and Keychain item, then returns to onboarding.
    /// Refused from a decoy session: the decoy must never be able to destroy the real vault (DL-7).
    func eraseEverything() async throws {
        if lock.session?.slot == .decoy {
            throw LockManagerError.unavailableInThisVault
        }
        sessionGeneration &+= 1
        autoLockTask?.cancel()
        autoLockTask = nil
        endGraceActivity()
        indexTask?.cancel()
        indexTask = nil
        indexer?.cancel()
        importer?.cancel()
        if let store { await store.tearDown() }
        sheet = nil
        store = nil
        importer = nil
        indexer = nil
        hasChosenNewPIN = false
        StudioPromptMemory.clear()
        try lock.eraseEverything()
        updateShield()
    }

    /// Break-in photo settings live in the encrypted VaultSettings, but LockManager needs them while locked.
    /// Only the primary vault's settings count (the decoy must not be able to switch capture off).
    func mirrorLockSettings(from store: VaultStore) {
        guard store.session.slot == .primary else { return }
        lock.intruderCaptureEnabled = store.settings.intruderCaptureEnabled
        lock.intruderAttemptThreshold = store.settings.intruderAttemptThreshold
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

    private func deviceWillLock() {
        // Onboarding is exempt: its one-time Recovery Key must survive the phone auto-locking while the
        // owner writes it down (LOCK-09).
        guard isUnlocked, !isCompletingOnboarding else { return }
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
