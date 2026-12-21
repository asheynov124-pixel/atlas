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

    @MainActor
    func testRegeneratedRecoveryKeyReplacesTheOldOne() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        let first = try await setUpVault(manager)
        let second = try await manager.regenerateRecoveryKey()
        XCTAssertNotEqual(first, second)
        manager.lock()

        let withOld = await manager.unlock(recoveryKey: first)
        XCTAssertFalse(withOld)
        let withNew = await manager.unlock(recoveryKey: second)
        XCTAssertTrue(withNew)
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

        let result = await manager.unlock(pin: "1470")
        XCTAssertEqual(result, .success)
        let photos = manager.takeIntruderPhotos()
        XCTAssertEqual(photos.count, 1)
        XCTAssertEqual(photos.first?.jpeg, jpeg)
        XCTAssertEqual(photos.first?.date.timeIntervalSince1970 ?? 0, date.timeIntervalSince1970, accuracy: 0.001)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: intruders.path), [])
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
