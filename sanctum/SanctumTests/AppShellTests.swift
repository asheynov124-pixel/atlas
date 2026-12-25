import XCTest
import SwiftUI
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

    func testGracePeriodEndsBeforeBackgroundTimeRunsOut() {
        // PRIV-3 / CK-6: a suspended process must never hold the MasterKey.
        XCTAssertEqual(AutoLockPolicy.lockDelayInBackground(graceSeconds: 60, backgroundTimeRemaining: 30), 25)
        XCTAssertEqual(AutoLockPolicy.lockDelayInBackground(graceSeconds: 10, backgroundTimeRemaining: 30), 10)
        XCTAssertEqual(AutoLockPolicy.lockDelayInBackground(graceSeconds: 60, backgroundTimeRemaining: 3), 0)
        XCTAssertEqual(AutoLockPolicy.lockDelayInBackground(graceSeconds: 60, backgroundTimeRemaining: 0), 0)
        // Foreground (DBL_MAX) or no system attached: the chosen grace period.
        XCTAssertEqual(AutoLockPolicy.lockDelayInBackground(graceSeconds: 60,
                                                            backgroundTimeRemaining: .greatestFiniteMagnitude), 60)
        XCTAssertEqual(AutoLockPolicy.lockDelayInBackground(graceSeconds: 60, backgroundTimeRemaining: .infinity), 60)
    }

    func testUnlockOnlyOpensInTheForegroundWithoutARecording() {
        func decide(onboarding: Bool = false, active: Bool = true, background: Bool = false,
                    captured: Bool = false, locksOnCapture: Bool = true) -> SessionOpenPolicy.Decision {
            SessionOpenPolicy.decide(isCompletingOnboarding: onboarding, sceneIsActive: active,
                                     sceneIsInBackground: background, isScreenCaptured: captured,
                                     locksOnScreenCapture: locksOnCapture)
        }
        XCTAssertEqual(decide(), .open)
        XCTAssertEqual(decide(active: false), .waitUntilActive)
        XCTAssertEqual(decide(active: false, background: true), .lockInBackground)
        XCTAssertEqual(decide(captured: true), .lockForScreenCapture)
        XCTAssertEqual(decide(active: false, captured: true), .lockForScreenCapture)
        XCTAssertEqual(decide(captured: true, locksOnCapture: false), .open)
        // LOCK-09: onboarding's Recovery Key step is exempt.
        XCTAssertEqual(decide(onboarding: true, active: false, background: true, captured: true), .open)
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

    // MARK: - LOCK-12: where an unlock may open the vault

    @MainActor
    private func makeLockedVault() async throws -> LockManager {
        let manager = makeManager()
        _ = try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
        manager.lock()
        return manager
    }

    @MainActor
    func testUnlockThatFinishesInTheBackgroundDoesNotOpen() async throws {
        let manager = try await makeLockedVault()
        defer { try? manager.eraseEverything() }
        let app = AppModel(lock: manager)
        app.scenePhaseChanged(to: .inactive)
        app.scenePhaseChanged(to: .background)

        let result = await manager.unlock(pin: "1470")
        XCTAssertEqual(result, .success)
        await app.didUnlock()

        XCTAssertFalse(app.isUnlocked)
        XCTAssertNil(app.store)
        XCTAssertNil(manager.session)
        await settle()
    }

    @MainActor
    func testGoingToTheBackgroundCancelsAPINStillBeingChecked() async throws {
        let gated = ControllableSecretStore()
        let manager = LockManager(rootDirectory: root, secretStore: gated)
        manager.iterationsOverride = 1_000
        manager.intruderCaptureEnabled = false
        defer { try? manager.eraseEverything() }
        _ = try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
        manager.lock()
        let app = AppModel(lock: manager)

        gated.closeGate()
        let pending = Task { await manager.unlock(pin: "1470") }
        for _ in 0..<500 where gated.gatedReadsEntered == 0 {
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTAssertGreaterThan(gated.gatedReadsEntered, 0, "the PIN check should be waiting on the pepper")
        app.scenePhaseChanged(to: .inactive)
        app.scenePhaseChanged(to: .background)
        gated.openGate()
        let result = await pending.value

        XCTAssertNotEqual(result, .success)
        XCTAssertFalse(app.isUnlocked)
        XCTAssertEqual(manager.failedAttempts, 1, "a cancelled check stays charged (LOCK-14)")
        await settle()
    }

    @MainActor
    func testUnlockWhileInactiveOpensOnlyOnceActiveAgain() async throws {
        // The Face ID sheet makes the scene inactive; its unlock must still open, but only in the foreground.
        let manager = try await makeLockedVault()
        defer { try? manager.eraseEverything() }
        let app = AppModel(lock: manager)
        app.scenePhaseChanged(to: .inactive)

        let result = await manager.unlock(pin: "1470")
        XCTAssertEqual(result, .success)
        await app.didUnlock()
        XCTAssertTrue(app.isUnlocked)
        XCTAssertNil(app.store, "nothing opens while the scene is inactive")

        app.scenePhaseChanged(to: .active)
        for _ in 0..<300 where app.store == nil {
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTAssertNotNil(app.store)
        app.lockNow()
        await settle()
    }

    @MainActor
    func testDeferredOpenIsDroppedWhenTheAppGoesToTheBackground() async throws {
        let manager = try await makeLockedVault()
        defer { try? manager.eraseEverything() }
        let app = AppModel(lock: manager)
        app.scenePhaseChanged(to: .inactive)
        _ = await manager.unlock(pin: "1470")
        await app.didUnlock()
        XCTAssertNil(app.store)

        app.scenePhaseChanged(to: .background)
        XCTAssertFalse(app.isUnlocked, "an unlocked vault with nothing open locks in the background")
        app.scenePhaseChanged(to: .active)
        try await Task.sleep(nanoseconds: 100_000_000)
        XCTAssertFalse(app.isUnlocked)
        XCTAssertNil(app.store)
        await settle()
    }

    @MainActor
    func testUnlockDuringAScreenRecordingDoesNotOpen() async throws {
        let manager = try await makeLockedVault()
        defer { try? manager.eraseEverything() }
        let app = AppModel(lock: manager)
        app.screenCaptureChanged(true)

        let result = await manager.unlock(pin: "1470")
        XCTAssertEqual(result, .success)
        await app.didUnlock()

        XCTAssertFalse(app.isUnlocked)
        XCTAssertNil(app.store)
        XCTAssertEqual(app.toast, "Stop screen recording to open Sanctum")
        await settle()
    }

    @MainActor
    func testUnlockDuringAScreenRecordingOpensWhenTheOwnerAllowsIt() async throws {
        let manager = try await makeLockedVault()
        defer { try? manager.eraseEverything() }
        manager.lockOnScreenRecording = false
        let app = AppModel(lock: manager)
        app.screenCaptureChanged(true)

        _ = await manager.unlock(pin: "1470")
        await app.didUnlock()

        XCTAssertTrue(app.isUnlocked)
        XCTAssertNotNil(app.store)
        app.lockNow()
        await settle()
    }

    @MainActor
    func testNoFaceIDAutoPromptDuringAScreenRecording() async throws {
        // LOCK-12: the unlock couldn't open the vault anyway, so auto-prompting would loop
        // prompt → unlock → lock → prompt for as long as the recording runs.
        let manager = try await makeLockedVault()
        defer { try? manager.eraseEverything() }
        let app = AppModel(lock: manager)
        app.screenCaptureChanged(true)
        XCTAssertFalse(app.consumeBiometricAutoPrompt())
        app.screenCaptureChanged(false)
        XCTAssertTrue(app.consumeBiometricAutoPrompt(), "the prompt stayed armed for after the recording")

        manager.lockOnScreenRecording = false
        app.lockNow()
        app.screenCaptureChanged(true)
        XCTAssertTrue(app.consumeBiometricAutoPrompt(), "the owner allows unlocking during a recording")
        await settle()
    }

    @MainActor
    func testOnboardingOpensEvenAfterATripOutOfTheApp() async throws {
        // LOCK-09 stays exempt from LOCK-12: the Recovery Key step must survive a trip to a password manager.
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
        let app = AppModel(lock: manager)
        app.isCompletingOnboarding = true
        app.scenePhaseChanged(to: .inactive)
        app.scenePhaseChanged(to: .background)
        XCTAssertTrue(app.isUnlocked)

        await app.finishOnboarding()
        XCTAssertNotNil(app.store)
        XCTAssertFalse(app.isCompletingOnboarding)
        app.lockNow()
        await settle()
    }

    // MARK: - Banners and locks

    /// A banner names what happened in a vault: it must not stay over the lock screen or the calculator cover.
    @MainActor
    func testLockingClearsTheBanner() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
        let app = AppModel(lock: manager)
        await app.didUnlock()
        app.showToast("Moved 3 items to Recently Deleted")
        XCTAssertNotNil(app.toast)

        app.lockNow()
        XCTAssertNil(app.toast)
        app.showToast("Saved 3 items to Photos")
        XCTAssertNil(app.toast, "work that ends after the lock stays silent")
        app.showToast("Sanctum couldn't open your vault. Try again.", evenWhenLocked: true)
        XCTAssertNotNil(app.toast)
        await settle()
    }

    @MainActor
    func testErasingClearsTheBanner() async throws {
        let manager = makeManager()
        _ = try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
        let app = AppModel(lock: manager)
        await app.didUnlock()
        app.showToast("Moved 3 items to Recently Deleted")
        try await app.eraseEverything()
        XCTAssertNil(app.toast)
    }

    // MARK: - Setup that was cut short

    @MainActor
    func testFinishingOnboardingConfirmsTheRecoveryKey() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        let app = AppModel(lock: manager)
        app.isCompletingOnboarding = true
        _ = try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
        await app.finishOnboarding()
        app.lockNow()
        _ = await manager.unlock(pin: "1470")
        XCTAssertNil(manager.recoveryKeyNotice)
        await settle()
    }

    // MARK: - Demo mode

    /// The demo's vault is a throwaway one: erasing it leaves the real vault's switches outside it alone.
    @MainActor
    func testErasingTheDemoLeavesTheRealSwitchesAlone() async throws {
        let manager = makeManager()
        _ = try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
        let key = PanicSettings.shakeKey
        let before = UserDefaults.standard.object(forKey: key)
        defer { UserDefaults.standard.set(before, forKey: key) }
        UserDefaults.standard.set(true, forKey: key)

        let app = AppModel(lock: manager, isDemo: true, attachesToSystem: true)
        try await app.eraseEverything()
        XCTAssertTrue(UserDefaults.standard.bool(forKey: key))
        await app.eraseExtrasState(for: .decoy)
        XCTAssertTrue(UserDefaults.standard.bool(forKey: key))
        XCTAssertEqual(manager.state, .needsSetup)
    }
}
