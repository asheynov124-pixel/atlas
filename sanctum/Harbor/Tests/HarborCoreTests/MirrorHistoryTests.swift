import XCTest
import CryptoKit
@testable import HarborCore

/// What the mirror replaces or deletes stays on the Mac for a while, out of the phone's sight.
final class MirrorHistoryTests: XCTestCase {
    /// A clock the test moves by hand.
    final class TestClock: @unchecked Sendable {
        private let lock = NSLock()
        private var date = Date(timeIntervalSince1970: 1_798_173_481)   // 2026-12-25 04:38:01 UTC

        func now() -> Date {
            lock.lock()
            defer { lock.unlock() }
            return date
        }

        func advance(days: Double) {
            lock.lock()
            defer { lock.unlock() }
            date = date.addingTimeInterval(days * 86_400)
        }
    }

    var root: URL!
    var paths: HarborPaths!
    var clock: TestClock!
    var store: MirrorStore!
    let vault = VaultID("3f2504e0-4f89-41d3-9a0c-0305e82c3301")!
    let blob = "blobs/ab/x.original.snc"

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("harbor-history-\(UUID().uuidString)", isDirectory: true)
        paths = HarborPaths(root: root)
        try paths.prepare()
        let clock = TestClock()
        self.clock = clock
        store = MirrorStore(paths: paths, now: { clock.now() })
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    func upload(_ path: String, _ text: String) async throws {
        let data = Data(text.utf8)
        let sink = try store.makeUploadSink(expectedSHA256: Hex.encode(SHA256.hash(data: data)),
                                            expectedLength: Int64(data.count))
        try sink.write(data)
        try await store.commit(sink, vault: vault, path: MirrorPath(path)!)
    }

    func delete(_ path: String) async throws {
        try await store.delete(vault, MirrorPath(path)!)
    }

    /// Relative path → contents of every file under a folder of the vault.
    func files(in folder: String) throws -> [String: String] {
        let base = paths.vaultDirectory(vault).appendingPathComponent(folder, isDirectory: true)
        guard let enumerator = FileManager.default.enumerator(atPath: base.path) else { return [:] }
        var found: [String: String] = [:]
        while let relative = enumerator.nextObject() as? String {
            let url = base.appendingPathComponent(relative)
            guard FileOps.stat(url)?.isRegularFile == true else { continue }
            found[relative] = String(decoding: try Data(contentsOf: url), as: UTF8.self)
        }
        return found
    }

    func mirrored() async throws -> [String] {
        try await store.manifest(vault).map(\.path)
    }

    // MARK: Deleting and replacing

    func testADeletedBlobMovesToADatedFolder() async throws {
        try await upload("keys.json", "keys")
        try await upload(blob, "photo")
        try await delete(blob)
        XCTAssertEqual(try files(in: "Recently Deleted"), ["2026-12-25/blobs/ab/x.original.snc": "photo"])

        // It's gone as far as the phone can tell.
        let listed = try await mirrored()
        XCTAssertEqual(listed, ["keys.json"])
        let info = try await store.fileInfo(vault, MirrorPath(blob)!)
        XCTAssertNil(info)
        let summaries = await store.summaries()
        XCTAssertEqual(summaries.map(\.files), [1])
        XCTAssertEqual(summaries.map(\.bytes), [4])
        // Its empty folder went too.
        XCTAssertFalse(FileManager.default.fileExists(atPath: paths.vaultDirectory(vault).appendingPathComponent("blobs").path))
        XCTAssertEqual(MirrorHistory(paths: paths).trashUsage(vault).files, 1)
        XCTAssertEqual(MirrorHistory(paths: paths).trashUsage(vault).bytes, 5)
    }

    func testAReplacedBlobIsKeptAndNothingInTheTrashIsOverwritten() async throws {
        for text in ["one", "two", "three"] { try await upload(blob, text) }
        try await delete(blob)
        XCTAssertEqual(try files(in: "Recently Deleted"), [
            "2026-12-25/blobs/ab/x.original.snc": "one",
            "2026-12-25 2/blobs/ab/x.original.snc": "two",
            "2026-12-25 3/blobs/ab/x.original.snc": "three",
        ])
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: paths.tmpDirectory.path), [])
    }

    func testSendingTheSameBytesAgainKeepsNothing() async throws {
        for path in ["keys.json", "index.snc", blob] {
            try await upload(path, "same")
            try await upload(path, "same")
        }
        XCTAssertEqual(try files(in: "Recently Deleted"), [:])
        XCTAssertEqual(try files(in: "Earlier Versions"), [:])
    }

    func testAFolderInTheWayOfAnUploadIsKept() async throws {
        try await upload("blobs/ab/x.original.snc", "photo")
        try await upload("blobs/cd", "a file")
        try await delete("blobs/cd")
        try await upload("blobs", "odd")   // a file where the folder of photos was
        let listed = try await mirrored()
        XCTAssertEqual(listed, ["blobs"])
        XCTAssertEqual(try files(in: "Recently Deleted"), [
            "2026-12-25/blobs/cd": "a file",
            "2026-12-25 2/blobs/ab/x.original.snc": "photo",
        ])
        // The day's first folder has a file at blobs/cd, so this one can't go in there.
        try await delete("blobs")
        try await upload("blobs/cd/y.original.snc", "another")
        try await delete("blobs/cd/y.original.snc")
        XCTAssertEqual(try files(in: "Recently Deleted").values.sorted(), ["a file", "another", "odd", "photo"])
    }

    func testAnUploadThatFailsItsChecksChangesNothing() async throws {
        try await upload("keys.json", "good")
        let sink = try store.makeUploadSink(expectedSHA256: String(repeating: "0", count: 64), expectedLength: 3)
        try sink.write(Data("bad".utf8))
        do {
            try await store.commit(sink, vault: vault, path: MirrorPath("keys.json")!)
            XCTFail("expected a hash mismatch")
        } catch {
            XCTAssertEqual(error as? MirrorError, .hashMismatch)
        }
        XCTAssertEqual(try files(in: "Earlier Versions"), [:])
    }

    func testAnUploadIsRefusedWhenTheOldFileCantBeKept() async throws {
        try await upload("keys.json", "old")
        // A file where the folder for earlier versions belongs.
        try Data("x".utf8).write(to: paths.versionsDirectory(vault))
        do {
            try await upload("keys.json", "new")
            XCTFail("expected a failure")
        } catch {
            XCTAssertEqual(error as? MirrorError, .storageFailed)
        }
        XCTAssertEqual(try Data(contentsOf: paths.fileURL(vault, MirrorPath("keys.json")!)), Data("old".utf8))
    }

    // MARK: Earlier versions

    func testEarlierKeysAndIndexAreKept() async throws {
        try await upload("keys.json", "old keys")
        try await upload("index.snc", "old index")
        try await upload("index.snc", "new index")
        try await upload("keys.json", "new keys")
        XCTAssertEqual(try files(in: "Earlier Versions"), [
            "2026-12-25 04-38-01.000 UTC keys.json": "old keys",
            "2026-12-25 04-38-01.000 UTC index.snc": "old index",
        ])
        // Deleting them keeps them as well.
        try await delete("keys.json")
        XCTAssertEqual(try files(in: "Earlier Versions")["2026-12-25 04-38-01.001 UTC keys.json"], "new keys")
        let listed = try await mirrored()
        XCTAssertEqual(listed, ["index.snc"])
    }

    func testOneBusyDayCantPushOutEarlierVersions() async throws {
        try await upload("index.snc", "from yesterday")
        clock.advance(days: 1)
        for number in 0..<20 {
            try await upload("index.snc", "today \(number)")
            clock.advance(days: 1.0 / 1440)
        }
        let kept = try files(in: "Earlier Versions")
        XCTAssertEqual(kept.count, 6)
        XCTAssertEqual(Set(kept.values), ["from yesterday", "today 14", "today 15", "today 16", "today 17", "today 18"])
    }

    func testTheNumberOfEarlierVersionsIsFixed() async throws {
        for number in 0..<50 {
            try await upload("index.snc", "index \(number)")
            clock.advance(days: 1)
        }
        let kept = try files(in: "Earlier Versions")
        XCTAssertEqual(kept.count, 30)
        XCTAssertTrue(kept.values.contains("index 48"))
        XCTAssertFalse(kept.values.contains("index 18"))
    }

    func testAgeAloneNeverRemovesAnEarlierVersion() async throws {
        try await upload("keys.json", "old keys")
        try await upload("keys.json", "new keys")
        clock.advance(days: 400)
        await store.removeExpiredTrash()
        try await upload("keys.json", "newest keys")
        XCTAssertEqual(try files(in: "Earlier Versions").values.sorted(), ["new keys", "old keys"])
    }

    func testTheVersionJustReplacedStaysWhenTheClockGoesBack() async throws {
        for number in 0..<10 {
            try await upload("keys.json", "keys \(number)")
            clock.advance(days: 1.0 / 1440)
        }
        clock.advance(days: -8.5 / 1440)   // between the first and the second version of the day
        try await upload("keys.json", "newest")
        XCTAssertTrue(try files(in: "Earlier Versions").values.contains("keys 9"))
    }

    func testOnlyHarborsOwnNamesAreRemoved() {
        var names = (10..<30).map { "2026-12-25 04-38-\($0).000 UTC keys.json" }
        names += ["keys.json", "my copy UTC keys.json", "2026-12-25 04-38-01.000 UTC index.snc"]
        let removed = MirrorHistory.versionsToRemove(names, of: "keys.json")
        XCTAssertEqual(removed, (11..<25).map { "2026-12-25 04-38-\($0).000 UTC keys.json" })
    }

    // MARK: Cleaning

    func testTheTrashIsEmptiedAfterThirtyDays() async throws {
        try await upload(blob, "photo")
        try await upload("blobs/cd/y.original.snc", "later")
        try await delete(blob)
        clock.advance(days: 1)
        try await delete("blobs/cd/y.original.snc")
        let mine = paths.trashDirectory(vault).appendingPathComponent("my own folder", isDirectory: true)
        try FileOps.ensureDirectory(mine)

        clock.advance(days: 29)   // the first deletion is exactly 30 days old
        await store.removeExpiredTrash()
        XCTAssertEqual(try files(in: "Recently Deleted").values.sorted(), ["later", "photo"])

        clock.advance(days: 1)
        await store.removeExpiredTrash()
        XCTAssertEqual(try files(in: "Recently Deleted").values.sorted(), ["later"])

        clock.advance(days: 1)
        await store.removeExpiredTrash()
        XCTAssertEqual(try files(in: "Recently Deleted"), [:])
        XCTAssertTrue(FileManager.default.fileExists(atPath: mine.path))   // not Harbor's: left alone
    }

    func testTrashFolderNames() {
        XCTAssertEqual(MirrorHistory.trashDay("2026-12-25"), Date(timeIntervalSince1970: 1_798_156_800))
        XCTAssertEqual(MirrorHistory.trashDay("2026-12-25 12"), Date(timeIntervalSince1970: 1_798_156_800))
        for name in ["", "2026", "2026-12", "2026-13-01", "2026-12-25 copy", "2026-12-25 2 3", "2026-1-2", ".DS_Store"] {
            XCTAssertNil(MirrorHistory.trashDay(name), name)
        }
    }

    // MARK: Out of the phone's reach

    func testNoRequestCanNameTheKeptFiles() async throws {
        try await upload("keys.json", "one")
        try await upload("keys.json", "two")
        try await upload(blob, "photo")
        try await delete(blob)
        for name in try files(in: "Recently Deleted").keys { XCTAssertNil(MirrorPath("Recently Deleted/" + name)) }
        for name in try files(in: "Earlier Versions").keys { XCTAssertNil(MirrorPath("Earlier Versions/" + name)) }
        let target = "/v1/vaults/\(vault.rawValue)/files/Recently%20Deleted%2F2026-12-25%2Fblobs%2Fab%2Fx.original.snc"
        guard case .badRequest = Route.match(path: target) else { return XCTFail("expected a refusal") }
    }

    // MARK: Keeping a file while a new one takes its place

    func testKeepingAFileNeverTouchesTheSource() throws {
        let source = root.appendingPathComponent("source")
        let linked = root.appendingPathComponent("linked")
        let copied = root.appendingPathComponent("copied")   // what a volume without hard links gets
        try Data("bytes".utf8).write(to: source)
        try FileOps.linkOrCopy(source, to: linked, tmpDirectory: paths.tmpDirectory)
        try FileOps.copyDurably(source, to: copied, tmpDirectory: paths.tmpDirectory)
        for url in [source, linked, copied] {
            XCTAssertEqual(try Data(contentsOf: url), Data("bytes".utf8))
        }
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: paths.tmpDirectory.path), [])
        XCTAssertThrowsError(try FileOps.linkOrCopy(root.appendingPathComponent("missing"),
                                                    to: root.appendingPathComponent("nowhere"),
                                                    tmpDirectory: paths.tmpDirectory))
    }
}
