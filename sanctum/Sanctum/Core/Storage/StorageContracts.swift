// SHARED CONTRACT (signatures) — implementation owned by the storage-media agent.
// Keep every public name and signature; replace the bodies, add private helpers / new files freely.
//
// On-disk layout for one slot (all files NSFileProtectionComplete, excluded from iCloud/iTunes backup):
//   <slot dir>/keys.json                         (LockManager)
//   <slot dir>/index.snc                         VaultIndex as JSON, SNC1-sealed with masterKey.indexKey; written atomically
//   <slot dir>/blobs/<2 hex>/<uuid>.<variant>.snc one SNC1 file per (item, variant)
//   <slot dir>/intruders/*.sealed                (IntruderCapture)
//   <tmp>/sanctum-plain/                         short-lived plaintext for share/export; wiped on lock and on launch

import Foundation
import UIKit
import AVFoundation
import Observation

enum VaultStoreError: Error {
    case notFound
    case unsupportedMedia(String)
    case io(String)
}

@MainActor
@Observable
final class VaultStore {
    let session: VaultSession

    init(session: VaultSession) { fatalError("unimplemented") }

    /// Every item including trashed, newest capture first.
    private(set) var allItems: [MediaItem] = []
    private(set) var albums: [Album] = []
    var settings: VaultSettings = VaultSettings() // didSet → save()
    private(set) var isLoaded: Bool = false
    /// Total ciphertext bytes on disk.
    private(set) var storageBytes: Int64 = 0

    // Derived views (non-trashed unless stated)
    var library: [MediaItem] { fatalError("unimplemented") }
    var favorites: [MediaItem] { fatalError("unimplemented") }
    var videos: [MediaItem] { fatalError("unimplemented") }
    var livePhotos: [MediaItem] { fatalError("unimplemented") }
    var studioCreations: [MediaItem] { fatalError("unimplemented") }
    var intruderPhotos: [MediaItem] { fatalError("unimplemented") }
    var trash: [MediaItem] { fatalError("unimplemented") }
    func items(in album: Album) -> [MediaItem] { fatalError("unimplemented") }
    func item(id: UUID) -> MediaItem? { fatalError("unimplemented") }

    /// Decrypts the index (or creates an empty one). Purges trash older than 30 days. Wipes stale plaintext temp.
    func load() async throws { fatalError("unimplemented") }
    /// Debounced atomic save of the index; call after mutations (the mutators below already do).
    func save() { fatalError("unimplemented") }
    func flush() async { fatalError("unimplemented") }

    /// Seals a file (moved/copied from `fileURL`, plaintext source deleted afterwards if it lives in tmp),
    /// generates thumbnail + preview off the main actor, reads pixel size/duration/EXIF date/GPS if not given.
    @discardableResult
    func add(fileAt fileURL: URL, metadata: ImportMetadata) async throws -> MediaItem { fatalError("unimplemented") }
    @discardableResult
    func add(data: Data, metadata: ImportMetadata) async throws -> MediaItem { fatalError("unimplemented") }

    func update(_ item: MediaItem) { fatalError("unimplemented") }
    func setFavorite(_ ids: [UUID], _ favorite: Bool) { fatalError("unimplemented") }
    func moveToTrash(_ ids: [UUID]) { fatalError("unimplemented") }
    func restore(_ ids: [UUID]) { fatalError("unimplemented") }
    /// Permanently deletes items and their blobs.
    func purge(_ ids: [UUID]) { fatalError("unimplemented") }
    func emptyTrash() { fatalError("unimplemented") }

    @discardableResult
    func createAlbum(named name: String, symbol: String = "rectangle.stack") -> Album { fatalError("unimplemented") }
    func renameAlbum(_ id: UUID, to name: String) { fatalError("unimplemented") }
    func deleteAlbum(_ id: UUID) { fatalError("unimplemented") }
    func add(_ itemIDs: [UUID], toAlbum albumID: UUID) { fatalError("unimplemented") }
    func remove(_ itemIDs: [UUID], fromAlbum albumID: UUID) { fatalError("unimplemented") }

    /// Decrypted images, memory-cached (NSCache), decoded off the main actor.
    func thumbnail(for id: UUID) async -> UIImage? { fatalError("unimplemented") }
    func preview(for id: UUID) async -> UIImage? { fatalError("unimplemented") }
    /// Synchronous cache peek for instant scrolling.
    func cachedThumbnail(for id: UUID) -> UIImage? { fatalError("unimplemented") }
    func originalData(for id: UUID) async throws -> Data { fatalError("unimplemented") }
    /// Plaintext copy in the temp area for sharing / exporting / editing. Deleted on lock.
    func temporaryPlaintextURL(for id: UUID, variant: BlobVariant = .original) async throws -> URL { fatalError("unimplemented") }
    /// Streams decrypted video straight from ciphertext (no plaintext on disk).
    func playerItem(for id: UUID, variant: BlobVariant = .original) throws -> AVPlayerItem { fatalError("unimplemented") }

    /// Called by the app on lock: flush, drop caches, wipe plaintext temp.
    func tearDown() async { fatalError("unimplemented") }
}

/// Encrypted, portable backups (.sanctumbackup = a folder package / zip of keys.json + index.snc + blobs).
/// Restorable on any device with the Recovery Key.
enum BackupService {
    static func exportBackup(of store: VaultStore, to directory: URL, progress: @escaping @Sendable (Double) -> Void) async throws -> URL { fatalError("unimplemented") }
    /// Validates the package with the recovery key, then installs it as the primary slot (replacing nothing if one exists → throws).
    static func restoreBackup(from url: URL, recoveryKey: RecoveryKey, into rootDirectory: URL) async throws { fatalError("unimplemented") }
}
