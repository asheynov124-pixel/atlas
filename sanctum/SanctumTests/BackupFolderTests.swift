import XCTest
@testable import Sanctum

/// Exported packages are a stopover: never in a device backup, replaced by the next export, gone after an erase.
final class BackupFolderTests: XCTestCase {
    private var root: URL!
    private var folder: BackupFolder!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory
            .appendingPathComponent("BackupFolderTests-\(UUID().uuidString)", isDirectory: true)
        folder = BackupFolder(root: root.appendingPathComponent("Backups", isDirectory: true))
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    @discardableResult
    private func makePackage(_ name: String, in directory: URL, age: TimeInterval = 0) throws -> URL {
        let package = directory.appendingPathComponent(name, isDirectory: true)
        try FileManager.default.createDirectory(at: package, withIntermediateDirectories: true)
        try Data("x".utf8).write(to: package.appendingPathComponent("keys.json"))
        try FileManager.default.setAttributes([.modificationDate: Date().addingTimeInterval(-age)],
                                              ofItemAtPath: package.path)
        return package
    }

    private func exists(_ url: URL) -> Bool { FileManager.default.fileExists(atPath: url.path) }

    func testTheFolderIsKeptOutOfDeviceBackups() throws {
        let directory = try folder.prepare(for: .primary)
        let package = try makePackage("Sanctum new.sanctumbackup", in: directory)
        folder.finishExport(of: package, for: .primary)
        for url in [folder.root, directory, package] {
            var fresh = url
            fresh.removeAllCachedResourceValues()
            XCTAssertEqual(try fresh.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup, true,
                           url.lastPathComponent)
        }
    }

    func testANewExportReplacesEarlierOnesOfTheSameVault() throws {
        let primary = try folder.prepare(for: .primary)
        let decoy = try folder.prepare(for: .decoy)
        XCTAssertNotEqual(primary, decoy)
        let old = try makePackage("Sanctum old.sanctumbackup", in: primary, age: 3_600)
        let justShared = try makePackage("Sanctum shared.sanctumbackup", in: primary, age: 60)
        let other = try makePackage("Sanctum other.sanctumbackup", in: decoy, age: 3_600)
        let new = try makePackage("Sanctum new.sanctumbackup", in: primary)

        folder.finishExport(of: new, for: .primary)
        XCTAssertFalse(exists(old))
        XCTAssertTrue(exists(justShared), "a share of it may still be running")
        XCTAssertTrue(exists(new))
        XCTAssertTrue(exists(other), "the other vault's packages are its own")
    }

    func testLaunchDropsForgottenPackages() throws {
        let primary = try folder.prepare(for: .primary)
        let day: TimeInterval = 24 * 3_600
        let forgotten = try makePackage("Sanctum a.sanctumbackup", in: primary, age: 2 * day)
        let recent = try makePackage("Sanctum b.sanctumbackup", in: primary, age: 3_600)
        let fromOlderVersion = try makePackage("Sanctum c.sanctumbackup", in: folder.root, age: 2 * day)
        let half = try makePackage(".\(UUID().uuidString).partial", in: primary)

        folder.cleanUpAtLaunch()
        XCTAssertFalse(exists(forgotten))
        XCTAssertFalse(exists(fromOlderVersion))
        XCTAssertFalse(exists(half))
        XCTAssertTrue(exists(recent))
    }

    @MainActor
    func testRemovingTheDecoyDeletesOnlyItsBackups() async throws {
        let app = AppModel(lock: LockManager(rootDirectory: root.appendingPathComponent("vaults"),
                                             secretStore: InMemorySecretStore()), backups: folder)
        let primary = try makePackage("Sanctum a.sanctumbackup", in: folder.prepare(for: .primary))
        let decoy = try makePackage("Sanctum b.sanctumbackup", in: folder.prepare(for: .decoy))
        await app.eraseExtrasState(for: .decoy)
        XCTAssertTrue(exists(primary))
        XCTAssertFalse(exists(decoy))
    }

    @MainActor
    func testEraseEverythingDeletesEveryBackup() async throws {
        let manager = LockManager(rootDirectory: root.appendingPathComponent("vaults"),
                                  secretStore: InMemorySecretStore())
        manager.iterationsOverride = 1_000
        _ = try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
        let app = AppModel(lock: manager, backups: folder)
        await app.didUnlock()
        let store = try XCTUnwrap(app.store)

        let package = try await BackupExports.run(of: store, to: app.backups, progress: { _ in })
        XCTAssertTrue(exists(package))
        try makePackage(".\(UUID().uuidString).partial", in: folder.prepare(for: .primary))
        try makePackage("Sanctum c.sanctumbackup", in: folder.root)

        try await app.eraseEverything()
        XCTAssertFalse(exists(folder.root))
        XCTAssertEqual(manager.state, .needsSetup)
    }

    /// An export still running when the owner erases can't leave a package behind.
    @MainActor
    func testStoppingAnExportWaitsForIt() async throws {
        let manager = LockManager(rootDirectory: root.appendingPathComponent("vaults"),
                                  secretStore: InMemorySecretStore())
        manager.iterationsOverride = 1_000
        _ = try await manager.setUp(pin: "1470", enableBiometrics: false, enablePasscodeFallback: false)
        defer { try? manager.eraseEverything() }
        let store = VaultStore(session: try XCTUnwrap(manager.session))
        try await store.load()
        let target = try XCTUnwrap(folder)

        let export = Task { try await BackupExports.run(of: store, to: target, progress: { _ in }) }
        await Task.yield()
        await BackupExports.stop()
        try target.removeAll()
        _ = await export.result
        XCTAssertFalse(exists(target.root), "nothing is written after the erase")
        await store.tearDown()
    }
}
