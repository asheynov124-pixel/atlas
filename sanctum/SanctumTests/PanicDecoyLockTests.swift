import XCTest
@testable import Sanctum

/// LockManager's panic-decoy additions (disguise-fun): the PIN-less copy of the decoy key and the rules around it.
final class PanicDecoyLockTests: XCTestCase {
    private var root: URL!
    private var store: InMemorySecretStore!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory
            .appendingPathComponent("PanicDecoyLockTests-\(UUID().uuidString)", isDirectory: true)
        store = InMemorySecretStore()
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    @MainActor
    private func makeManagerWithDecoy() async throws -> LockManager {
        let manager = LockManager(rootDirectory: root, secretStore: store)
        manager.iterationsOverride = 1_000
        _ = try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
        try await manager.setDecoyPIN("9999")
        return manager
    }

    @MainActor
    func testPanicOpensOnlyTheDecoyAfterALock() async throws {
        let manager = try await makeManagerWithDecoy()
        defer { try? manager.eraseEverything() }
        XCTAssertFalse(manager.isPanicDecoyEnabled)

        try manager.enablePanicDecoy()
        XCTAssertTrue(manager.isPanicDecoyEnabled)

        // Never over an open session.
        let whileUnlocked = await manager.unlockDecoyForPanic()
        XCTAssertFalse(whileUnlocked)
        XCTAssertEqual(manager.state, .unlocked(.primary))

        manager.lock()
        let opened = await manager.unlockDecoyForPanic()
        XCTAssertTrue(opened)
        XCTAssertEqual(manager.state, .unlocked(.decoy))
        XCTAssertEqual(manager.session?.slot, .decoy)
        XCTAssertFalse(manager.mustChooseNewPIN)

        // The decoy can't create or refresh the copy.
        XCTAssertThrowsError(try manager.enablePanicDecoy()) { error in
            XCTAssertEqual(error as? LockManagerError, .unavailableInThisVault)
        }
    }

    @MainActor
    func testDisablingOrRemovingTheDecoyRemovesThePanicCopy() async throws {
        let manager = try await makeManagerWithDecoy()
        defer { try? manager.eraseEverything() }

        try manager.enablePanicDecoy()
        manager.disablePanicDecoy()
        XCTAssertFalse(manager.isPanicDecoyEnabled)
        manager.lock()
        let afterDisable = await manager.unlockDecoyForPanic()
        XCTAssertFalse(afterDisable)
        XCTAssertEqual(manager.state, .locked)

        _ = await manager.unlock(pin: "1470")
        try manager.enablePanicDecoy()
        try await manager.setDecoyPIN(nil)
        XCTAssertFalse(manager.hasDecoy)
        XCTAssertFalse(manager.isPanicDecoyEnabled)
        manager.lock()
        let afterRemoval = await manager.unlockDecoyForPanic()
        XCTAssertFalse(afterRemoval)
    }

    @MainActor
    func testChangingTheDecoyPINKeepsAnEnabledPanicCopyWorking() async throws {
        let manager = try await makeManagerWithDecoy()
        defer { try? manager.eraseEverything() }
        try manager.enablePanicDecoy()

        // A new decoy PIN re-keys the same decoy (same master key); the refreshed copy still opens it.
        try await manager.setDecoyPIN("8888")
        XCTAssertTrue(manager.isPanicDecoyEnabled)
        manager.lock()
        let opened = await manager.unlockDecoyForPanic()
        XCTAssertTrue(opened)
        XCTAssertEqual(manager.state, .unlocked(.decoy))
    }
}
