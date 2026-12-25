import XCTest
import UIKit
import CryptoKit
@testable import Sanctum

// A sealed inbox item is often the only copy there is. These tests keep the rule that it is deleted only once the
// item is in the saved vault, and that an item which can't be stored is reported instead of dropped.

@MainActor
final class InboxImportTests: XCTestCase {
    private let inboxKey = Curve25519.KeyAgreement.PrivateKey()

    // MARK: Fixtures

    private func makeTemporaryDirectory(_ name: String) throws -> URL {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("InboxImportTests-\(name)-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: directory) }
        return directory
    }

    private func makeStore(slot: VaultSlot = .primary) async throws -> VaultStore {
        let session = VaultSession(slot: slot, masterKey: MasterKey.generate(), directory: try makeTemporaryDirectory("slot"))
        let store = VaultStore(session: session)
        try await store.load()
        return store
    }

    private func makePNG() -> Data {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let size = CGSize(width: 24, height: 16)
        return UIGraphicsImageRenderer(size: size, format: format).pngData { context in
            UIColor(red: 0.2, green: 0.7, blue: 0.3, alpha: 1).setFill()
            context.fill(CGRect(origin: .zero, size: size))
        }
    }

    private func seal(_ payload: Data, kind: String = "photo", uti: String = "public.png", source: String = "files",
                      filename: String = "green.png", to key: Curve25519.KeyAgreement.PrivateKey? = nil) throws -> Data {
        let header = InboxHeader(kind: kind, uti: uti, source: source,
                                 createdAt: Date(timeIntervalSince1970: 1_700_000_000), filename: filename)
        return try InboxSeal.seal(payload: payload, header: header,
                                  recipientPublicKey: (key ?? inboxKey).publicKey.rawRepresentation)
    }

    private func drop(_ data: Data, named name: String, in inbox: URL) throws -> URL {
        let url = inbox.appendingPathComponent(name, isDirectory: false)
        try data.write(to: url)
        return url
    }

    /// Makes every index write fail (blobs can still be written) until the test ends.
    private func blockIndexWrites(of store: VaultStore) throws {
        let root = store.paths.root
        try FileManager.default.setAttributes([.posixPermissions: 0o500], ofItemAtPath: root.path)
        addTeardownBlock {
            try? FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: root.path)
        }
        let probe = root.appendingPathComponent("probe", isDirectory: false)
        if (try? Data([1]).write(to: probe)) != nil {
            throw XCTSkip("This account can write to a read-only folder")
        }
    }

    private func exists(_ url: URL) -> Bool {
        FileManager.default.fileExists(atPath: url.path)
    }

    private func savedItemIDs(of store: VaultStore) throws -> [UUID] {
        let index = try IndexCodec.read(from: store.paths.indexURL, key: store.session.masterKey.indexKey)
        return try XCTUnwrap(index).items.map(\.id)
    }

    /// A drop held in memory, as if it were waiting on the Mac.
    private final class RemoteItem {
        var deletions = 0
        var savedWhenDeleted = false
    }

    private func remoteDrop(_ data: Data, item: RemoteItem, store: VaultStore) -> InboxDrop {
        InboxDrop(name: "result.snx", origin: .mac, load: { data }, delete: {
            item.deletions += 1
            item.savedWhenDeleted = ((try? self.savedItemIDs(of: store)) ?? []).count == 1
        })
    }

    // MARK: Deleting the sealed copy

    func testSealedCopyIsDeletedOnceTheItemIsInTheSavedIndex() async throws {
        let store = try await makeStore()
        let inbox = try makeTemporaryDirectory("inbox")
        let png = makePNG()
        let file = try drop(try seal(png), named: "a.snx", in: inbox)

        let count = await InboxImporter.importPending(store: store, inboxPrivateKey: inboxKey, harbor: nil, localInbox: inbox)

        XCTAssertEqual(count, 1)
        XCTAssertFalse(exists(file))
        let item = try XCTUnwrap(store.allItems.first)
        // Read straight away: the item must not depend on a save that is still pending.
        XCTAssertEqual(try savedItemIDs(of: store), [item.id])
        let original = try await store.originalData(for: item.id)
        XCTAssertEqual(original, png)
        XCTAssertEqual(InboxImporter.report(for: store).message, "1 item arrived in your vault")
    }

    func testSealedCopiesStayWhenTheIndexCannotBeSaved() async throws {
        let store = try await makeStore()
        let inbox = try makeTemporaryDirectory("inbox")
        let first = try drop(try seal(makePNG(), filename: "one.png"), named: "a.snx", in: inbox)
        let second = try drop(try seal(makePNG(), filename: "two.png"), named: "b.snx", in: inbox)
        try blockIndexWrites(of: store)

        let count = await InboxImporter.importPending(store: store, inboxPrivateKey: inboxKey, harbor: nil, localInbox: inbox)

        XCTAssertEqual(count, 0)
        XCTAssertTrue(exists(first))
        XCTAssertTrue(exists(second))
        let report = InboxImporter.report(for: store)
        XCTAssertEqual(report.imported, 0)
        XCTAssertEqual(report.notSaved, 1)
        XCTAssertNotNil(report.message)
    }

    func testAResultOnTheMacIsDeletedOnlyAfterTheIndexIsSaved() async throws {
        let store = try await makeStore()
        let item = RemoteItem()
        let sealed = try seal(makePNG(), source: "studio", filename: "Night shift abcd1234.png")

        let report = await InboxImporter.importDrops([remoteDrop(sealed, item: item, store: store)], store: store,
                                                     rawKey: inboxKey.rawRepresentation)

        XCTAssertEqual(report.imported, 1)
        XCTAssertEqual(item.deletions, 1)
        XCTAssertTrue(item.savedWhenDeleted)
    }

    func testAResultOnTheMacStaysWhenTheIndexCannotBeSaved() async throws {
        let store = try await makeStore()
        let item = RemoteItem()
        let sealed = try seal(makePNG(), source: "studio", filename: "Night shift abcd1234.png")
        try blockIndexWrites(of: store)

        let report = await InboxImporter.importDrops([remoteDrop(sealed, item: item, store: store)], store: store,
                                                     rawKey: inboxKey.rawRepresentation)

        XCTAssertEqual(report.imported, 0)
        XCTAssertEqual(item.deletions, 0)
    }

    /// The Mac may be out of reach when its copy should be deleted, so the same result can arrive twice.
    func testTheSameResultArrivingTwiceIsStoredOnce() async throws {
        let store = try await makeStore()
        let item = RemoteItem()
        let sealed = try seal(makePNG(), source: "studio", filename: "Night shift abcd1234.png")
        let waiting = remoteDrop(sealed, item: item, store: store)

        _ = await InboxImporter.importDrops([waiting], store: store, rawKey: inboxKey.rawRepresentation)
        _ = await InboxImporter.importDrops([waiting], store: store, rawKey: inboxKey.rawRepresentation)

        XCTAssertEqual(store.allItems.count, 1)
        XCTAssertEqual(item.deletions, 2)
    }

    // MARK: Items that can't be stored

    func testAFileThatCannotBeOpenedIsReportedAndKept() async throws {
        let store = try await makeStore()
        let inbox = try makeTemporaryDirectory("inbox")
        let payload = Data("not a video".utf8)
        let bad = try drop(try seal(payload, kind: "video", uti: "public.mpeg-4", filename: "clip.mp4"), named: "a.snx", in: inbox)
        let good = try drop(try seal(makePNG()), named: "b.snx", in: inbox)

        let count = await InboxImporter.importPending(store: store, inboxPrivateKey: inboxKey, harbor: nil, localInbox: inbox)

        XCTAssertEqual(count, 1, "one bad item must not hold up the others")
        XCTAssertTrue(exists(bad))
        XCTAssertFalse(exists(good))
        let report = InboxImporter.report(for: store)
        let problem = try XCTUnwrap(report.problems.first)
        XCTAssertEqual(report.problems.count, 1)
        XCTAssertEqual(problem, InboxProblem(id: "a.snx", origin: .shareSheet, filename: "clip.mp4", reason: .unsupported))
        XCTAssertTrue(problem.explanation.contains("Keep the original"))
        XCTAssertTrue(try XCTUnwrap(report.message).contains("couldn't be opened"))

        // The owner can still get the file back out.
        let copy = try await InboxImporter.plaintextCopy(ofSealedFileAt: bad, rawKey: inboxKey.rawRepresentation)
        addTeardownBlock { try? FileManager.default.removeItem(at: copy.deletingLastPathComponent().deletingLastPathComponent()) }
        XCTAssertEqual(copy.lastPathComponent, "clip.mp4")
        XCTAssertEqual(try Data(contentsOf: copy), payload)
        XCTAssertTrue(copy.path.hasPrefix(VaultPaths.plaintextRoot.path))

        // Removing it is the owner's choice, and takes it off the list.
        try await InboxImporter.discard(problem, store: store, localInbox: inbox)
        XCTAssertFalse(exists(bad))
        XCTAssertTrue(InboxImporter.report(for: store).problems.isEmpty)
    }

    func testEmptyAndForeignItemsAreReportedAndKept() async throws {
        let store = try await makeStore()
        let inbox = try makeTemporaryDirectory("inbox")
        let empty = try drop(try seal(Data()), named: "a.snx", in: inbox)
        let foreign = try drop(try seal(makePNG(), to: Curve25519.KeyAgreement.PrivateKey()), named: "b.snx", in: inbox)

        let count = await InboxImporter.importPending(store: store, inboxPrivateKey: inboxKey, harbor: nil, localInbox: inbox)

        XCTAssertEqual(count, 0)
        XCTAssertTrue(exists(empty))
        XCTAssertTrue(exists(foreign))
        XCTAssertEqual(InboxImporter.report(for: store).problems.map(\.reason), [.empty, .otherVault])
        XCTAssertFalse(InboxImporter.report(for: store).problems.contains { $0.canSaveCopy })
    }

    func testAnotherVaultIsNeverToldWhatIsWaiting() async throws {
        let primary = try await makeStore()
        let other = try await makeStore(slot: .decoy)
        let inbox = try makeTemporaryDirectory("inbox")
        let file = try drop(try seal(Data("not a video".utf8), kind: "video", uti: "public.mpeg-4"), named: "a.snx", in: inbox)

        _ = await InboxImporter.importPending(store: primary, inboxPrivateKey: inboxKey, harbor: nil, localInbox: inbox)
        XCTAssertEqual(InboxImporter.report(for: primary).problems.count, 1)
        XCTAssertEqual(InboxImporter.report(for: other), InboxImportReport())

        let count = await InboxImporter.importPending(store: other, inboxPrivateKey: inboxKey, harbor: nil, localInbox: inbox)
        XCTAssertEqual(count, 0)
        XCTAssertEqual(InboxImporter.report(for: other), InboxImportReport())
        XCTAssertNil(InboxImporter.report(for: other).message)
        XCTAssertTrue(exists(file))
    }
}

/// Words shown after an unlock.
final class InboxImportReportTests: XCTestCase {
    func testMessage() {
        XCTAssertNil(InboxImportReport().message)
        XCTAssertEqual(InboxImportReport(imported: 1).message, "1 item arrived in your vault")
        XCTAssertEqual(InboxImportReport(imported: 3).message, "3 items arrived in your vault")
        let problem = InboxProblem(id: "a.snx", origin: .shareSheet, reason: .unreadable)
        let mixed = InboxImportReport(imported: 2, problems: [problem], notSaved: 1).message ?? ""
        XCTAssertTrue(mixed.hasPrefix("2 items arrived in your vault. 1 item couldn't be opened."))
        XCTAssertTrue(mixed.contains("couldn't be saved yet"))
    }
}

/// The share extension's plaintext copies, in a folder the app can also reach.
final class ShareScratchTests: XCTestCase {
    private func makeRoot() throws -> URL {
        let root = FileManager.default.temporaryDirectory
            .appendingPathComponent("ShareScratchTests-\(UUID().uuidString)", isDirectory: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: root) }
        return root
    }

    private func makeCopy(in run: URL) throws -> URL {
        let source = FileManager.default.temporaryDirectory.appendingPathComponent("source-\(UUID().uuidString).txt")
        try Data("photo".utf8).write(to: source)
        defer { try? FileManager.default.removeItem(at: source) }
        return try ShareScratch.copy(source, named: "IMG_1.HEIC", into: run)
    }

    func testCopyKeepsNameAndContent() throws {
        let run = try ShareScratch.makeRunDirectory(in: try makeRoot())
        let copy = try makeCopy(in: run)
        XCTAssertEqual(copy.lastPathComponent, "IMG_1.HEIC")
        XCTAssertEqual(try Data(contentsOf: copy), Data("photo".utf8))
        XCTAssertEqual(copy.deletingLastPathComponent().deletingLastPathComponent().lastPathComponent, run.lastPathComponent)
    }

    func testAppRemovesAbandonedCopiesAndSparesAShareInProgress() throws {
        let root = try makeRoot()
        let abandoned = try makeCopy(in: try ShareScratch.makeRunDirectory(in: root))
        let running = try makeCopy(in: try ShareScratch.makeRunDirectory(in: root))
        let old = Date().addingTimeInterval(-ShareScratch.abandonedAfter - 60)
        try FileManager.default.setAttributes(
            [.modificationDate: old],
            ofItemAtPath: abandoned.deletingLastPathComponent().deletingLastPathComponent().path
        )

        ShareScratch.wipeAbandoned(in: root)

        XCTAssertFalse(FileManager.default.fileExists(atPath: abandoned.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: running.path))

        ShareScratch.wipe(root)
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.path))
    }
}
