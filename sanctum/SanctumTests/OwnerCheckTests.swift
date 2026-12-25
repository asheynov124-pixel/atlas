import XCTest
@testable import Sanctum

/// An open vault is not proof of being its owner: the changes that give or take lasting access need the PIN again.
/// Also what survives a Recovery Key that was never confirmed.
final class OwnerCheckTests: XCTestCase {
    private var root: URL!
    private var store: InMemorySecretStore!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory
            .appendingPathComponent("OwnerCheckTests-\(UUID().uuidString)", isDirectory: true)
        store = InMemorySecretStore()
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    @MainActor
    private func makeManager() -> LockManager {
        let manager = LockManager(rootDirectory: root, secretStore: store)
        manager.iterationsOverride = 1_000
        manager.intruderCaptureEnabled = false
        return manager
    }

    @MainActor
    private func setUpVault(_ manager: LockManager) async throws -> RecoveryKey {
        try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
    }

    private func keyFile(_ slot: String) throws -> Data {
        try Data(contentsOf: root.appendingPathComponent("\(slot)/keys.json"))
    }

    @MainActor
    private func assertNeedsOwner(_ change: () async throws -> Void, line: UInt = #line) async {
        do {
            try await change()
            XCTFail("Expected ownerCheckRequired", line: line)
        } catch {
            XCTAssertEqual(error as? LockManagerError, .ownerCheckRequired, line: line)
        }
    }

    // MARK: - The check

    @MainActor
    func testLastingChangesNeedThePIN() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        let first = try await setUpVault(manager)
        let before = try keyFile("primary")

        let candidate = try manager.makeRecoveryKeyCandidate()
        await assertNeedsOwner { try await manager.commitRecoveryKey(candidate) }
        await assertNeedsOwner { try await manager.changePIN(to: "258000") }
        await assertNeedsOwner { try await manager.setPasscodeFallback(true) }
        await assertNeedsOwner { try await manager.setBiometricUnlock(true) }
        XCTAssertEqual(try keyFile("primary"), before, "nothing was written")

        manager.lock()
        let withCandidate = await manager.unlock(recoveryKey: candidate)
        XCTAssertFalse(withCandidate)
        let withFirst = await manager.unlock(recoveryKey: first)
        XCTAssertTrue(withFirst)
    }

    @MainActor
    func testTheRightPINAllowsOneChangeOfThatKind() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        let key = try XCTUnwrap(manager.session?.masterKey.rawRepresentation)

        let check = await manager.confirmOwner(pin: "1470", for: .changePIN)
        XCTAssertEqual(check, PINCheck(result: .success, interrupted: false))
        XCTAssertEqual(manager.session?.masterKey.rawRepresentation, key, "the open vault stays as it is")
        // For another change it is worth nothing, and that doesn't use it up.
        await assertNeedsOwner { try await manager.commitRecoveryKey(RecoveryKey.generate()) }
        try await manager.changePIN(to: "2580")
        await assertNeedsOwner { try await manager.changePIN(to: "3690") }

        manager.lock()
        let newPIN = await manager.unlock(pin: "2580")
        XCTAssertEqual(newPIN, .success)
    }

    @MainActor
    func testTheProofEndsWithALockAndWithTime() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        let clock = TestLockClock()
        manager.clock = clock.lockClock
        _ = try await setUpVault(manager)

        _ = await manager.confirmOwner(pin: "1470", for: .changePIN)
        manager.lock()
        _ = await manager.unlock(pin: "1470")
        await assertNeedsOwner { try await manager.changePIN(to: "2580") }

        _ = await manager.confirmOwner(pin: "1470", for: .changePIN)
        clock.monotonic += LockManager.ownerProofLifetime + 1
        await assertNeedsOwner { try await manager.changePIN(to: "2580") }
    }

    /// The same charge and the same pauses as on the lock screen, without closing the vault.
    @MainActor
    func testWrongPINsCountAndPause() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        try await manager.setDecoyPIN("9999")

        let decoyPIN = await manager.confirmOwner(pin: "9999", for: .changePIN)
        XCTAssertEqual(decoyPIN.result, .wrong(attemptsBeforeLockout: 4), "the decoy's PIN is just a wrong PIN")
        XCTAssertEqual(manager.state, .unlocked(.primary))
        XCTAssertEqual(makeManager().failedAttempts, 1, "persisted")

        for _ in 0..<4 { _ = await manager.confirmOwner(pin: "0000", for: .changePIN) }
        XCTAssertEqual(manager.failedAttempts, 5)
        XCTAssertNotNil(manager.lockedOutUntil)
        let rightPIN = await manager.confirmOwner(pin: "1470", for: .changePIN)
        guard case .lockedOut = rightPIN.result else { return XCTFail("Expected a pause, got \(rightPIN)") }
        await assertNeedsOwner { try await manager.changePIN(to: "2580") }
        XCTAssertEqual(manager.state, .unlocked(.primary))
    }

    @MainActor
    func testACheckThatStraddlesALockProvesNothing() async throws {
        let gated = ControllableSecretStore()
        let manager = LockManager(rootDirectory: root, secretStore: gated)
        manager.iterationsOverride = 1_000
        manager.intruderCaptureEnabled = false
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)

        let before = gated.gatedReadsEntered
        gated.closeGate()
        let pending = Task { await manager.confirmOwner(pin: "1470", for: .changePIN) }
        for _ in 0..<500 where gated.gatedReadsEntered <= before {
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTAssertEqual(manager.failedAttempts, 1, "charged while the derivation is still running")
        manager.lock()
        gated.openGate()
        let check = await pending.value
        XCTAssertTrue(check.interrupted)
        XCTAssertNotEqual(check.result, .success)
        XCTAssertEqual(manager.state, .locked)

        _ = await manager.unlock(pin: "1470")
        await assertNeedsOwner { try await manager.changePIN(to: "2580") }
    }

    // MARK: - The decoy's PIN

    /// The lock screen tries every PIN on the real vault first, so each new decoy PIN counts as a try there, and
    /// opening the decoy with it doesn't take that back.
    @MainActor
    func testChangingTheDecoyPINCountsAsATry() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        try await manager.setDecoyPIN("9999")
        manager.lock()
        _ = await manager.unlock(pin: "9999")
        XCTAssertEqual(manager.state, .unlocked(.decoy))

        let primaryPIN = await manager.confirmOwner(pin: "1470", for: .changePIN)
        XCTAssertEqual(primaryPIN.result, .wrong(attemptsBeforeLockout: 4), "the other PIN is just a wrong PIN here")

        var pin = "9999"
        for (count, next) in ["8881", "8882", "8883", "8884"].enumerated() {
            let own = await manager.confirmOwner(pin: pin, for: .changePIN)
            XCTAssertEqual(own.result, .success)
            try await manager.changePIN(to: next)
            pin = next
            XCTAssertEqual(manager.failedAttempts, count + 2)
            guard count < 3 else { break }
            manager.lock()
            let opened = await manager.unlock(pin: pin)
            XCTAssertEqual(opened, .success)
            XCTAssertEqual(manager.state, .unlocked(.decoy))
            XCTAssertEqual(manager.failedAttempts, count + 2, "opening the decoy keeps the charge")
        }
        manager.lock()
        let paused = await manager.unlock(pin: pin)
        guard case .lockedOut = paused else { return XCTFail("Expected a pause, got \(paused)") }
    }

    /// A decoy PIN equal to the real one says nothing: no clash is reported.
    @MainActor
    func testTheDecoyNeverHearsAboutAClash() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        try await manager.setDecoyPIN("9999")
        manager.lock()
        _ = await manager.unlock(pin: "9999")
        _ = await manager.confirmOwner(pin: "9999", for: .changePIN)
        try await manager.changePIN(to: "1470")
        XCTAssertEqual(manager.failedAttempts, 1)
    }

    // MARK: - A Recovery Key that was never confirmed

    @MainActor
    func testUnconfirmedRecoveryKeyIsRememberedUntilConfirmed() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        let key = try await setUpVault(manager)

        // The app is killed on the Recovery Key step.
        let relaunched = makeManager()
        XCTAssertNil(relaunched.recoveryKeyNotice, "nothing is said on the lock screen")
        _ = await relaunched.unlock(pin: "1470")
        XCTAssertEqual(relaunched.recoveryKeyNotice, .neverConfirmed)
        relaunched.acknowledgeRecoveryKeyNotice()
        XCTAssertNil(relaunched.recoveryKeyNotice)
        relaunched.lock()
        _ = await relaunched.unlock(pin: "1470")
        XCTAssertEqual(relaunched.recoveryKeyNotice, .neverConfirmed, "asked again after the next unlock")

        // Making and confirming a new one settles it.
        let candidate = try relaunched.makeRecoveryKeyCandidate()
        _ = await relaunched.confirmOwner(pin: "1470", for: .replaceRecoveryKey)
        try await relaunched.commitRecoveryKey(candidate)
        relaunched.lock()
        _ = await relaunched.unlock(pin: "1470")
        XCTAssertNil(relaunched.recoveryKeyNotice)
        relaunched.lock()
        let withOld = await relaunched.unlock(recoveryKey: key)
        XCTAssertFalse(withOld)
    }

    @MainActor
    func testTypingTheRecoveryKeyConfirmsIt() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        let key = try await setUpVault(manager)
        manager.lock()
        let opened = await manager.unlock(recoveryKey: key)
        XCTAssertTrue(opened)
        XCTAssertNil(manager.recoveryKeyNotice)
    }

    /// Vaults from before the mark existed count as confirmed, and so does one whose setup was finished.
    @MainActor
    func testNoNoticeForConfirmedOrOlderVaults() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        manager.confirmRecoveryKeySaved()
        manager.lock()
        _ = await manager.unlock(pin: "1470")
        XCTAssertNil(manager.recoveryKeyNotice)
    }

    // MARK: - A replacement that was cut short

    @MainActor
    func testReplacementCutShortByALockIsExplainedOnceAndNeverInTheDecoy() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        manager.confirmRecoveryKeySaved()
        try await manager.setDecoyPIN("9999")
        _ = try manager.makeRecoveryKeyCandidate()
        XCTAssertNil(manager.recoveryKeyNotice, "not while the key is on screen")
        manager.lock()

        _ = await manager.unlock(pin: "9999")
        XCTAssertNil(manager.recoveryKeyNotice)
        manager.lock()
        _ = await manager.unlock(pin: "1470")
        XCTAssertEqual(manager.recoveryKeyNotice, .replacementNotActivated)
        manager.acknowledgeRecoveryKeyNotice()
        manager.lock()
        _ = await manager.unlock(pin: "1470")
        XCTAssertNil(manager.recoveryKeyNotice)
    }

    @MainActor
    func testKeepingTheCurrentKeyLeavesNothingToExplain() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        manager.confirmRecoveryKeySaved()
        _ = try manager.makeRecoveryKeyCandidate()
        manager.discardRecoveryKeyCandidate()
        manager.lock()
        _ = await manager.unlock(pin: "1470")
        XCTAssertNil(manager.recoveryKeyNotice)
    }

    @MainActor
    func testEraseForgetsTheMarks() async throws {
        func marks() -> Set<String> {
            Set(UserDefaults.standard.dictionaryRepresentation().keys
                .filter { $0.hasSuffix(".recoveryCandidate") || $0.hasSuffix(".recoveryUnconfirmed") })
        }
        let before = marks()
        let manager = makeManager()
        _ = try await setUpVault(manager)
        _ = try manager.makeRecoveryKeyCandidate()
        XCTAssertEqual(marks().count, before.count + 2)
        try manager.eraseEverything()
        XCTAssertEqual(marks(), before)
    }

    func testTheKeyIsOffScreenDuringTheCheck() {
        XCTAssertTrue(RecoveryKeyView.showsKey(requiresConfirmation: true, isChecking: false))
        XCTAssertFalse(RecoveryKeyView.showsKey(requiresConfirmation: true, isChecking: true))
        XCTAssertTrue(RecoveryKeyView.showsKey(requiresConfirmation: false, isChecking: false))
    }

    // MARK: - Key files that leave the iPhone

    @MainActor
    func testExportedKeyFilesLookTheSameForEveryVault() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        try await manager.setDecoyPIN("9999")
        let primaryURL = root.appendingPathComponent("primary/keys.json")
        let decoyURL = root.appendingPathComponent("decoy/keys.json")

        let primary = try VaultKeyFile.bytesForExport(at: primaryURL, slot: .primary)
        XCTAssertEqual(primary, try Data(contentsOf: primaryURL), "the real vault's key file is copied byte for byte")

        let decoy = try VaultKeyFile.bytesForExport(at: decoyURL, slot: .decoy)
        XCTAssertEqual(decoy, try VaultKeyFile.bytesForExport(at: decoyURL, slot: .decoy), "stable between exports")
        XCTAssertFalse(String(decoding: decoy, as: UTF8.self).contains("decoy"))

        func shape(_ data: Data) throws -> [String] {
            let object = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
            let recovery = try XCTUnwrap(object["recovery"] as? [String: Any])
            return object.keys.sorted() + recovery.keys.sorted() + [try XCTUnwrap(object["slot"] as? String)]
        }
        XCTAssertEqual(try shape(decoy), try shape(primary))
        let decoded = try JSONDecoder().decode(VaultKeyFile.self, from: decoy)
        let real = try JSONDecoder().decode(VaultKeyFile.self, from: primary)
        XCTAssertEqual(decoded.recovery?.sealedMasterKey.count, real.recovery?.sealedMasterKey.count)
        XCTAssertEqual(decoded.recovery?.iterations, real.recovery?.iterations)
        XCTAssertEqual(decoded.recovery?.salt, real.recovery?.salt)

        // The file on this iPhone still opens with its PIN.
        manager.lock()
        let opened = await manager.unlock(pin: "9999")
        XCTAssertEqual(opened, .success)
        XCTAssertEqual(manager.state, .unlocked(.decoy))
    }

    /// Decoys set up by an earlier version have no recovery envelope: they get one the next time they open.
    @MainActor
    func testOlderDecoysAreBroughtUpToDate() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        try await manager.setDecoyPIN("9999")
        let decoyURL = root.appendingPathComponent("decoy/keys.json")
        var old = try VaultKeyFile.load(from: decoyURL)
        old.recovery = nil
        try old.write(to: decoyURL)

        let relaunched = makeManager()
        let opened = await relaunched.unlock(pin: "9999")
        XCTAssertEqual(opened, .success)
        let updated = try VaultKeyFile.load(from: decoyURL)
        XCTAssertEqual(updated.slot, .decoy)
        XCTAssertNotNil(updated.recovery)
        XCTAssertNoThrow(try VaultKeyFile.bytesForExport(at: decoyURL, slot: .decoy))

        relaunched.lock()
        _ = await relaunched.unlock(pin: "9999")
        XCTAssertEqual(try VaultKeyFile.load(from: decoyURL).recovery?.sealedMasterKey, updated.recovery?.sealedMasterKey,
                       "only once: the same envelope from then on")
    }

    /// What the mirror compares and sends for keys.json is the same bytes.
    @MainActor
    func testMirrorDescribesTheExportedKeyFile() async throws {
        let manager = makeManager()
        defer { try? manager.eraseEverything() }
        _ = try await setUpVault(manager)
        try await manager.setDecoyPIN("9999")
        for slot in VaultSlot.allCases {
            let directory = root.appendingPathComponent(slot.rawValue, isDirectory: true)
            let bytes = try VaultKeyFile.bytesForExport(at: directory.appendingPathComponent("keys.json"), slot: slot)
            let files = try MirrorScanner.scan(slotDirectory: directory, cache: MirrorHashCache(slot: slot), slot: slot)
            let keys = try XCTUnwrap(files.first { $0.path == "keys.json" })
            XCTAssertEqual(keys.sha256, HarborHash.sha256Hex(of: bytes))
            XCTAssertEqual(keys.size, Int64(bytes.count))
            let remote = files.map { HarborFileEntry(path: $0.path, size: $0.size, sha256: $0.sha256 ?? "") }
            XCTAssertTrue(MirrorPlan.make(local: files, remote: remote).uploads.isEmpty)
        }
    }
}
