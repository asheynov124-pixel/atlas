import XCTest
@testable import Sanctum

/// App-shell lock behaviour: auto-lock grace (LOCK-09, PRIV-3), the privacy shield latch (PRIV-1, LOCK-01),
/// the Face ID auto-prompt gate (LOCK-10, LOCK-11), session opening races (LOCK-05, LOCK-13), the decoy erase
/// guard (DL-7) and in-memory Studio prompts (PRIV-6).
final class AppShellTests: XCTestCase {
    private var root: URL!
    private var secrets: InMemorySecretStore!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory
            .appendingPathComponent("AppShellTests-\(UUID().uuidString)", isDirectory: true)
        secrets = InMemorySecretStore()
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    // MARK: - Auto-lock policy

    func testNoGracePeriodLocksOnBackground() {
        XCTAssertTrue(AutoLockPolicy.locksImmediatelyOnBackground(graceSeconds: 0))
        XCTAssertFalse(AutoLockPolicy.locksImmediatelyOnBackground(graceSeconds: 30))
    }

    func testReturnLocksOnlyAfterTheGracePeriod() {
        let left = Date(timeIntervalSince1970: 1_000)
        XCTAssertFalse(AutoLockPolicy.shouldLockOnReturn(backgroundedAt: left, now: left.addingTimeInterval(29),
                                                         graceSeconds: 30, isUnlocked: true,
                                                         isCompletingOnboarding: false))
        XCTAssertTrue(AutoLockPolicy.shouldLockOnReturn(backgroundedAt: left, now: left.addingTimeInterval(30),
                                                        graceSeconds: 30, isUnlocked: true,
                                                        isCompletingOnboarding: false))
        XCTAssertTrue(AutoLockPolicy.shouldLockOnReturn(backgroundedAt: left, now: left,
                                                        graceSeconds: 0, isUnlocked: true,
                                                        isCompletingOnboarding: false))
        // Never backgrounded, or already locked: nothing to do.
        XCTAssertFalse(AutoLockPolicy.shouldLockOnReturn(backgroundedAt: nil, now: left,
                                                         graceSeconds: 0, isUnlocked: true,
                                                         isCompletingOnboarding: false))
        XCTAssertFalse(AutoLockPolicy.shouldLockOnReturn(backgroundedAt: left, now: left.addingTimeInterval(600),
                                                         graceSeconds: 0, isUnlocked: false,
                                                         isCompletingOnboarding: false))
    }

    func testOnboardingRecoveryKeySurvivesATripOutOfTheApp() {
        // LOCK-09: the user leaves to save the Recovery Key in a password manager.
        let left = Date(timeIntervalSince1970: 1_000)
        XCTAssertFalse(AutoLockPolicy.shouldLockOnReturn(backgroundedAt: left, now: left.addingTimeInterval(120),
                                                         graceSeconds: 0, isUnlocked: true,
                                                         isCompletingOnboarding: true))
    }

    // MARK: - Privacy shield

    func testShieldLatchesOverPrivateContentAndSurvivesALockInTheBackground() {
        var shield = PrivacyShieldState()
        shield.update(sceneIsActive: true, showsPrivateContent: true)
        XCTAssertFalse(shield.isVisible(sceneIsActive: true, showsPrivateContent: true, hidesForCapture: false))

        // App switcher: inactive over the open vault.
        shield.update(sceneIsActive: false, showsPrivateContent: true)
        XCTAssertTrue(shield.isVisible(sceneIsActive: false, showsPrivateContent: true, hidesForCapture: false))

        // Locked in the background: the lock screen is not private, but the shield stays until .active.
        shield.update(sceneIsActive: false, showsPrivateContent: false)
        XCTAssertTrue(shield.isVisible(sceneIsActive: false, showsPrivateContent: false, hidesForCapture: false))

        shield.update(sceneIsActive: true, showsPrivateContent: false)
        XCTAssertFalse(shield.isLatched)
        XCTAssertFalse(shield.isVisible(sceneIsActive: true, showsPrivateContent: false, hidesForCapture: false))
    }

    func testShieldStaysOffTheLockScreenForTheFaceIDSheet() {
        var shield = PrivacyShieldState()
        shield.update(sceneIsActive: false, showsPrivateContent: false)
        XCTAssertFalse(shield.isVisible(sceneIsActive: false, showsPrivateContent: false, hidesForCapture: false))
    }

    func testShieldCoversPrivateContentWhileCaptured() {
        let shield = PrivacyShieldState()
        XCTAssertTrue(shield.isVisible(sceneIsActive: true, showsPrivateContent: true, hidesForCapture: true))
        XCTAssertFalse(shield.isVisible(sceneIsActive: true, showsPrivateContent: false, hidesForCapture: true))
        XCTAssertFalse(shield.isVisible(sceneIsActive: true, showsPrivateContent: true, hidesForCapture: false))
    }

    // MARK: - Face ID auto-prompt

    func testAutoPromptFiresOncePerArmingAndOnlyWhileActive() {
        var gate = BiometricAutoPromptGate()
        XCTAssertFalse(gate.consume(appIsActive: false), "a lock screen made in the background must not prompt")
        XCTAssertTrue(gate.isArmed, "a refused prompt is not used up")
        XCTAssertTrue(gate.consume(appIsActive: true))
        XCTAssertFalse(gate.consume(appIsActive: true), "no second prompt for the same lock event")
        gate.arm()
        XCTAssertTrue(gate.consume(appIsActive: true))
    }

    func testFailedOpenStopsTheAutoPromptLoop() {
        var gate = BiometricAutoPromptGate()
        gate.disarm()
        XCTAssertFalse(gate.consume(appIsActive: true))
        XCTAssertFalse(gate.consume(appIsActive: true))
    }

    // MARK: - Studio prompts

    @MainActor
    func testStudioPromptsLiveInMemoryAndAreForgottenOnLock() {
        StudioPromptMemory.clear()
        StudioPromptMemory.remember("before any session", for: .image)
        XCTAssertNil(StudioPromptMemory.prompt(for: .image), "nothing is remembered while locked")

        StudioPromptMemory.open()
        StudioPromptMemory.remember("a quiet harbour", for: .image)
        StudioPromptMemory.remember("   ", for: .video)
        XCTAssertEqual(StudioPromptMemory.prompt(for: .image), "a quiet harbour")
        XCTAssertNil(StudioPromptMemory.prompt(for: .video))

        StudioPromptMemory.clear()
        XCTAssertNil(StudioPromptMemory.prompt(for: .image))
        StudioPromptMemory.remember("written as the composer disappears", for: .image)
        XCTAssertNil(StudioPromptMemory.prompt(for: .image))
    }

    @MainActor
    func testLegacyPlaintextPromptsAreDeleted() throws {
        let suite = "AppShellTests-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        for mode in StudioMode.allCases {
            defaults.set("secret \(mode.rawValue)", forKey: mode.lastPromptKey)
        }
        StudioPromptMemory.purgeLegacyDefaults(defaults)
        for mode in StudioMode.allCases {
            XCTAssertNil(defaults.string(forKey: mode.lastPromptKey))
        }
    }

    // MARK: - AppModel sessions

    @MainActor
    private func makeManager() -> LockManager {
        let manager = LockManager(rootDirectory: root, secretStore: secrets)
        manager.iterationsOverride = 1_000
        return manager
    }

    /// Lets the teardown tasks started by lockNow finish before the folder is removed.
    @MainActor
    private func settle() async {
        try? await Task.sleep(for: .milliseconds(300))
    }

    @MainActor
    func testLockDuringOpenLeavesNothingOpen() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
        let app = AppModel(lock: manager)

        let opening = Task { await app.didUnlock() }
        await Task.yield()
        app.lockNow()
        await opening.value

        XCTAssertFalse(app.isUnlocked)
        XCTAssertNil(app.store)
        XCTAssertNil(app.indexer)
        XCTAssertNil(app.importer)
        await settle()
    }

    @MainActor
    func testUnlockIntoTheOtherSlotDuringAnOpenStillOpensIt() async throws {
        // LOCK-13: the second didUnlock used to be dropped, leaving the app on the splash screen.
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
        try await manager.setDecoyPIN("9999")
        manager.lock()
        let app = AppModel(lock: manager)

        let primary = await manager.unlock(pin: "1470")
        XCTAssertEqual(primary, .success)
        let opening = Task { await app.didUnlock() }
        await Task.yield()
        app.lockNow()
        let decoy = await manager.unlock(pin: "9999")
        XCTAssertEqual(decoy, .success)
        await app.didUnlock()
        await opening.value

        XCTAssertTrue(app.isUnlocked)
        XCTAssertEqual(app.store?.session.slot, .decoy)
        XCTAssertNotNil(app.indexer)
        app.lockNow()
        await settle()
    }

    @MainActor
    func testDecoySessionCannotEraseEverything() async throws {
        // DL-7: erasing from the decoy would destroy the real vault.
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
        try await manager.setDecoyPIN("9999")
        manager.lock()
        let app = AppModel(lock: manager)
        let decoy = await manager.unlock(pin: "9999")
        XCTAssertEqual(decoy, .success)
        await app.didUnlock()
        XCTAssertEqual(app.store?.session.slot, .decoy)

        do {
            try await app.eraseEverything()
            XCTFail("A decoy session must not erase everything")
        } catch {
            XCTAssertEqual(error as? LockManagerError, .unavailableInThisVault)
        }
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("primary/keys.json").path))
        XCTAssertTrue(app.isUnlocked)
        app.lockNow()
        await settle()
    }

    @MainActor
    func testLockRearmsTheFaceIDAutoPromptAndForgetsStudioPrompts() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
        let app = AppModel(lock: manager)
        await app.didUnlock()
        XCTAssertNotNil(app.store)

        StudioPromptMemory.remember("the real vault's prompt", for: .edit)
        XCTAssertEqual(StudioPromptMemory.prompt(for: .edit), "the real vault's prompt")

        XCTAssertTrue(app.consumeBiometricAutoPrompt())
        XCTAssertFalse(app.consumeBiometricAutoPrompt())
        app.lockNow()
        XCTAssertTrue(app.consumeBiometricAutoPrompt(), "a new lock event allows one prompt")
        XCTAssertFalse(app.consumeBiometricAutoPrompt())
        XCTAssertNil(StudioPromptMemory.prompt(for: .edit))
        await settle()
    }
}
