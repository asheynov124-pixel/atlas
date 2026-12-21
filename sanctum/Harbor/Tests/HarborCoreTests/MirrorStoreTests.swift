import XCTest
@testable import HarborCore

final class MirrorStoreTests: XCTestCase {
    var root: URL!
    var paths: HarborPaths!
    let vault = VaultID("3f2504e0-4f89-41d3-9a0c-0305e82c3301")!
    static let helloSHA = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("harbor-tests-\(UUID().uuidString)", isDirectory: true)
        paths = HarborPaths(root: root)
        try paths.prepare()
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    func upload(_ store: MirrorStore, _ path: String, _ data: Data, sha: String? = nil) async throws {
        let sink = try store.makeUploadSink(expectedSHA256: sha ?? Hex.encode(sha256(data)), expectedLength: Int64(data.count))
        try sink.write(data)
        try await store.commit(sink, vault: vault, path: MirrorPath(path)!)
    }

    func sha256(_ data: Data) -> [UInt8] {
        let url = root.appendingPathComponent("hash-\(UUID().uuidString)")
        try! data.write(to: url)
        defer { try? FileManager.default.removeItem(at: url) }
        return Array(Hex.decode(try! FileOps.sha256(ofFileAt: url))!)
    }

    func testFileHashing() throws {
        let url = root.appendingPathComponent("hello.txt")
        try Data("hello".utf8).write(to: url)
        XCTAssertEqual(try FileOps.sha256(ofFileAt: url), Self.helloSHA)
        let big = root.appendingPathComponent("big.bin")
        try Data(repeating: 0x61, count: 3 * 1024 * 1024 + 7).write(to: big)
        XCTAssertEqual(try FileOps.sha256(ofFileAt: big).count, 64)
    }

    func testEmptyManifestForUnknownVault() async throws {
        let store = MirrorStore(paths: paths)
        let manifest = try await store.manifest(vault)
        XCTAssertEqual(manifest, [])
    }

    func testUploadAndManifest() async throws {
        let store = MirrorStore(paths: paths)
        try await upload(store, "keys.json", Data("hello".utf8), sha: Self.helloSHA)
        try await upload(store, "blobs/ab/x.snc", Data(repeating: 7, count: 1000))
        let manifest = try await store.manifest(vault)
        XCTAssertEqual(manifest.map(\.path).sorted(), ["blobs/ab/x.snc", "keys.json"])
        let keys = try XCTUnwrap(manifest.first { $0.path == "keys.json" })
        XCTAssertEqual(keys.size, 5)
        XCTAssertEqual(keys.sha256, Self.helloSHA)

        let info = try await store.fileInfo(vault, MirrorPath("keys.json")!)
        XCTAssertEqual(info?.sha256, Self.helloSHA)
        XCTAssertEqual(try Data(contentsOf: XCTUnwrap(info?.url)), Data("hello".utf8))
        // No temp files left behind.
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: paths.tmpDirectory.path), [])
    }

    func testHashMismatchKeepsTheOldFile() async throws {
        let store = MirrorStore(paths: paths)
        try await upload(store, "keys.json", Data("hello".utf8))
        do {
            try await upload(store, "keys.json", Data("HELLO".utf8), sha: Self.helloSHA)
            XCTFail("expected a hash mismatch")
        } catch {
            XCTAssertEqual(error as? MirrorError, .hashMismatch)
        }
        let info = try await store.fileInfo(vault, MirrorPath("keys.json")!)
        XCTAssertEqual(info?.sha256, Self.helloSHA)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: paths.tmpDirectory.path), [])
    }

    func testShortBodyIsALengthMismatch() async throws {
        let store = MirrorStore(paths: paths)
        let sink = try store.makeUploadSink(expectedSHA256: Self.helloSHA, expectedLength: 10)
        try sink.write(Data("hello".utf8))
        do {
            try await store.commit(sink, vault: vault, path: MirrorPath("keys.json")!)
            XCTFail("expected a length mismatch")
        } catch {
            XCTAssertEqual(error as? MirrorError, .lengthMismatch)
        }
    }

    func testManifestNoticesChangesOnDisk() async throws {
        let store = MirrorStore(paths: paths)
        try await upload(store, "index.snc", Data("hello".utf8))
        _ = try await store.manifest(vault)
        // Change the file behind Harbor's back: the size changes, so the cached hash must not be reused.
        let url = paths.fileURL(vault, MirrorPath("index.snc")!)
        try Data("hello, world".utf8).write(to: url)
        let manifest = try await store.manifest(vault)
        XCTAssertEqual(manifest.first?.size, 12)
        XCTAssertEqual(manifest.first?.sha256, try FileOps.sha256(ofFileAt: url))
    }

    func testManifestCachePersists() async throws {
        let store = MirrorStore(paths: paths)
        try await upload(store, "index.snc", Data("hello".utf8))
        _ = try await store.manifest(vault)
        await store.flushAll()
        XCTAssertTrue(FileManager.default.fileExists(atPath: paths.manifestCacheURL(vault).path))
        let fresh = MirrorStore(paths: paths)
        let manifest = try await fresh.manifest(vault)
        XCTAssertEqual(manifest, [ManifestEntry(path: "index.snc", size: 5, sha256: Self.helloSHA)])
    }

    func testManifestSkipsStrayFiles() async throws {
        let store = MirrorStore(paths: paths)
        try await upload(store, "keys.json", Data("hello".utf8))
        let dir = paths.vaultDirectory(vault)
        try Data("x".utf8).write(to: dir.appendingPathComponent(".DS_Store"))
        try Data("x".utf8).write(to: dir.appendingPathComponent("bad name.txt"))
        let manifest = try await store.manifest(vault)
        XCTAssertEqual(manifest.map(\.path), ["keys.json"])
    }

    func testDeleteIsIdempotent() async throws {
        let store = MirrorStore(paths: paths)
        try await upload(store, "blobs/ab/x.snc", Data("hello".utf8))
        try await store.delete(vault, MirrorPath("blobs/ab/x.snc")!)
        try await store.delete(vault, MirrorPath("blobs/ab/x.snc")!)
        let manifest = try await store.manifest(vault)
        XCTAssertEqual(manifest, [])
        let info = try await store.fileInfo(vault, MirrorPath("blobs/ab/x.snc")!)
        XCTAssertNil(info)
    }

    func testAtomicWrite() throws {
        let destination = root.appendingPathComponent("config.json")
        try FileOps.writeAtomically(Data("one".utf8), to: destination, tmpDirectory: paths.tmpDirectory)
        try FileOps.writeAtomically(Data("two".utf8), to: destination, tmpDirectory: paths.tmpDirectory)
        XCTAssertEqual(try Data(contentsOf: destination), Data("two".utf8))
        let mode = try FileManager.default.attributesOfItem(atPath: destination.path)[.posixPermissions] as? Int
        XCTAssertEqual(mode, 0o600)
    }

    func testConfigStoreReloadsWhenTheFileChanges() throws {
        let store = ConfigStore(paths: paths)
        XCTAssertNil(store.current().token)
        try store.save(HarborConfig(token: "one"))
        XCTAssertEqual(store.current().token, "one")
        // Another process (harbor pair) rewrites the file.
        let other = ConfigStore(paths: paths)
        try other.save(HarborConfig(token: "two-is-longer"))
        XCTAssertEqual(store.current().token, "two-is-longer")
    }

    func testInboxStore() throws {
        let inbox = InboxStore(paths: paths)
        XCTAssertEqual(try inbox.list(vault), [])
        let name = try inbox.write(Data("sealed".utf8), vault: vault)
        let items = try inbox.list(vault)
        XCTAssertEqual(items.map(\.name), [name.rawValue])
        XCTAssertEqual(items.first?.size, 6)
        XCTAssertEqual(inbox.item(vault, name)?.size, 6)
        XCTAssertEqual(inbox.count(vault), 1)
        try inbox.delete(vault, name)
        XCTAssertNil(inbox.item(vault, name))
        XCTAssertEqual(try inbox.list(vault), [])
    }
}
