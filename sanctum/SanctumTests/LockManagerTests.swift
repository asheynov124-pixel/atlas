import XCTest
import CryptoKit
@testable import Sanctum

/// Hermetic stand-in for the Keychain pepper store.
final class InMemorySecretStore: SecretStore, @unchecked Sendable {
    private let lock = NSLock()
    private var items: [String: Data] = [:]

    func set(_ data: Data, account: String) throws { lock.withLock { items[account] = data } }

    func get(account: String) throws -> Data {
        guard let data = lock.withLock({ items[account] }) else { throw KeychainError.notFound }
        return data
    }

    func delete(account: String) { lock.withLock { items[account] = nil } }
}

/// A pepper store whose reads can be made to fail with a non-"not found" Keychain error (DL-10), or to block
/// until released (LOCK-12: a lock while the PIN is being checked).
final class ControllableSecretStore: SecretStore, @unchecked Sendable {
    private let lock = NSLock()
    private var items: [String: Data] = [:]
    private var failReads = false
    private var gate: DispatchSemaphore? = nil
    private var readsEntered = 0

    func setFailReads(_ value: Bool) { lock.withLock { failReads = value } }
    func closeGate() { lock.withLock { gate = DispatchSemaphore(value: 0) } }
    func openGate() {
        let current = lock.withLock { () -> DispatchSemaphore? in
            let current = gate
            gate = nil
            return current
        }
        current?.signal()
    }
    var gatedReadsEntered: Int { lock.withLock { readsEntered } }

    func set(_ data: Data, account: String) throws { lock.withLock { items[account] = data } }

    func get(account: String) throws -> Data {
        let (shouldFail, waitOn) = lock.withLock { () -> (Bool, DispatchSemaphore?) in
            if gate != nil { readsEntered += 1 }
            return (failReads, gate)
        }
        waitOn?.wait()
        if shouldFail { throw KeychainError.unexpected(-25_291) }
        guard let data = lock.withLock({ items[account] }) else { throw KeychainError.notFound }
        return data
    }

    func delete(account: String) { lock.withLock { items[account] = nil } }
}

/// Settable wall and monotonic clocks for lockout tests.
final class TestLockClock: @unchecked Sendable {
    private let lock = NSLock()
    private var wallValue = Date(timeIntervalSince1970: 1_800_000_000)
    private var monotonicValue: TimeInterval = 10_000

    var wall: Date {
        get { lock.withLock { wallValue } }
        set { lock.withLock { wallValue = newValue } }
    }
    var monotonic: TimeInterval {
        get { lock.withLock { monotonicValue } }
        set { lock.withLock { monotonicValue = newValue } }
    }

    var lockClock: LockClock {
        LockClock(now: { [self] in self.wall }, monotonic: { [self] in self.monotonic })
    }
}

final class LockManagerTests: XCTestCase {
    private var root: URL!
    private var store: InMemorySecretStore!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory
            .appendingPathComponent("LockManagerTests-\(UUID().uuidString)", isDirectory: true)
        store = InMemorySecretStore()
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    @MainActor
    private func makeManager() -> LockManager {
        let manager = LockManager(rootDirectory: root, secretStore: store)
        manager.iterationsOverride = 1_000   // keep tests fast; production calibrates (>= 310k)
        return manager
    }

    @MainActor
    private func setUpVault(_ manager: LockManager, pin: String = "1470") async throws -> RecoveryKey {
        try await manager.setUp(pin: pin, enableBiometrics: false, enablePasscodeFallback: false)
    }

    // MARK: - Setup, lock, unlock

    @MainActor
    func testFreshRootNeedsSetup() {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        XCTAssertEqual(manager.state, .needsSetup)
        XCTAssertNil(manager.session)
        XCTAssertFalse(manager.hasDecoy)
        XCTAssertEqual(manager.rootDirectory, root)
    }

    @MainActor
    func testSetUpLockAndUnlockWithPIN() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }

        _ = try await setUpVault(manager)
        XCTAssertEqual(manager.state, .unlocked(.primary))
        let session = try XCTUnwrap(manager.session)
        XCTAssertEqual(session.slot, .primary)
        XCTAssertEqual(session.directory.lastPathComponent, "primary")
        XCTAssertEqual(manager.pinLength, 4)
        XCTAssertFalse(manager.mustChooseNewPIN)
        XCTAssertTrue(FileManager.default.fileExists(
            atPath: root.appendingPathComponent("primary/keys.json").path))

        manager.lock()
        XCTAssertEqual(manager.state, .locked)
        XCTAssertNil(manager.session)

        let result = await manager.unlock(pin: "1470")
        XCTAssertEqual(result, .success)
        XCTAssertEqual(manager.state, .unlocked(.primary))
        XCTAssertEqual(manager.session?.masterKey.rawRepresentation, session.masterKey.rawRepresentation)

        // A new manager over the same folder starts locked and opens with the same PIN.
        let reopened = makeManager()
        XCTAssertEqual(reopened.state, .locked)
        let reopenedResult = await reopened.unlock(pin: "1470")
        XCTAssertEqual(reopenedResult, .success)
        XCTAssertEqual(reopened.session?.masterKey.rawRepresentation, session.masterKey.rawRepresentation)
    }

    @MainActor
    func testSetUpTwiceAndShortPINAreRejected() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        do {
            _ = try await setUpVault(manager, pin: "12")
            XCTFail("Expected invalidPIN")
        } catch {
            XCTAssertEqual(error as? LockManagerError, .invalidPIN)
        }
        _ = try await setUpVault(manager)
        do {
            _ = try await setUpVault(manager)
            XCTFail("Expected alreadySetUp")
        } catch {
            XCTAssertEqual(error as? LockManagerError, .alreadySetUp)
        }
    }

    // MARK: - Wrong PINs and lockout

    @MainActor
    func testWrongPINCountsAndLocksOut() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        manager.intruderCaptureEnabled = false
        let recoveryKey = try await setUpVault(manager)
        manager.lock()

        for expectedRemaining in stride(from: 4, through: 1, by: -1) {
            let result = await manager.unlock(pin: "0000")
            XCTAssertEqual(result, .wrong(attemptsBeforeLockout: expectedRemaining))
        }
        XCTAssertEqual(manager.failedAttempts, 4)
        XCTAssertEqual(manager.state, .locked)

        let fifth = await manager.unlock(pin: "0000")
        guard case .lockedOut(let until) = fifth else { return XCTFail("Expected lockout, got \(fifth)") }
        XCTAssertGreaterThan(until.timeIntervalSinceNow, 50)
        XCTAssertLessThanOrEqual(until.timeIntervalSinceNow, 60)
        XCTAssertEqual(manager.lockedOutUntil, until)

        // Even the right PIN is refused while locked out, and the attempt isn't counted.
        let duringLockout = await manager.unlock(pin: "1470")
        XCTAssertEqual(duringLockout, .lockedOut(until: until))
        XCTAssertEqual(manager.failedAttempts, 5)

        // The lockout survives a relaunch.
        let relaunched = makeManager()
        XCTAssertEqual(relaunched.failedAttempts, 5)
        XCTAssertNotNil(relaunched.lockedOutUntil)

        // The Recovery Key still works and resets the counter.
        let recovered = await relaunched.unlock(recoveryKey: recoveryKey)
        XCTAssertTrue(recovered)
        XCTAssertEqual(relaunched.failedAttempts, 0)
        XCTAssertNil(relaunched.lockedOutUntil)
    }

    @MainActor
    func testSuccessfulPINResetsFailures() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        manager.intruderCaptureEnabled = false
        _ = try await setUpVault(manager)
        manager.lock()

        let wrong = await manager.unlock(pin: "9999")
        XCTAssertEqual(wrong, .wrong(attemptsBeforeLockout: 4))
        let right = await manager.unlock(pin: "1470")
        XCTAssertEqual(right, .success)
        XCTAssertEqual(manager.failedAttempts, 0)
    }

    /// CK-1 / LOCK-03: a decoy unlock must not reset the wrong-PIN counter or the lockout.
    @MainActor
    func testDecoyUnlockDoesNotResetTheLockout() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        manager.intruderCaptureEnabled = false
        _ = try await setUpVault(manager)
        try await manager.setDecoyPIN("9999")
        manager.lock()

        for _ in 0..<4 { _ = await manager.unlock(pin: "0000") }
        XCTAssertEqual(manager.failedAttempts, 4)

        let decoy = await manager.unlock(pin: "9999")
        XCTAssertEqual(decoy, .success)
        XCTAssertEqual(manager.state, .unlocked(.decoy))
        XCTAssertEqual(manager.failedAttempts, 4)
        // LOCK-14: the decoy check was charged as the fifth attempt (which anchors a lockout) before its derivation;
        // its success refunds exactly that charge, lockout included, and nothing more.
        XCTAssertNil(manager.lockedOutUntil)
        XCTAssertEqual(makeManager().failedAttempts, 4)
        XCTAssertNil(makeManager().lockedOutUntil, "the refunded charge's lockout is gone from disk too")
        manager.lock()

        let fifth = await manager.unlock(pin: "0000")
        guard case .lockedOut = fifth else { return XCTFail("Expected lockout, got \(fifth)") }

        // The decoy PIN is refused during the lockout too, and only the real vault clears it.
        let decoyDuringLockout = await manager.unlock(pin: "9999")
        guard case .lockedOut = decoyDuringLockout else { return XCTFail("Expected lockout, got \(decoyDuringLockout)") }
        XCTAssertEqual(manager.failedAttempts, 5)
        XCTAssertNotNil(makeManager().lockedOutUntil, "the lockout is persisted")
    }

    /// LOCK-07 / CK-5: moving the clock forward or back never shortens a lockout; real elapsed time ends it.
    @MainActor
    func testLockoutIgnoresWallClockChanges() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        manager.intruderCaptureEnabled = false
        let clock = TestLockClock()
        manager.clock = clock.lockClock
        _ = try await setUpVault(manager)
        manager.lock()

        for _ in 0..<5 { _ = await manager.unlock(pin: "0000") }
        XCTAssertNotNil(manager.lockedOutUntil)

        // Settings › Date & Time moved a day ahead: still locked out, for the same 60 seconds.
        clock.wall = clock.wall.addingTimeInterval(86_400)
        let afterForward = await manager.unlock(pin: "1470")
        guard case .lockedOut(let until) = afterForward else { return XCTFail("Expected lockout, got \(afterForward)") }
        XCTAssertEqual(until.timeIntervalSince(clock.wall), 60, accuracy: 1)

        // Moved back two days: still locked out.
        clock.wall = clock.wall.addingTimeInterval(-2 * 86_400)
        let afterBackward = await manager.unlock(pin: "1470")
        guard case .lockedOut = afterBackward else { return XCTFail("Expected lockout, got \(afterBackward)") }

        // Only the monotonic clock moving (wall clock frozen) doesn't end it either.
        clock.monotonic += 120
        let monotonicOnly = await manager.unlock(pin: "1470")
        guard case .lockedOut = monotonicOnly else { return XCTFail("Expected lockout, got \(monotonicOnly)") }

        // Both clocks agree a minute has passed: the right PIN works again and clears the counter.
        clock.wall = clock.wall.addingTimeInterval(61)
        clock.monotonic += 61
        let afterWaiting = await manager.unlock(pin: "1470")
        XCTAssertEqual(afterWaiting, .success)
        XCTAssertEqual(manager.failedAttempts, 0)
        XCTAssertNil(manager.lockedOutUntil)
    }

    /// LOCK-12: a PIN still being checked when the vault is locked must not open it afterwards.
    @MainActor
    func testUnlockThatStraddlesALockIsDiscarded() async throws {
        let gated = ControllableSecretStore()
        let manager = LockManager(rootDirectory: root, secretStore: gated)
        manager.iterationsOverride = 1_000
        defer { try? manager.eraseEverything() }
        manager.intruderCaptureEnabled = false
        _ = try await setUpVault(manager)
        manager.lock()

        gated.closeGate()
        let pending = Task { await manager.unlock(pin: "1470") }
        for _ in 0..<500 where gated.gatedReadsEntered == 0 {
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTAssertGreaterThan(gated.gatedReadsEntered, 0, "the PIN check should be waiting on the pepper")
        manager.lock()
        gated.openGate()
        let result = await pending.value

        XCTAssertNotEqual(result, .success)
        XCTAssertEqual(manager.state, .locked)
        XCTAssertNil(manager.session)
        XCTAssertEqual(manager.failedAttempts, 1, "an aborted check stays charged (LOCK-14)")

        let retry = await manager.unlock(pin: "1470")
        XCTAssertEqual(retry, .success)
    }

    /// LOCK-12: the app cancels a check that is still running when it goes to the background, a recording starts
    /// or the phone locks, without locking anything (the vault is already locked).
    @MainActor
    func testCancelledPendingUnlockDoesNotOpenTheVault() async throws {
        let gated = ControllableSecretStore()
        let manager = LockManager(rootDirectory: root, secretStore: gated)
        manager.iterationsOverride = 1_000
        defer { try? manager.eraseEverything() }
        manager.intruderCaptureEnabled = false
        _ = try await setUpVault(manager)
        manager.lock()

        gated.closeGate()
        let pending = Task { await manager.unlock(pin: "1470") }
        for _ in 0..<500 where gated.gatedReadsEntered == 0 {
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTAssertGreaterThan(gated.gatedReadsEntered, 0, "the PIN check should be waiting on the pepper")
        manager.cancelPendingUnlocks()
        gated.openGate()
        let result = await pending.value

        XCTAssertNotEqual(result, .success)
        XCTAssertEqual(manager.state, .locked)
        XCTAssertNil(manager.session)
        // LOCK-14: the attempt was charged before the derivation started and cancelling doesn't refund it, even
        // though the PIN was right: otherwise backgrounding right after submitting would be a free guess.
        XCTAssertEqual(result, .wrong(attemptsBeforeLockout: 4))
        XCTAssertEqual(manager.failedAttempts, 1, "a cancelled check stays charged")
        XCTAssertEqual(makeManager().failedAttempts, 1, "and the charge is persisted")

        let retry = await manager.unlock(pin: "1470")
        XCTAssertEqual(retry, .success)
        XCTAssertEqual(manager.failedAttempts, 0, "a primary unlock refunds the charge")
        // Cancelling never touches an open session.
        manager.cancelPendingUnlocks()
        XCTAssertEqual(manager.state, .unlocked(.primary))
        XCTAssertNotNil(manager.session)
    }

    // MARK: - LOCK-14: every PIN check is charged before its derivation

    /// A manager whose PIN checks block on the pepper read while the store's gate is closed.
    @MainActor
    private func makeGatedManager() -> (LockManager, ControllableSecretStore) {
        let gated = ControllableSecretStore()
        let manager = LockManager(rootDirectory: root, secretStore: gated)
        manager.iterationsOverride = 1_000
        manager.intruderCaptureEnabled = false
        return (manager, gated)
    }

    /// Waits until a PIN check is blocked on the closed gate (one more gated read than `previous`).
    private func waitForGatedRead(_ gated: ControllableSecretStore, after previous: Int) async throws {
        for _ in 0..<500 where gated.gatedReadsEntered <= previous {
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTAssertGreaterThan(gated.gatedReadsEntered, previous, "the PIN check should be waiting on the pepper")
    }

    @MainActor
    func testPINAttemptIsChargedBeforeTheDerivationStarts() async throws {
        let (manager, gated) = makeGatedManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        manager.lock()
        XCTAssertEqual(manager.failedAttempts, 0)

        let before = gated.gatedReadsEntered
        gated.closeGate()
        let pending = Task { await manager.checkPIN("1470") }
        try await waitForGatedRead(gated, after: before)
        XCTAssertEqual(manager.failedAttempts, 1, "charged while the derivation is still running")
        XCTAssertEqual(makeManager().failedAttempts, 1, "and already persisted")
        XCTAssertNil(manager.lockedOutUntil)

        gated.openGate()
        let check = await pending.value
        XCTAssertEqual(check, PINCheck(result: .success, interrupted: false))
        XCTAssertEqual(manager.state, .unlocked(.primary))
        XCTAssertEqual(manager.failedAttempts, 0, "a primary unlock refunds the charge")
        XCTAssertEqual(makeManager().failedAttempts, 0)
    }

    /// The reported attack: submit a guess, then background the app before the derivation ends. Every such guess
    /// counts, and the escalating lockout starts as usual.
    @MainActor
    func testCancellingChecksCannotAvoidTheLockout() async throws {
        let (manager, gated) = makeGatedManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        manager.lock()

        for attempt in 1...5 {
            let before = gated.gatedReadsEntered
            gated.closeGate()
            let pending = Task { await manager.checkPIN("0000") }
            try await waitForGatedRead(gated, after: before)
            manager.cancelPendingUnlocks()
            gated.openGate()
            let check = await pending.value

            XCTAssertTrue(check.interrupted)
            XCTAssertEqual(manager.failedAttempts, attempt, "counted exactly once")
            XCTAssertEqual(manager.state, .locked)
            if attempt < 5 {
                XCTAssertEqual(check.result, .wrong(attemptsBeforeLockout: 5 - attempt))
            } else {
                guard case .lockedOut(let until) = check.result else {
                    return XCTFail("Expected lockout, got \(check.result)")
                }
                XCTAssertEqual(manager.lockedOutUntil, until)
                XCTAssertGreaterThan(until.timeIntervalSinceNow, 50)
            }
        }

        let duringLockout = await manager.unlock(pin: "1470")
        guard case .lockedOut = duringLockout else { return XCTFail("Expected lockout, got \(duringLockout)") }
        XCTAssertEqual(manager.failedAttempts, 5)
        XCTAssertNotNil(makeManager().lockedOutUntil, "the lockout is persisted")
    }

    /// Killing the app while a PIN is being derived keeps the charge: a relaunch (a new LockManager over the same
    /// root and defaults) already sees the attempt and the lockout it reached.
    @MainActor
    func testKillingTheAppMidCheckKeepsTheCharge() async throws {
        let (manager, gated) = makeGatedManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        manager.lock()
        for _ in 0..<4 { _ = await manager.unlock(pin: "0000") }
        XCTAssertEqual(manager.failedAttempts, 4)

        // The fifth guess (here even the right PIN) is submitted, and the process dies while it is being derived.
        let before = gated.gatedReadsEntered
        gated.closeGate()
        let pending = Task { await manager.checkPIN("1470") }
        try await waitForGatedRead(gated, after: before)

        let relaunched = LockManager(rootDirectory: root, secretStore: gated)
        relaunched.iterationsOverride = 1_000
        relaunched.intruderCaptureEnabled = false
        XCTAssertEqual(relaunched.state, .locked)
        XCTAssertEqual(relaunched.failedAttempts, 5, "the guess in flight was already counted")
        let until = try XCTUnwrap(relaunched.lockedOutUntil, "and the lockout it reached was already anchored")
        XCTAssertGreaterThan(until.timeIntervalSinceNow, 50)
        let afterRelaunch = await relaunched.unlock(pin: "1470")
        guard case .lockedOut = afterRelaunch else { return XCTFail("Expected lockout, got \(afterRelaunch)") }
        XCTAssertEqual(relaunched.failedAttempts, 5)

        // The dead process's check never completes in reality; let it finish here without opening anything.
        manager.cancelPendingUnlocks()
        gated.openGate()
        let abandoned = await pending.value
        XCTAssertTrue(abandoned.interrupted)
        XCTAssertNil(manager.session)
        XCTAssertEqual(makeManager().failedAttempts, 5)
    }

    /// The decoy PIN is charged like any other while it is checked. Its success refunds only its own charge (earlier
    /// failures stay, CK-1); a cancelled decoy check stays charged.
    @MainActor
    func testDecoyCheckIsChargedAndOnlyItsOwnSuccessRefundsIt() async throws {
        let (manager, gated) = makeGatedManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        try await manager.setDecoyPIN("9999")
        manager.lock()
        _ = await manager.unlock(pin: "0000")
        XCTAssertEqual(manager.failedAttempts, 1)

        var before = gated.gatedReadsEntered
        gated.closeGate()
        let pending = Task { await manager.checkPIN("9999") }
        try await waitForGatedRead(gated, after: before)
        XCTAssertEqual(manager.failedAttempts, 2, "the decoy check is charged before its derivation too")
        XCTAssertEqual(makeManager().failedAttempts, 2)
        gated.openGate()
        let opened = await pending.value
        XCTAssertEqual(opened, PINCheck(result: .success, interrupted: false))
        XCTAssertEqual(manager.state, .unlocked(.decoy))
        XCTAssertEqual(manager.failedAttempts, 1, "a decoy unlock refunds its own charge, never earlier ones")
        XCTAssertEqual(makeManager().failedAttempts, 1)
        manager.lock()

        before = gated.gatedReadsEntered
        gated.closeGate()
        let cancelled = Task { await manager.checkPIN("9999") }
        try await waitForGatedRead(gated, after: before)
        manager.cancelPendingUnlocks()
        gated.openGate()
        let interrupted = await cancelled.value
        XCTAssertEqual(interrupted, PINCheck(result: .wrong(attemptsBeforeLockout: 3), interrupted: true))
        XCTAssertEqual(manager.state, .locked)
        XCTAssertNil(manager.session)
        XCTAssertEqual(manager.failedAttempts, 2, "a cancelled decoy check stays charged")
    }

    /// LOCK-12: "Lock when screen recording" is mirrored from the primary vault so it applies before the index opens.
    @MainActor
    func testScreenRecordingSettingIsMirroredAndErased() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        XCTAssertTrue(manager.lockOnScreenRecording, "on by default")
        manager.lockOnScreenRecording = false
        XCTAssertFalse(makeManager().lockOnScreenRecording, "persisted for the next launch")
        _ = try await setUpVault(manager)
        try manager.eraseEverything()
        XCTAssertTrue(makeManager().lockOnScreenRecording)
    }

    // MARK: - Face ID renewal (CK-2)

    func testChangedEnrolmentTurnsFaceIDOffInsteadOfRenewing() {
        let before = Data([1, 2, 3])
        let after = Data([9, 9, 9])
        // The copy vanished because a face was added: never re-created silently.
        XCTAssertEqual(BiometricRenewalPolicy.decide(wanted: true, itemPresent: false, storedState: before,
                                                     currentState: after, policyIsCurrent: true), .turnOffAndNotify)
        // Even an older copy that is still there (and readable by any face) goes.
        XCTAssertEqual(BiometricRenewalPolicy.decide(wanted: true, itemPresent: true, storedState: before,
                                                     currentState: after, policyIsCurrent: false), .turnOffAndNotify)
        XCTAssertEqual(BiometricRenewalPolicy.decide(wanted: true, itemPresent: true, storedState: before,
                                                     currentState: after, policyIsCurrent: true), .turnOffAndNotify)
    }

    func testMissingCopyIsOnlyRecreatedForAProvenUnchangedEnrolment() {
        let state = Data([4, 5, 6])
        XCTAssertEqual(BiometricRenewalPolicy.decide(wanted: true, itemPresent: false, storedState: state,
                                                     currentState: state, policyIsCurrent: true), .restore)
        // Nothing to compare against (older install, or biometry unavailable right now): ask the owner.
        XCTAssertEqual(BiometricRenewalPolicy.decide(wanted: true, itemPresent: false, storedState: nil,
                                                     currentState: state, policyIsCurrent: true), .turnOffAndNotify)
        XCTAssertEqual(BiometricRenewalPolicy.decide(wanted: true, itemPresent: false, storedState: state,
                                                     currentState: nil, policyIsCurrent: true), .turnOffAndNotify)
    }

    func testPresentCopyIsKeptOrTightened() {
        let state = Data([7])
        XCTAssertEqual(BiometricRenewalPolicy.decide(wanted: true, itemPresent: true, storedState: state,
                                                     currentState: state, policyIsCurrent: true), .keep)
        XCTAssertEqual(BiometricRenewalPolicy.decide(wanted: true, itemPresent: true, storedState: nil,
                                                     currentState: state, policyIsCurrent: true), .keep)
        // An older .biometryAny copy with the same (or unknown) enrolment moves to .biometryCurrentSet.
        XCTAssertEqual(BiometricRenewalPolicy.decide(wanted: true, itemPresent: true, storedState: state,
                                                     currentState: state, policyIsCurrent: false), .restore)
        XCTAssertEqual(BiometricRenewalPolicy.decide(wanted: true, itemPresent: true, storedState: nil,
                                                     currentState: nil, policyIsCurrent: false), .restore)
        XCTAssertEqual(BiometricRenewalPolicy.decide(wanted: false, itemPresent: false, storedState: state,
                                                     currentState: Data([8]), policyIsCurrent: true), .nothing)
    }

    @MainActor
    func testBiometricNoticeStartsClearAndCanBeAcknowledged() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        XCTAssertFalse(manager.biometricEnrolmentNoticePending)
        _ = try await setUpVault(manager)
        manager.acknowledgeBiometricEnrolmentNotice()
        XCTAssertFalse(manager.biometricEnrolmentNoticePending)
        XCTAssertFalse(makeManager().biometricEnrolmentNoticePending)
    }

    /// DL-10: a Keychain read error other than "not found" must not replace the pepper the PIN envelope needs.
    @MainActor
    func testPepperReadErrorDoesNotReplaceThePepper() async throws {
        let flaky = ControllableSecretStore()
        let manager = LockManager(rootDirectory: root, secretStore: flaky)
        manager.iterationsOverride = 1_000
        defer { try? manager.eraseEverything() }
        manager.intruderCaptureEnabled = false
        _ = try await setUpVault(manager)
        _ = await manager.confirmOwner(pin: "1470", for: .changePIN)

        flaky.setFailReads(true)
        do {
            try await manager.changePIN(to: "2580")
            XCTFail("changePIN must fail when the pepper can't be read")
        } catch {
            XCTAssertNotNil(error as? KeychainError)
        }
        flaky.setFailReads(false)
        manager.lock()

        let oldPIN = await manager.unlock(pin: "1470")
        XCTAssertEqual(oldPIN, .success)
    }

    // MARK: - Recovery key

    @MainActor
    func testRecoveryUnlockRequiresNewPIN() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        let recoveryKey = try await setUpVault(manager)
        let originalKey = try XCTUnwrap(manager.session?.masterKey.rawRepresentation)
        manager.lock()

        let wrongKey = await manager.unlock(recoveryKey: RecoveryKey.generate())
        XCTAssertFalse(wrongKey)
        XCTAssertEqual(manager.state, .locked)

        // As typed by the user from the printed key.
        let typed = try XCTUnwrap(RecoveryKey(displayString: recoveryKey.displayString.lowercased()))
        let opened = await manager.unlock(recoveryKey: typed)
        XCTAssertTrue(opened)
        XCTAssertEqual(manager.state, .unlocked(.primary))
        XCTAssertTrue(manager.mustChooseNewPIN)
        XCTAssertEqual(manager.session?.masterKey.rawRepresentation, originalKey)

        try await manager.changePIN(to: "258000")
        XCTAssertFalse(manager.mustChooseNewPIN)
        XCTAssertEqual(manager.pinLength, 6)
        manager.lock()

        let oldPIN = await manager.unlock(pin: "1470")
        XCTAssertEqual(oldPIN, .wrong(attemptsBeforeLockout: 4))
        let newPIN = await manager.unlock(pin: "258000")
        XCTAssertEqual(newPIN, .success)
        XCTAssertEqual(manager.session?.masterKey.rawRepresentation, originalKey)
    }

    /// DL-6: a replacement key does nothing until it is committed; then it replaces the old one on this device.
    @MainActor
    func testRecoveryKeyCandidateOnlyReplacesTheOldOneAfterCommit() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        let first = try await setUpVault(manager)
        let keysURL = root.appendingPathComponent("primary/keys.json")
        let before = try Data(contentsOf: keysURL)

        let candidate = try manager.makeRecoveryKeyCandidate()
        XCTAssertNotEqual(first, candidate)
        XCTAssertEqual(try Data(contentsOf: keysURL), before, "showing a candidate must not write anything")

        // Not yet committed (e.g. the app locked while the key was on screen): the old key still works.
        manager.lock()
        let candidateBeforeCommit = await manager.unlock(recoveryKey: candidate)
        XCTAssertFalse(candidateBeforeCommit)
        let oldBeforeCommit = await manager.unlock(recoveryKey: first)
        XCTAssertTrue(oldBeforeCommit)

        try await manager.commitRecoveryKey(candidate)
        manager.lock()
        let withOld = await manager.unlock(recoveryKey: first)
        XCTAssertFalse(withOld)
        let withNew = await manager.unlock(recoveryKey: candidate)
        XCTAssertTrue(withNew)
    }

    @MainActor
    func testRecoveryKeyCannotBeReplacedFromTheDecoy() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        try await manager.setDecoyPIN("9999")
        manager.lock()
        _ = await manager.unlock(pin: "9999")
        XCTAssertEqual(manager.state, .unlocked(.decoy))
        XCTAssertThrowsError(try manager.makeRecoveryKeyCandidate()) { error in
            XCTAssertEqual(error as? LockManagerError, .unavailableInThisVault)
        }
        do {
            try await manager.commitRecoveryKey(RecoveryKey.generate())
            XCTFail("Expected unavailableInThisVault")
        } catch {
            XCTAssertEqual(error as? LockManagerError, .unavailableInThisVault)
        }
    }

    // MARK: - Decoy

    @MainActor
    func testDecoyPINOpensDecoySlot() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        let primaryKey = try XCTUnwrap(manager.session?.masterKey.rawRepresentation)

        do {
            try await manager.setDecoyPIN("1470")
            XCTFail("The decoy PIN must differ from the real one")
        } catch {
            XCTAssertEqual(error as? LockManagerError, .pinInUse)
        }

        try await manager.setDecoyPIN("9999")
        XCTAssertTrue(manager.hasDecoy)
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("decoy/keys.json").path))
        manager.lock()

        let decoyResult = await manager.unlock(pin: "9999")
        XCTAssertEqual(decoyResult, .success)
        XCTAssertEqual(manager.state, .unlocked(.decoy))
        let decoySession = try XCTUnwrap(manager.session)
        XCTAssertEqual(decoySession.slot, .decoy)
        XCTAssertEqual(decoySession.directory.lastPathComponent, "decoy")
        XCTAssertNotEqual(decoySession.masterKey.rawRepresentation, primaryKey)
        XCTAssertFalse(manager.mustChooseNewPIN)
        manager.lock()

        let primaryResult = await manager.unlock(pin: "1470")
        XCTAssertEqual(primaryResult, .success)
        XCTAssertEqual(manager.state, .unlocked(.primary))
        XCTAssertEqual(manager.session?.masterKey.rawRepresentation, primaryKey)

        // Changing the decoy PIN keeps the same decoy vault.
        try await manager.setDecoyPIN("8888")
        manager.lock()
        let oldDecoy = await manager.unlock(pin: "9999")
        XCTAssertEqual(oldDecoy, .wrong(attemptsBeforeLockout: 4))
        let newDecoy = await manager.unlock(pin: "8888")
        XCTAssertEqual(newDecoy, .success)
        XCTAssertEqual(manager.session?.masterKey.rawRepresentation, decoySession.masterKey.rawRepresentation)

        // The decoy cannot manage the decoy.
        do {
            try await manager.setDecoyPIN(nil)
            XCTFail("Expected unavailableInThisVault")
        } catch {
            XCTAssertEqual(error as? LockManagerError, .unavailableInThisVault)
        }

        // Removing the decoy from the primary.
        manager.lock()
        _ = await manager.unlock(pin: "1470")
        try await manager.setDecoyPIN(nil)
        XCTAssertFalse(manager.hasDecoy)
        manager.lock()
        let removed = await manager.unlock(pin: "8888")
        XCTAssertEqual(removed, .wrong(attemptsBeforeLockout: 4))
    }

    /// CK-10: a decoy whose escrow can't be read is never silently replaced by an empty one.
    @MainActor
    func testDecoyPINChangeRefusesWhenTheEscrowIsUnreadable() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        try await manager.setDecoyPIN("7777")
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("primary/decoy.escrow").path))
        try FileManager.default.removeItem(at: root.appendingPathComponent("primary/decoy.escrow"))

        do {
            try await manager.setDecoyPIN("6666")
            XCTFail("Expected decoyEscrowUnreadable")
        } catch {
            XCTAssertEqual(error as? LockManagerError, .decoyEscrowUnreadable)
        }
        XCTAssertTrue(manager.hasDecoy)
        manager.lock()
        let stillOpens = await manager.unlock(pin: "7777")
        XCTAssertEqual(stillOpens, .success)
        XCTAssertEqual(manager.state, .unlocked(.decoy))
    }

    /// CK-10 nit: an unreadable escrow is reported as such, not as "must be different from your real PIN".
    @MainActor
    func testDecoyPINErrorsAreReportedAccurately() {
        XCTAssertEqual(DecoyPINView.message(for: LockManagerError.decoyEscrowUnreadable),
                       "Your decoy vault's key couldn't be read. Nothing was changed.")
        XCTAssertEqual(DecoyPINView.message(for: LockManagerError.pinInUse),
                       "Couldn't set that decoy PIN. It must be different from your real PIN.")
        XCTAssertFalse(DecoyPINView.message(for: KeychainError.authFailed).contains("different from your real PIN"))
    }

    /// LOCK-08: with no decoy, a wrong PIN still runs a second, full derivation.
    func testBurnPINAttemptRunsAFullDerivation() throws {
        let iterations = 200_000
        let salt = KeyDerivation.randomBytes(16)
        let start = Date()
        _ = try KeyDerivation.pbkdf2(password: "0000", salt: salt, iterations: iterations)
        let single = Date().timeIntervalSince(start)

        let burnStart = Date()
        VaultKeyOps.burnPINAttempt(pin: "0000", iterations: iterations)
        let burn = Date().timeIntervalSince(burnStart)
        XCTAssertGreaterThan(burn, single * 0.3, "the dummy check must cost about as much as a real one")
    }

    // MARK: - Break-in photos

    @MainActor
    func testIntruderPhotosAreOpenedOnUnlock() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        manager.lock()

        let keyFile = try VaultKeyFile.load(from: root.appendingPathComponent("primary/keys.json"))
        let jpeg = Data("not really a jpeg".utf8)
        let date = Date(timeIntervalSince1970: 1_700_000_000)
        let sealed = try IntruderSeal.seal(jpeg: jpeg, date: date, recipientPublicKey: keyFile.intruderPublicKey)
        let intruders = root.appendingPathComponent("primary/intruders", isDirectory: true)
        try FileManager.default.createDirectory(at: intruders, withIntermediateDirectories: true)
        try sealed.write(to: intruders.appendingPathComponent("1.sealed"))

        // One that can't be opened stays on disk (LOCK-06 / CK-11).
        try Data("garbage".utf8).write(to: intruders.appendingPathComponent("2.sealed"))
        // A file outside the intruder folder is never deleted by a confirm.
        let outsider = root.appendingPathComponent("primary/outsider.sealed")
        try Data("keep".utf8).write(to: outsider)

        let result = await manager.unlock(pin: "1470")
        XCTAssertEqual(result, .success)
        let photos = manager.takeIntruderPhotos()
        XCTAssertEqual(photos.count, 1)
        XCTAssertEqual(photos.first?.jpeg, jpeg)
        XCTAssertEqual(photos.first?.date.timeIntervalSince1970 ?? 0, date.timeIntervalSince1970, accuracy: 0.001)

        // Nothing is deleted until the caller confirms the import.
        XCTAssertEqual(Set(try FileManager.default.contentsOfDirectory(atPath: intruders.path)), ["1.sealed", "2.sealed"])
        XCTAssertEqual(manager.takeIntruderPhotos().count, 1, "an unconfirmed photo is offered again")

        manager.confirmIntruderPhotosImported(photos + [IntruderPhoto(date: date, jpeg: jpeg, fileURL: outsider)])
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: intruders.path), ["2.sealed"])
        XCTAssertTrue(FileManager.default.fileExists(atPath: outsider.path))
        XCTAssertTrue(manager.takeIntruderPhotos().isEmpty)
    }

    // MARK: - Erase

    @MainActor
    func testEraseEverything() async throws {
        let manager = makeManager()
        _ = try await setUpVault(manager)
        try await manager.setDecoyPIN("9999")
        try manager.eraseEverything()

        XCTAssertEqual(manager.state, .needsSetup)
        XCTAssertNil(manager.session)
        XCTAssertFalse(manager.hasDecoy)
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("primary/keys.json").path))
        XCTAssertEqual(makeManager().state, .needsSetup)
    }

    // MARK: - Keychain (device-only items; skipped where the test host has no Keychain entitlement)

    func testKeychainDeviceOnlyRoundTrip() throws {
        let account = "tests.\(UUID().uuidString)"
        defer { KeychainStore.delete(account: account) }
        do {
            try KeychainStore.set(Data([1, 2, 3]), account: account, access: .deviceOnly)
        } catch KeychainError.unexpected(let status) where status == -34018 {
            throw XCTSkip("Keychain unavailable in this test host (errSecMissingEntitlement)")
        }
        XCTAssertTrue(KeychainStore.exists(account: account))
        XCTAssertEqual(try KeychainStore.get(account: account), Data([1, 2, 3]))
        try KeychainStore.set(Data([4]), account: account, access: .deviceOnly)   // overwrite
        XCTAssertEqual(try KeychainStore.get(account: account), Data([4]))
        KeychainStore.delete(account: account)
        XCTAssertFalse(KeychainStore.exists(account: account))
        XCTAssertThrowsError(try KeychainStore.get(account: account)) { error in
            XCTAssertEqual(error as? KeychainError, .notFound)
        }
    }
}
