import XCTest
@testable import HarborCore

/// Two copies of Harbor never work in the same data folder.
final class InstanceLockTests: XCTestCase {
    var root: URL!
    var paths: HarborPaths!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("harbor-lock-\(UUID().uuidString)", isDirectory: true)
        paths = HarborPaths(root: root)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    func testASecondCopyLeavesUploadsInProgressAlone() async throws {
        var running = try paths.prepareForServing()
        XCTAssertNotNil(running)

        let store = MirrorStore(paths: paths)
        let vault = VaultID("3f2504e0-4f89-41d3-9a0c-0305e82c3301")!
        let sink = try store.makeUploadSink(expectedSHA256: MirrorStoreTests.helloSHA, expectedLength: 5)
        try sink.write(Data("hel".utf8))

        let second = try paths.prepareForServing()
        XCTAssertNil(second)
        try sink.write(Data("lo".utf8))
        try await store.commit(sink, vault: vault, path: MirrorPath("keys.json")!)
        let info = try await store.fileInfo(vault, MirrorPath("keys.json")!)
        XCTAssertEqual(info?.sha256, MirrorStoreTests.helloSHA)

        // Once the first copy stops, the next one takes over and clears what was left behind.
        let leftover = paths.tmpDirectory.appendingPathComponent("u-leftover.part")
        try Data("x".utf8).write(to: leftover)
        XCTAssertNotNil(running)
        running = nil
        let third = try paths.prepareForServing()
        XCTAssertNotNil(third)
        XCTAssertFalse(FileManager.default.fileExists(atPath: leftover.path))
    }
}
