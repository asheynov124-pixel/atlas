import XCTest
import UIKit
import CryptoKit
@testable import Sanctum

@MainActor
final class StorageTests: XCTestCase {
    private var captureDate: Date { Date(timeIntervalSince1970: 1_700_000_000) }

    // MARK: Fixtures

    private func makeTemporaryDirectory(_ name: String) throws -> URL {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("StorageTests-\(name)-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: directory) }
        return directory
    }

    private func makeSession() throws -> VaultSession {
        VaultSession(slot: .primary, masterKey: MasterKey.generate(), directory: try makeTemporaryDirectory("slot"))
    }

    private func makeLoadedStore(session: VaultSession? = nil) async throws -> VaultStore {
        let store = VaultStore(session: try session ?? makeSession())
        try await store.load()
        return store
    }

    /// A solid reddish 64×48 PNG.
    private func makePNG() -> Data {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        format.preferredRange = .standard
        let size = CGSize(width: 64, height: 48)
        return UIGraphicsImageRenderer(size: size, format: format).pngData { context in
            UIColor(red: 0.9, green: 0.2, blue: 0.1, alpha: 1).setFill()
            context.fill(CGRect(origin: .zero, size: size))
        }
    }

    private func writeTemporaryPNG(_ data: Data) throws -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("import-\(UUID().uuidString).png")
        try data.write(to: url)
        return url
    }

    private func photoMetadata() -> ImportMetadata {
        ImportMetadata(kind: .photo, uti: "public.png", source: .files, createdAt: captureDate, originalFilename: "red.png")
    }

    private func addPhoto(to store: VaultStore, png: Data) async throws -> MediaItem {
        try await store.add(fileAt: try writeTemporaryPNG(png), metadata: photoMetadata())
    }

    private func blobExists(_ store: VaultStore, _ id: UUID, _ variant: BlobVariant) -> Bool {
        FileManager.default.fileExists(atPath: store.paths.blobURL(for: id, variant: variant).path)
    }

    // MARK: Tests

    func testAddPopulatesItemAndSealsBlobs() async throws {
        let store = try await makeLoadedStore()
        XCTAssertTrue(store.isLoaded)
        XCTAssertTrue(store.allItems.isEmpty)

        let png = makePNG()
        let source = try writeTemporaryPNG(png)
        let item = try await store.add(fileAt: source, metadata: photoMetadata())

        XCTAssertEqual(item.kind, .photo)
        XCTAssertEqual(item.source, .files)
        XCTAssertEqual(item.uti, "public.png")
        XCTAssertEqual(item.pixelWidth, 64)
        XCTAssertEqual(item.pixelHeight, 48)
        XCTAssertEqual(item.byteSize, Int64(png.count))
        XCTAssertEqual(item.originalFilename, "red.png")
        XCTAssertEqual(item.createdAt, captureDate)
        XCTAssertFalse(item.isTrashed)
        XCTAssertFalse(FileManager.default.fileExists(atPath: source.path), "plaintext source in tmp must be deleted")

        let hex = try XCTUnwrap(item.placeholderHex)
        XCTAssertEqual(hex.count, 7)
        XCTAssertTrue(hex.hasPrefix("#"))
        let red = Int(hex.dropFirst().prefix(2), radix: 16) ?? 0
        let green = Int(hex.dropFirst(3).prefix(2), radix: 16) ?? 255
        XCTAssertGreaterThan(red, green)

        XCTAssertTrue(blobExists(store, item.id, .original))
        XCTAssertTrue(blobExists(store, item.id, .preview))
        XCTAssertTrue(blobExists(store, item.id, .thumbnail))
        XCTAssertFalse(blobExists(store, item.id, .livePhotoVideo))
        XCTAssertGreaterThan(store.storageBytes, Int64(png.count))
        XCTAssertEqual(store.library.map(\.id), [item.id])

        let decryptedThumbnail = await store.thumbnail(for: item.id)
        let thumbnail = try XCTUnwrap(decryptedThumbnail)
        XCTAssertGreaterThan(thumbnail.size.width, 0)
        XCTAssertLessThanOrEqual(max(thumbnail.size.width, thumbnail.size.height), 512)
        XCTAssertEqual(thumbnail.size.width / thumbnail.size.height, 64.0 / 48.0, accuracy: 0.05)
        XCTAssertNotNil(store.cachedThumbnail(for: item.id))
        let preview = await store.preview(for: item.id)
        XCTAssertNotNil(preview)

        let original = try await store.originalData(for: item.id)
        XCTAssertEqual(original, png)
    }

    func testIndexPersistsAcrossInstances() async throws {
        let session = try makeSession()
        let store = try await makeLoadedStore(session: session)
        let item = try await addPhoto(to: store, png: makePNG())
        store.setFavorite([item.id], true)
        var settings = store.settings
        settings.gridColumns = 5
        store.settings = settings
        await store.flush()

        XCTAssertTrue(FileManager.default.fileExists(atPath: store.paths.indexURL.path))

        let reopened = try await makeLoadedStore(session: session)
        XCTAssertEqual(reopened.allItems, store.allItems)
        XCTAssertEqual(reopened.item(id: item.id)?.isFavorite, true)
        XCTAssertEqual(reopened.favorites.map(\.id), [item.id])
        XCTAssertEqual(reopened.settings.gridColumns, 5)
        let reopenedThumbnail = await reopened.thumbnail(for: item.id)
        XCTAssertNotNil(reopenedThumbnail)

        let wrongKey = VaultSession(slot: .primary, masterKey: MasterKey.generate(), directory: session.directory)
        let intruder = VaultStore(session: wrongKey)
        do {
            try await intruder.load()
            XCTFail("Loading with the wrong key must fail")
        } catch {
            XCTAssertFalse(intruder.isLoaded)
        }
    }

    func testDuplicateImportReturnsExistingItem() async throws {
        let store = try await makeLoadedStore()
        let png = makePNG()
        let first = try await addPhoto(to: store, png: png)
        let second = try await addPhoto(to: store, png: png)
        XCTAssertEqual(first.id, second.id)
        XCTAssertEqual(store.allItems.count, 1)
    }

    func testTrashRestoreAndPurgeRemoveBlobs() async throws {
        let store = try await makeLoadedStore()
        let item = try await addPhoto(to: store, png: makePNG())
        let bytesWithItem = store.storageBytes

        store.moveToTrash([item.id])
        XCTAssertTrue(store.library.isEmpty)
        XCTAssertEqual(store.trash.map(\.id), [item.id])
        XCTAssertNotNil(store.item(id: item.id)?.deletedAt)

        store.restore([item.id])
        XCTAssertTrue(store.trash.isEmpty)
        XCTAssertEqual(store.library.map(\.id), [item.id])

        store.moveToTrash([item.id])
        store.emptyTrash()
        XCTAssertTrue(store.allItems.isEmpty)
        XCTAssertNil(store.item(id: item.id))
        for variant in BlobVariant.allCases {
            XCTAssertFalse(blobExists(store, item.id, variant), "\(variant) blob must be deleted")
        }
        XCTAssertLessThan(store.storageBytes, bytesWithItem)
        XCTAssertNil(store.cachedThumbnail(for: item.id))
        let thumbnailAfterPurge = await store.thumbnail(for: item.id)
        XCTAssertNil(thumbnailAfterPurge)
    }

    func testExpiredTrashIsPurgedOnLoad() async throws {
        let session = try makeSession()
        let store = try await makeLoadedStore(session: session)
        var item = try await addPhoto(to: store, png: makePNG())
        item.deletedAt = Date().addingTimeInterval(-31 * 24 * 60 * 60)
        store.update(item)
        await store.flush()

        let reopened = try await makeLoadedStore(session: session)
        XCTAssertTrue(reopened.allItems.isEmpty)
        XCTAssertFalse(blobExists(reopened, item.id, .original))
        XCTAssertFalse(blobExists(reopened, item.id, .thumbnail))
    }

    func testAlbumOperations() async throws {
        let session = try makeSession()
        let store = try await makeLoadedStore(session: session)
        let item = try await addPhoto(to: store, png: makePNG())

        let album = store.createAlbum(named: "  Trips  ", symbol: "airplane")
        XCTAssertEqual(store.albums.map(\.name), ["Trips"])
        XCTAssertEqual(album.symbol, "airplane")

        store.add([item.id], toAlbum: album.id)
        XCTAssertEqual(store.items(in: album).map(\.id), [item.id])

        store.renameAlbum(album.id, to: "Summer")
        await store.flush()
        let reopened = try await makeLoadedStore(session: session)
        let reopenedAlbum = try XCTUnwrap(reopened.albums.first)
        XCTAssertEqual(reopenedAlbum.name, "Summer")
        XCTAssertEqual(reopened.items(in: reopenedAlbum).map(\.id), [item.id])

        store.remove([item.id], fromAlbum: album.id)
        XCTAssertTrue(store.items(in: album).isEmpty)

        store.add([item.id], toAlbum: album.id)
        store.deleteAlbum(album.id)
        XCTAssertTrue(store.albums.isEmpty)
        XCTAssertEqual(store.item(id: item.id)?.albumIDs, [])
        XCTAssertEqual(store.library.count, 1, "deleting an album keeps its items")
    }

    func testAddDataAndTemporaryPlaintextIsWipedOnTearDown() async throws {
        let store = try await makeLoadedStore()
        let png = makePNG()
        let item = try await store.add(data: png, metadata: photoMetadata())

        let url = try await store.temporaryPlaintextURL(for: item.id)
        XCTAssertTrue(url.path.contains("sanctum-plain"))
        XCTAssertEqual(url.lastPathComponent, "red.png")
        XCTAssertEqual(try Data(contentsOf: url), png)

        await store.tearDown()
        XCTAssertFalse(FileManager.default.fileExists(atPath: url.path))
        XCTAssertNil(store.cachedThumbnail(for: item.id))
    }

    func testBackupExportAndRestore() async throws {
        let session = try makeSession()
        let recoveryKey = RecoveryKey.generate()
        let sealed = try AES.GCM.seal(session.masterKey.rawRepresentation, using: recoveryKey.wrappingKey)
        let combined = try XCTUnwrap(sealed.combined)
        let envelope = KeyEnvelope(salt: Data(), iterations: 0, sealedMasterKey: combined)
        struct RecoveryOnly: Encodable { var recovery: KeyEnvelope }
        try JSONEncoder().encode(RecoveryOnly(recovery: envelope)).write(to: VaultPaths(root: session.directory).keysURL)

        let store = try await makeLoadedStore(session: session)
        let item = try await addPhoto(to: store, png: makePNG())

        let backups = try makeTemporaryDirectory("backups")
        let package = try await BackupService.exportBackup(of: store, to: backups, progress: { _ in })
        XCTAssertEqual(package.pathExtension, "sanctumbackup")
        XCTAssertTrue(FileManager.default.fileExists(atPath: package.appendingPathComponent("keys.json").path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: package.appendingPathComponent("index.snc").path))

        let newRoot = try makeTemporaryDirectory("restore")
        do {
            try await BackupService.restoreBackup(from: package, recoveryKey: RecoveryKey.generate(), into: newRoot)
            XCTFail("A different recovery key must be rejected")
        } catch {
            XCTAssertEqual(error as? BackupError, .wrongRecoveryKey)
        }

        try await BackupService.restoreBackup(from: package, recoveryKey: recoveryKey, into: newRoot)
        let restoredSession = VaultSession(slot: .primary, masterKey: session.masterKey,
                                           directory: newRoot.appendingPathComponent("primary", isDirectory: true))
        let restored = try await makeLoadedStore(session: restoredSession)
        XCTAssertEqual(restored.allItems.map(\.id), [item.id])
        let restoredThumbnail = await restored.thumbnail(for: item.id)
        XCTAssertNotNil(restoredThumbnail)

        do {
            try await BackupService.restoreBackup(from: package, recoveryKey: recoveryKey, into: newRoot)
            XCTFail("Restoring over an existing primary vault must fail")
        } catch {
            XCTAssertEqual(error as? BackupError, .destinationExists)
        }
    }
}
