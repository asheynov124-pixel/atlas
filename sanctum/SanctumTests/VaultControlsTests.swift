import XCTest
@testable import Sanctum

/// Settings looks and works the same in every vault, and nothing done from the decoy reaches the real one.
final class VaultControlsTests: XCTestCase {
    private var root: URL!
    private var secrets: InMemorySecretStore!
    private var defaults: UserDefaults!
    private var suite = ""

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory
            .appendingPathComponent("VaultControlsTests-\(UUID().uuidString)", isDirectory: true)
        secrets = InMemorySecretStore()
        suite = "VaultControlsTests-\(UUID().uuidString)"
        defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    }

    override func tearDownWithError() throws {
        defaults.removePersistentDomain(forName: suite)
        try? FileManager.default.removeItem(at: root)
    }

    @MainActor
    private func makeManager() async throws -> LockManager {
        let manager = LockManager(rootDirectory: root, secretStore: secrets)
        manager.iterationsOverride = 1_000
        manager.intruderCaptureEnabled = false
        _ = try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
        manager.confirmRecoveryKeySaved()
        return manager
    }

    @MainActor
    private func controls(_ manager: LockManager) async throws -> VaultControls {
        let store = VaultStore(session: try XCTUnwrap(manager.session))
        try await store.load()
        return VaultControls(lock: manager, store: store, defaults: defaults)
    }

    @MainActor
    private func openDecoy(_ manager: LockManager) async throws -> VaultControls {
        if !manager.hasDecoy { try await manager.setDecoyPIN("9999") }
        manager.lock()
        let opened = await manager.unlock(pin: "9999")
        XCTAssertEqual(opened, .success)
        XCTAssertEqual(manager.state, .unlocked(.decoy))
        return try await controls(manager)
    }

    @MainActor
    func testTheDecoyHasTheRowsOfANewVault() async throws {
        let manager = try await makeManager()
        defer { try? manager.eraseEverything() }
        let primary = try await controls(manager)
        let primaryRows = [true, false].map { primary.securityRows(hasBiometry: $0) }
        let primarySwitches = primary.deviceSwitches

        let decoy = try await openDecoy(manager)
        XCTAssertEqual([true, false].map { decoy.securityRows(hasBiometry: $0) }, primaryRows)
        XCTAssertEqual(decoy.deviceSwitches, primarySwitches)
        XCTAssertFalse(decoy.showsDecoy, "it doesn't say that a decoy is set up")
        XCTAssertFalse(decoy.isPasscodeBackupOn)
        XCTAssertFalse(decoy.isBiometricUnlockOn)
        XCTAssertFalse(decoy.canUseBiometrics, "Face ID opens only the real vault")
    }

    /// Every switch keeps what it was set to, in the decoy only.
    @MainActor
    func testTheDecoysSwitchesStayAndNeverReachTheRealVault() async throws {
        let manager = try await makeManager()
        defer { try? manager.eraseEverything() }
        var decoy = try await openDecoy(manager)
        let primaryKeys = try Data(contentsOf: root.appendingPathComponent("primary/keys.json"))
        let mirrorsAtNight = MirrorEngine.shared.isAutomatic

        try await decoy.setPasscodeBackup(true)
        try await decoy.setDecoyPIN("5555", ownPIN: "9999")
        decoy.setMirrorsAtNight(!mirrorsAtNight)
        XCTAssertTrue(decoy.isPasscodeBackupOn)
        XCTAssertEqual(decoy.securityRows(hasBiometry: false).last, .removeDecoy)
        XCTAssertEqual(decoy.mirrorsAtNight, !mirrorsAtNight)
        XCTAssertFalse(manager.isPasscodeFallbackEnabled)
        XCTAssertEqual(MirrorEngine.shared.isAutomatic, mirrorsAtNight)
        await decoy.store.flush()

        decoy = try await openDecoy(manager)
        XCTAssertTrue(decoy.isPasscodeBackupOn, "still on the next time")
        XCTAssertTrue(decoy.showsDecoy)
        try await decoy.removeDecoy()
        XCTAssertFalse(decoy.showsDecoy)
        XCTAssertTrue(manager.hasDecoy, "the vault that is open is not deleted")

        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("primary/keys.json")), primaryKeys)
        manager.lock()
        let primary = await manager.unlock(pin: "1470")
        XCTAssertEqual(primary, .success)
        let real = try await controls(manager)
        XCTAssertFalse(real.isPasscodeBackupOn)
        XCTAssertNil(real.store.settings.ownSwitches)
    }

    @MainActor
    func testASecondPINMustDifferFromTheOneInUse() async throws {
        let manager = try await makeManager()
        defer { try? manager.eraseEverything() }
        let decoy = try await openDecoy(manager)
        do {
            try await decoy.setDecoyPIN("9999", ownPIN: "9999")
            XCTFail("Expected pinInUse")
        } catch {
            XCTAssertEqual(error as? LockManagerError, .pinInUse)
        }
        // The real vault's PIN gets no special answer.
        try await decoy.setDecoyPIN("1470", ownPIN: "9999")
        XCTAssertTrue(decoy.showsDecoy)
    }

    @MainActor
    func testANewRecoveryKeyInTheDecoyLeavesTheRealOneAlone() async throws {
        let manager = try await makeManager()
        defer { try? manager.eraseEverything() }
        let decoy = try await openDecoy(manager)
        let primaryURL = root.appendingPathComponent("primary/keys.json")
        let decoyURL = root.appendingPathComponent("decoy/keys.json")
        let primaryBefore = try Data(contentsOf: primaryURL)
        let decoyBefore = try VaultKeyFile.load(from: decoyURL)

        let key = try decoy.makeRecoveryKeyCandidate()
        do {
            try await decoy.commitRecoveryKey(key)
            XCTFail("Expected ownerCheckRequired")
        } catch {
            XCTAssertEqual(error as? LockManagerError, .ownerCheckRequired)
        }
        _ = await manager.confirmOwner(pin: "9999", for: .replaceRecoveryKey)
        try await decoy.commitRecoveryKey(key)

        XCTAssertEqual(try Data(contentsOf: primaryURL), primaryBefore)
        let decoyAfter = try VaultKeyFile.load(from: decoyURL)
        XCTAssertEqual(decoyAfter.slot, .decoy)
        XCTAssertNotEqual(decoyAfter.recovery?.sealedMasterKey, decoyBefore.recovery?.sealedMasterKey)
        manager.lock()
        let opened = await manager.unlock(pin: "9999")
        XCTAssertEqual(opened, .success)
    }

    // MARK: - Disguise and panic

    @MainActor
    func testDisguiseChangedFromTheDecoyIsOnlyOnLoan() async throws {
        let manager = try await makeManager()
        defer { try? manager.eraseEverything() }
        let primary = try await controls(manager)
        primary.changeDeviceSwitches {
            $0.calculatorCover = true
            $0.panicAction = PanicAction.decoy.rawValue
        }
        let owners = primary.deviceSwitches

        let decoy = try await openDecoy(manager)
        XCTAssertTrue(decoy.deviceSwitches.calculatorCover, "the lock screen has already shown the calculator")
        XCTAssertEqual(decoy.deviceSwitches.panicAction, PanicAction.lock.rawValue, "it doesn't name a decoy")
        decoy.changeDeviceSwitches { $0.calculatorCover = false }
        decoy.changeDeviceSwitches { $0.shake = true }
        XCTAssertFalse(defaults.bool(forKey: DisguiseSettings.calculatorCoverKey), "it takes effect")
        XCTAssertTrue(defaults.bool(forKey: PanicSettings.shakeKey))

        DeviceSwitchLoan.returnToOwner(in: defaults)
        XCTAssertEqual(DeviceSwitchLoan.current(in: defaults), owners)
        XCTAssertFalse(decoy.deviceSwitches.calculatorCover, "the decoy still shows its own choice")
        XCTAssertTrue(decoy.deviceSwitches.shake)
    }

    func testReturningTheSwitchesRestoresTheOnesNeverSet() {
        DeviceSwitchLoan.returnToOwner(in: defaults)
        XCTAssertNil(defaults.object(forKey: PanicSettings.faceDownKey), "nothing on loan, nothing changes")
        DeviceSwitchLoan.lend(DeviceSwitches(faceDown: true), in: defaults)
        DeviceSwitchLoan.lend(DeviceSwitches(shake: true), in: defaults)
        XCTAssertTrue(defaults.bool(forKey: PanicSettings.shakeKey))
        DeviceSwitchLoan.returnToOwner(in: defaults)
        for key in [DisguiseSettings.calculatorCoverKey, PanicSettings.faceDownKey, PanicSettings.shakeKey,
                    PanicSettings.actionKey, DeviceSwitchLoan.ownerChoicesKey] {
            XCTAssertNil(defaults.object(forKey: key), key)
        }
    }

    // MARK: - Stored settings

    /// Indexes written before the decoy had its own switches still open.
    func testOlderSettingsStillDecode() throws {
        let encoded = try JSONEncoder().encode(VaultSettings())
        var object = try XCTUnwrap(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        object["ownSwitches"] = nil
        object["autoLockSeconds"] = 30
        let decoded = try JSONDecoder().decode(VaultSettings.self, from: JSONSerialization.data(withJSONObject: object))
        XCTAssertEqual(decoded.autoLockSeconds, 30)
        XCTAssertNil(decoded.ownSwitches)
    }
}
