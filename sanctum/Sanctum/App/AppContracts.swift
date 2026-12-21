// SHARED CONTRACT (signatures) — implementation owned by the design-shell agent.
// Every screen reads app-wide state from `AppModel` via `@Environment(AppModel.self)`.

import SwiftUI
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
    @ObservationIgnored private var isSceneActive = true
    @ObservationIgnored private var backgroundedAt: Date? = nil
    @ObservationIgnored private var autoLockTask: Task<Void, Never>? = nil
    @ObservationIgnored private var indexTask: Task<Void, Never>? = nil
    @ObservationIgnored private var toastToken = UUID()
    private let logger = Logger(subsystem: "app.sanctum", category: "app")

    init(isDemo: Bool = ProcessInfo.processInfo.arguments.contains("-SanctumDemo")) {
        self.isDemo = isDemo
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
        autoLockTask?.cancel()
        autoLockTask = nil
        indexTask?.cancel()
        indexTask = nil
        indexer?.cancel()
        importer?.cancel()
        if let store {
            Task { await store.tearDown() }
        }
        sheet = nil
        store = nil
        importer = nil
        indexer = nil
        hasChosenNewPIN = false
        isCompletingOnboarding = false
        lock.lock()
        updateShield()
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

    private func openSession(startBackgroundWork: Bool) async {
        guard !isOpening, let session = lock.session else { return }
        if let existing = store, existing.session.directory == session.directory { return }
        isOpening = true
        defer { isOpening = false }

        let store = VaultStore(session: session)
        do {
            try await store.load()
        } catch {
            logger.error("Vault index failed to load: \(String(describing: error), privacy: .private)")
            await store.tearDown()
            lock.lock()
            showToast("Sanctum couldn't open your vault. Try again.")
            Haptics.error()
            return
        }
        // The user may have locked (or backgrounded) while the index was decrypting.
        guard isUnlocked, lock.session?.directory == session.directory else {
            await store.tearDown()
            return
        }

        self.store = store
        mirrorLockSettings(from: store)
        importer = ImportCoordinator(store: store)
        let indexer = SearchIndexer(store: store)
        self.indexer = indexer

        if isDemo, session.slot == .primary, store.allItems.isEmpty {
            await DemoSeeder.seed(store)
        }

        await importIntruderPhotos(into: store)
        updateShield()

        if startBackgroundWork, store.settings.searchIndexingEnabled {
            indexTask = Task(priority: .low) {
                await indexer.indexPendingItems()
            }
        }
    }

    private func importIntruderPhotos(into store: VaultStore) async {
        let photos = lock.takeIntruderPhotos()
        guard !photos.isEmpty else { return }
        var imported = 0
        for photo in photos {
            let metadata = ImportMetadata(kind: .photo, uti: "public.jpeg", source: .intruder, createdAt: photo.date)
            do {
                try await store.add(data: photo.jpeg, metadata: metadata)
                imported += 1
            } catch {
                logger.error("Break-in photo import failed: \(String(describing: error), privacy: .private)")
            }
        }
        if imported > 0 {
            Haptics.warning()
            showToast("Someone tried to open Sanctum")
        }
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
            isSceneActive = true
            autoLockTask?.cancel()
            autoLockTask = nil
            if let since = backgroundedAt {
                backgroundedAt = nil
                if isUnlocked, Date().timeIntervalSince(since) >= Double(autoLockSeconds) {
                    lockNow()
                }
            }
        case .inactive:
            isSceneActive = false
        case .background:
            isSceneActive = false
            if backgroundedAt == nil { backgroundedAt = Date() }
            if isUnlocked && !isCompletingOnboarding {
                let seconds = autoLockSeconds
                if seconds <= 0 {
                    lockNow()
                } else {
                    autoLockTask?.cancel()
                    autoLockTask = Task { [weak self] in
                        try? await Task.sleep(for: .seconds(seconds))
                        guard !Task.isCancelled, let self, self.backgroundedAt != nil, self.isUnlocked else { return }
                        self.lockNow()
                    }
                }
            }
        @unknown default:
            break
        }
        updateShield()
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
    func eraseEverything() async throws {
        autoLockTask?.cancel()
        indexTask?.cancel()
        indexer?.cancel()
        importer?.cancel()
        if let store { await store.tearDown() }
        sheet = nil
        store = nil
        importer = nil
        indexer = nil
        hasChosenNewPIN = false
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

    private func updateShield() {
        let hidesForCapture = isScreenCaptured && (store?.settings.lockOnScreenRecording ?? true)
        isPrivacyShieldVisible = !isSceneActive || hidesForCapture
    }
}
