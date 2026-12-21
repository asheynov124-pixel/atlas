import XCTest
import UIKit
@testable import Sanctum

/// PRIV-7 (plaintext share / export copies are deleted when done) and PRIV-2 (a share sheet is only shown for the
/// vault that is open right now).
@MainActor
final class SharePlaintextCleanupTests: XCTestCase {
    // MARK: Fixtures

    private func makeTemporaryDirectory(_ name: String) throws -> URL {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("SharePlaintextCleanupTests-\(name)-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: directory) }
        return directory
    }

    private func makeLoadedStore() async throws -> VaultStore {
        let session = VaultSession(slot: .primary, masterKey: MasterKey.generate(),
                                   directory: try makeTemporaryDirectory("slot"))
        let store = VaultStore(session: session)
        try await store.load()
        return store
    }

    private func makePNG() -> Data {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let size = CGSize(width: 16, height: 12)
        return UIGraphicsImageRenderer(size: size, format: format).pngData { context in
            UIColor(red: 0.1, green: 0.4, blue: 0.9, alpha: 1).setFill()
            context.fill(CGRect(origin: .zero, size: size))
        }
    }

    private func addPhoto(to store: VaultStore) async throws -> MediaItem {
        let metadata = ImportMetadata(kind: .photo, uti: "public.png", source: .files,
                                      createdAt: Date(timeIntervalSince1970: 1_700_000_000),
                                      originalFilename: "blue.png")
        return try await store.add(data: makePNG(), metadata: metadata)
    }

    /// A file shaped like a `temporaryPlaintextURL` copy: `tmp/sanctum-plain/<item>/<request>/<name>`.
    private func makePlaintextCopy() throws -> URL {
        let folder = VaultPaths.plaintextDirectory(for: UUID())
            .appendingPathComponent(UUID().uuidString.lowercased(), isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appendingPathComponent("photo.jpg")
        try Data([1, 2, 3]).write(to: url)
        addTeardownBlock { try? FileManager.default.removeItem(at: folder) }
        return url
    }

    private func exists(_ url: URL) -> Bool {
        FileManager.default.fileExists(atPath: url.path)
    }

    /// Overrides the app's "open vault" for one test.
    private func setCurrentStore(_ store: VaultStore?) {
        let previous = LibrarySharePresenter.currentStore
        LibrarySharePresenter.currentStore = { store }
        addTeardownBlock {
            await MainActor.run { LibrarySharePresenter.currentStore = previous }
        }
    }

    // MARK: TemporaryPlaintextLease (PRIV-7)

    func testLeaseReleaseDeletesTheRequestFolderOnce() throws {
        let copy = try makePlaintextCopy()
        let lease = TemporaryPlaintextLease([copy])
        XCTAssertTrue(lease.isHeld)

        lease.release()
        XCTAssertFalse(lease.isHeld)
        XCTAssertFalse(exists(copy))
        XCTAssertFalse(exists(copy.deletingLastPathComponent()), "the per-request folder goes too")

        // A second release (e.g. completion handler, then deinit) is harmless.
        lease.release()
        XCTAssertFalse(lease.isHeld)
    }

    func testLeaseDeletesCopiesWhenItGoesAwayUnreleased() throws {
        let copy = try makePlaintextCopy()
        var lease: TemporaryPlaintextLease? = TemporaryPlaintextLease([copy])
        XCTAssertTrue(exists(copy))
        XCTAssertNotNil(lease)
        lease = nil
        XCTAssertFalse(exists(copy), "a sheet dismissed without its completion handler still deletes the copy")
    }

    func testLeaseNeverDeletesFilesOutsideTheTemporaryDirectory() throws {
        let caches = try XCTUnwrap(FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first)
        let outside = caches.appendingPathComponent("SharePlaintextCleanupTests-\(UUID().uuidString).bin")
        try Data([9]).write(to: outside)
        addTeardownBlock { try? FileManager.default.removeItem(at: outside) }

        TemporaryPlaintextLease([outside]).release()
        XCTAssertTrue(exists(outside))
    }

    func testLeaseDeletesRealTemporaryPlaintextCopies() async throws {
        let store = try await makeLoadedStore()
        let item = try await addPhoto(to: store)
        let original = try await store.temporaryPlaintextURL(for: item.id, variant: .original)
        let other = try await store.temporaryPlaintextURL(for: item.id, variant: .original)
        XCTAssertTrue(exists(original))

        TemporaryPlaintextLease([original]).release()
        XCTAssertFalse(exists(original))
        XCTAssertTrue(exists(other), "only the leased copy is deleted")

        store.discardTemporaryPlaintext([other])
        XCTAssertFalse(exists(other))
        await store.tearDown()
    }

    // MARK: LibrarySharePresenter (PRIV-2)

    func testPresentationRuleRequiresTheSameOpenVault() async throws {
        let store = try await makeLoadedStore()
        let decoy = try await makeLoadedStore()

        XCTAssertTrue(LibrarySharePresenter.isPresentable(from: store, current: store))
        XCTAssertFalse(LibrarySharePresenter.isPresentable(from: store, current: nil), "locked")
        XCTAssertFalse(LibrarySharePresenter.isPresentable(from: store, current: decoy), "re-unlocked into another vault")
        XCTAssertFalse(LibrarySharePresenter.isPresentable(from: nil, current: nil))
        XCTAssertTrue(LibrarySharePresenter.isPresentable(from: nil, current: store))

        await store.tearDown()
        XCTAssertTrue(store.isClosed)
        XCTAssertFalse(LibrarySharePresenter.isPresentable(from: store, current: store), "closed vault")
        XCTAssertFalse(LibrarySharePresenter.isPresentable(from: nil, current: store))
        await decoy.tearDown()
    }

    func testIsCurrentFollowsTheAppsOpenVault() async throws {
        let store = try await makeLoadedStore()
        let decoy = try await makeLoadedStore()

        setCurrentStore(store)
        XCTAssertTrue(LibrarySharePresenter.isCurrent(store))
        XCTAssertFalse(LibrarySharePresenter.isCurrent(decoy))

        setCurrentStore(nil)
        XCTAssertFalse(LibrarySharePresenter.isCurrent(store))

        await store.tearDown()
        await decoy.tearDown()
    }

    func testStaleShareAfterReUnlockIsRefusedAndItsCopiesDeleted() async throws {
        let store = try await makeLoadedStore()
        let item = try await addPhoto(to: store)
        let copy = try await store.temporaryPlaintextURL(for: item.id, variant: .original)

        // The owner locked and unlocked another vault (e.g. the decoy) before the share task finished.
        let decoy = try await makeLoadedStore()
        setCurrentStore(decoy)

        LibrarySharePresenter.present([copy], from: store)
        XCTAssertFalse(exists(copy), "the stale copy is deleted rather than shown")
        XCTAssertFalse(exists(copy.deletingLastPathComponent()))

        await store.tearDown()
        await decoy.tearDown()
    }

    func testShareWhileLockedIsRefusedAndItsCopiesDeleted() throws {
        setCurrentStore(nil)
        let copy = try makePlaintextCopy()

        LibrarySharePresenter.present([copy], from: nil)
        XCTAssertFalse(exists(copy))
    }

    func testShareFromAClosedVaultIsRefusedEvenIfStillReferencedAsCurrent() async throws {
        let store = try await makeLoadedStore()
        let item = try await addPhoto(to: store)
        let copy = try await store.temporaryPlaintextURL(for: item.id, variant: .original)
        setCurrentStore(store)

        // Close the store without letting tearDown's own wipe hide the check: recreate a copy-shaped file after it.
        await store.tearDown()
        let leftover = try makePlaintextCopy()

        LibrarySharePresenter.present([leftover, copy], from: store)
        XCTAssertFalse(exists(leftover))
        XCTAssertFalse(exists(copy))
    }
}
