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
        // Blobs go only once an index without the item is on disk (DL-4/purge ordering).
        await store.flush()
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

    /// A real key file (CK-8: restore now requires a full primary VaultKeyFile whose recovery envelope opens it).
    private func writeRealKeyFile(for session: VaultSession, slot: VaultSlot = .primary,
                                  recoveryKey: RecoveryKey) throws {
        let file = try VaultKeyOps.makeKeyFile(slot: slot, masterKey: session.masterKey, pin: "1470",
                                               pepper: KeyDerivation.randomBytes(32), iterations: 1_000,
                                               recoveryKey: recoveryKey)
        try file.write(to: VaultPaths(root: session.directory).keysURL)
    }

    func testBackupExportAndRestore() async throws {
        let session = try makeSession()
        let recoveryKey = RecoveryKey.generate()
        try writeRealKeyFile(for: session, recoveryKey: recoveryKey)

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

    /// CK-8: a backup whose index lists an item with a missing or damaged blob is refused before anything is installed.
    func testRestoreRefusesAnIncompleteBackup() async throws {
        let session = try makeSession()
        let recoveryKey = RecoveryKey.generate()
        try writeRealKeyFile(for: session, recoveryKey: recoveryKey)
        let store = try await makeLoadedStore(session: session)
        let missing = try await addPhoto(to: store, png: makePNG())
        let damaged = try await store.add(data: makePNG(), metadata: ImportMetadata(
            kind: .photo, uti: "public.png", source: .camera, createdAt: captureDate))

        let backups = try makeTemporaryDirectory("backups-incomplete")
        let package = try await BackupService.exportBackup(of: store, to: backups, progress: { _ in })
        let packaged = VaultPaths(root: package)
        try FileManager.default.removeItem(at: packaged.blobURL(for: missing.id, variant: .original))
        let damagedURL = packaged.blobURL(for: damaged.id, variant: .original)
        var bytes = try Data(contentsOf: damagedURL)
        bytes[SNC1Format.headerSize] ^= 0xFF   // inside the first chunk
        try bytes.write(to: damagedURL)

        let newRoot = try makeTemporaryDirectory("restore-incomplete")
        do {
            try await BackupService.restoreBackup(from: package, recoveryKey: recoveryKey, into: newRoot)
            XCTFail("An incomplete backup must be refused")
        } catch {
            XCTAssertEqual(error as? BackupError, .incomplete(missingItems: 2))
        }
        XCTAssertFalse(FileManager.default.fileExists(atPath: newRoot.appendingPathComponent("primary").path))
    }

    /// CK-8: only a main-vault key file can be restored as the primary slot.
    func testRestoreRefusesADecoyKeyFile() async throws {
        let session = try makeSession()
        let recoveryKey = RecoveryKey.generate()
        try writeRealKeyFile(for: session, slot: .decoy, recoveryKey: recoveryKey)
        let store = try await makeLoadedStore(session: session)
        _ = try await addPhoto(to: store, png: makePNG())

        let backups = try makeTemporaryDirectory("backups-decoy")
        let package = try await BackupService.exportBackup(of: store, to: backups, progress: { _ in })
        let newRoot = try makeTemporaryDirectory("restore-decoy")
        do {
            try await BackupService.restoreBackup(from: package, recoveryKey: recoveryKey, into: newRoot)
            XCTFail("A decoy key file must be refused")
        } catch {
            XCTAssertEqual(error as? BackupError, .invalidPackage)
        }
        XCTAssertFalse(FileManager.default.fileExists(atPath: newRoot.appendingPathComponent("primary").path))
    }

    // MARK: Audit fixes (storage-import)

    private func writeDummyKeyFile(for store: VaultStore) throws {
        try Data("{}".utf8).write(to: store.paths.keysURL)
    }

    private func indexOnDisk(_ store: VaultStore) throws -> VaultIndex? {
        try IndexCodec.read(from: store.paths.indexURL, key: store.session.masterKey.indexKey)
    }

    /// DL-8: camera and Studio captures are never collapsed into an existing item.
    func testCameraCapturesAreNeverDeduplicated() async throws {
        let store = try await makeLoadedStore()
        let png = makePNG()
        let metadata = ImportMetadata(kind: .photo, uti: "public.png", source: .camera,
                                      createdAt: captureDate, originalFilename: "capture.png")
        let first = try await store.add(data: png, metadata: metadata)
        let second = try await store.add(data: png, metadata: metadata)
        XCTAssertNotEqual(first.id, second.id)
        XCTAssertEqual(store.allItems.count, 2)

        var studio = metadata
        studio.source = .studio
        let third = try await store.add(data: png, metadata: studio)
        let fourth = try await store.add(data: png, metadata: studio)
        XCTAssertNotEqual(third.id, fourth.id)
        XCTAssertEqual(store.allItems.count, 4)
    }

    /// DL-5: an index entry whose sealed original vanished doesn't swallow a re-import.
    func testReimportReplacesEntryWhoseBlobsAreMissing() async throws {
        let store = try await makeLoadedStore()
        let png = makePNG()
        let first = try await addPhoto(to: store, png: png)
        try FileManager.default.removeItem(at: store.paths.blobURL(for: first.id, variant: .original))
        XCTAssertFalse(store.hasCompleteBlobs(for: first.id))

        let second = try await addPhoto(to: store, png: png)
        XCTAssertNotEqual(first.id, second.id)
        XCTAssertNil(store.item(id: first.id))
        XCTAssertEqual(store.allItems.map(\.id), [second.id])
        XCTAssertTrue(store.hasCompleteBlobs(for: second.id))
        let original = try await store.originalData(for: second.id)
        XCTAssertEqual(original, png)
    }

    /// DL-2 / LOCK-04: a torn-down store refuses writes and plaintext requests.
    func testStoreRefusesWorkAfterTearDown() async throws {
        let store = try await makeLoadedStore()
        let item = try await store.add(data: makePNG(), metadata: photoMetadata())
        await store.tearDown()
        XCTAssertTrue(store.isClosed)

        do {
            _ = try await store.add(data: makePNG(), metadata: photoMetadata())
            XCTFail("add after tearDown must throw")
        } catch {
            guard case VaultStoreError.io(let message) = error else {
                return XCTFail("Unexpected error \(error)")
            }
            XCTAssertEqual(message, "Vault locked")
        }
        do {
            _ = try await store.temporaryPlaintextURL(for: item.id)
            XCTFail("plaintext after tearDown must throw")
        } catch {}
        do {
            try await store.flushDurably()
            XCTFail("flushDurably after tearDown must throw")
        } catch {}

        // tearDown is idempotent.
        await store.tearDown()
    }

    /// DL-2: an add racing a lock either lands in the saved index or throws; it is never silently lost.
    func testAddRacingTearDownIsNeverLost() async throws {
        let session = try makeSession()
        let store = try await makeLoadedStore(session: session)
        let png = makePNG()
        let metadata = ImportMetadata(kind: .photo, uti: "public.png", source: .camera, createdAt: captureDate)
        let adding = Task { try await store.add(data: png, metadata: metadata) }
        await Task.yield()
        await store.tearDown()
        let outcome = await adding.result

        let reopened = try await makeLoadedStore(session: session)
        switch outcome {
        case .success(let item):
            XCTAssertNotNil(reopened.item(id: item.id), "an add that returned must be in the saved index")
            XCTAssertTrue(reopened.hasCompleteBlobs(for: item.id))
        case .failure:
            XCTAssertTrue(reopened.allItems.isEmpty)
        }
    }

    /// DL-1 support: flushDurably writes, fsyncs and re-reads the index.
    func testFlushDurablyWritesAVerifiedIndex() async throws {
        let store = try await makeLoadedStore()
        let item = try await addPhoto(to: store, png: makePNG())
        try await store.flushDurably()
        XCTAssertNil(store.lastSaveError)
        let index = try XCTUnwrap(try indexOnDisk(store))
        XCTAssertEqual(index.items.map(\.id), [item.id])
        try await store.flushDurably(verifying: [item.id])
    }

    /// Purge: the index on disk drops the item, then the blobs go; a reopened store doesn't see it.
    func testPurgeWritesIndexThenDeletesBlobs() async throws {
        let session = try makeSession()
        let store = try await makeLoadedStore(session: session)
        let keep = try await store.add(data: makePNG(), metadata: photoMetadata())
        let doomed = try await store.add(
            data: makePNG(),
            metadata: ImportMetadata(kind: .photo, uti: "public.png", source: .camera, createdAt: captureDate))
        try await store.flushDurably()

        store.purge([doomed.id])
        await store.flush()
        let index = try XCTUnwrap(try indexOnDisk(store))
        XCTAssertEqual(index.items.map(\.id), [keep.id])
        XCTAssertFalse(blobExists(store, doomed.id, .original))
        XCTAssertTrue(blobExists(store, keep.id, .original))

        let reopened = try await makeLoadedStore(session: session)
        XCTAssertEqual(reopened.allItems.map(\.id), [keep.id])
    }

    /// PRIV-7: every plaintext request gets its own copy, and callers can delete it after the share.
    func testTemporaryPlaintextCopiesAreFreshAndDiscardable() async throws {
        let store = try await makeLoadedStore()
        let png = makePNG()
        let item = try await store.add(data: png, metadata: photoMetadata())

        let first = try await store.temporaryPlaintextURL(for: item.id)
        let second = try await store.temporaryPlaintextURL(for: item.id)
        XCTAssertNotEqual(first, second)
        XCTAssertEqual(first.lastPathComponent, "red.png")
        XCTAssertEqual(try Data(contentsOf: second), png)

        store.discardTemporaryPlaintext([first])
        XCTAssertFalse(FileManager.default.fileExists(atPath: first.path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: first.deletingLastPathComponent().path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: second.path))

        // URLs outside the plaintext area are never touched.
        let outside = try writeTemporaryPNG(png)
        store.discardTemporaryPlaintext([outside])
        XCTAssertTrue(FileManager.default.fileExists(atPath: outside.path))
        try? FileManager.default.removeItem(at: outside)

        store.discardTemporaryPlaintext([second])
        XCTAssertFalse(FileManager.default.fileExists(atPath: second.path))
    }

    /// PRIV-4: the launch / lock wipe clears both plaintext temp areas.
    func testWipeAllPlaintextTempClearsImportAndPlaintextAreas() throws {
        let importFile = ImportTempStorage.newFileURL(pathExtension: "jpg")
        try Data([1, 2, 3]).write(to: importFile)
        let plainFolder = VaultPaths.plaintextDirectory(for: UUID())
        try FileManager.default.createDirectory(at: plainFolder, withIntermediateDirectories: true)
        let plainFile = plainFolder.appendingPathComponent("leftover.jpg")
        try Data([4, 5, 6]).write(to: plainFile)

        VaultStore.wipeAllPlaintextTemp()
        XCTAssertFalse(FileManager.default.fileExists(atPath: importFile.path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: plainFile.path))
    }

    /// LOCK-04: two stores for one slot share one writer, so an older store's write can't land last.
    func testStoresForTheSameSlotShareOneIndexWriter() throws {
        let session = try makeSession()
        let paths = VaultPaths(root: session.directory)
        let first = VaultSlotRegistry.writer(for: paths, key: session.masterKey.indexKey)
        let second = VaultSlotRegistry.writer(for: paths, key: session.masterKey.indexKey)
        XCTAssertTrue(first === second)
        let otherKey = VaultSlotRegistry.writer(for: paths, key: MasterKey.generate().indexKey)
        XCTAssertFalse(first === otherKey)
    }

    /// DL-9: the export copies only blobs the saved index references.
    func testBackupExportCopiesOnlyReferencedBlobs() async throws {
        let store = try await makeLoadedStore()
        try writeDummyKeyFile(for: store)
        let item = try await addPhoto(to: store, png: makePNG())
        let orphanID = UUID()
        let orphan = store.paths.blobURL(for: orphanID, variant: .original)
        try FileManager.default.createDirectory(at: orphan.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data([9, 9, 9]).write(to: orphan)

        let backups = try makeTemporaryDirectory("export-referenced")
        let package = try await BackupService.exportBackup(of: store, to: backups, progress: { _ in })
        let packaged = VaultPaths(root: package)
        XCTAssertTrue(FileManager.default.fileExists(atPath: packaged.blobURL(for: item.id, variant: .original).path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: packaged.blobURL(for: orphanID, variant: .original).path))
        let index = try XCTUnwrap(try IndexCodec.read(from: packaged.indexURL, key: store.session.masterKey.indexKey))
        XCTAssertEqual(index.items.map(\.id), [item.id])
    }

    /// DL-9: an export never produces a package whose index lists an item without its original.
    func testBackupExportRefusesWhenAnOriginalIsMissing() async throws {
        let store = try await makeLoadedStore()
        try writeDummyKeyFile(for: store)
        let item = try await addPhoto(to: store, png: makePNG())
        try FileManager.default.removeItem(at: store.paths.blobURL(for: item.id, variant: .original))

        let backups = try makeTemporaryDirectory("export-missing")
        do {
            _ = try await BackupService.exportBackup(of: store, to: backups, progress: { _ in })
            XCTFail("Export must refuse a vault with a missing original")
        } catch let error as BackupError {
            if case .io = error {} else { XCTFail("Unexpected error \(error)") }
        }
        let leftovers = try FileManager.default.contentsOfDirectory(atPath: backups.path)
        XCTAssertTrue(leftovers.isEmpty, "no partial package may be left behind")
    }
}
