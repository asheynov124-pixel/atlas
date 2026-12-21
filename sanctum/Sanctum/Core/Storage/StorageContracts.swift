// SHARED CONTRACT (signatures) — implementation owned by the storage-media agent.
// Keep every public name and signature; replace the bodies, add private helpers / new files freely.
//
// On-disk layout for one slot (all files NSFileProtectionComplete, excluded from iCloud/iTunes backup):
//   <slot dir>/keys.json                         (LockManager)
//   <slot dir>/index.snc                         VaultIndex as JSON, SNC1-sealed with masterKey.indexKey; written atomically
//   <slot dir>/blobs/<2 hex>/<uuid>.<variant>.snc one SNC1 file per (item, variant)
//   <slot dir>/intruders/*.sealed                (IntruderCapture)
//   <tmp>/sanctum-plain/                         short-lived plaintext for share/export; wiped on lock and on launch
//
// Implementation notes: heavy work lives in Core/Media (MediaProcessor, DecryptingResourceLoader) and
// Core/Storage (VaultPaths, VaultFiles, IndexPersistence). `BackupService` is in BackupService.swift.

import Foundation
import UIKit
import AVFoundation
import Observation
import UniformTypeIdentifiers
import os

enum VaultStoreError: Error {
    case notFound
    case unsupportedMedia(String)
    case io(String)
}

@MainActor
@Observable
final class VaultStore {
    let session: VaultSession

    init(session: VaultSession) {
        self.session = session
        self.paths = VaultPaths(root: session.directory)
        self.indexWriter = IndexWriter(url: VaultPaths(root: session.directory).indexURL,
                                       key: session.masterKey.indexKey)
        thumbnailCache.countLimit = 600
        previewCache.countLimit = 24
    }

    /// Every item including trashed, newest capture first.
    private(set) var allItems: [MediaItem] = []
    private(set) var albums: [Album] = []
    /// Saved (debounced) whenever it is set.
    var settings: VaultSettings {
        get { storedSettings }
        set {
            storedSettings = newValue
            save()
        }
    }
    private(set) var isLoaded: Bool = false
    /// Total ciphertext bytes on disk.
    private(set) var storageBytes: Int64 = 0

    private var storedSettings = VaultSettings()

    // MARK: Internal state (not observed)

    let paths: VaultPaths
    private let indexWriter: IndexWriter
    @ObservationIgnored private var positions: [UUID: Int] = [:]
    @ObservationIgnored private var indexFileBytes: Int64 = 0
    @ObservationIgnored private var saveTask: Task<Void, Never>?
    @ObservationIgnored private var saveGeneration = 0
    private let thumbnailCache = NSCache<NSUUID, UIImage>()
    private let previewCache = NSCache<NSUUID, UIImage>()
    @ObservationIgnored private var thumbnailTasks: [UUID: Task<UIImage?, Never>] = [:]
    @ObservationIgnored private var previewTasks: [UUID: Task<UIImage?, Never>] = [:]

    private static let trashRetention: TimeInterval = 30 * 24 * 60 * 60
    private static let logger = Logger(subsystem: "app.sanctum", category: "vault-store")

    // MARK: Derived views (non-trashed unless stated)

    /// Photos, videos and Studio images; excludes break-in photos and audio.
    var library: [MediaItem] {
        allItems.filter { !$0.isTrashed && $0.source != .intruder && $0.kind != .audio }
    }
    var favorites: [MediaItem] {
        allItems.filter { !$0.isTrashed && $0.isFavorite && $0.source != .intruder }
    }
    var videos: [MediaItem] {
        allItems.filter { !$0.isTrashed && $0.kind == .video && $0.source != .intruder }
    }
    var livePhotos: [MediaItem] {
        allItems.filter { !$0.isTrashed && $0.kind == .livePhoto }
    }
    /// Everything the Studio made, audio included.
    var studioCreations: [MediaItem] {
        allItems.filter { !$0.isTrashed && $0.source == .studio }
    }
    var intruderPhotos: [MediaItem] {
        allItems.filter { !$0.isTrashed && $0.source == .intruder }
    }
    /// Trashed items (this one is the exception: only trashed), newest capture first.
    var trash: [MediaItem] {
        allItems.filter { $0.isTrashed }
    }
    func items(in album: Album) -> [MediaItem] {
        allItems.filter { !$0.isTrashed && $0.albumIDs.contains(album.id) }
    }
    func item(id: UUID) -> MediaItem? {
        if let index = positions[id], index < allItems.count, allItems[index].id == id {
            return allItems[index]
        }
        return allItems.first { $0.id == id }
    }

    // MARK: Loading and saving

    /// Decrypts the index (or creates an empty one). Purges trash older than 30 days. Wipes stale plaintext temp.
    func load() async throws {
        let paths = self.paths
        let indexKey = session.masterKey.indexKey
        let loaded: (index: VaultIndex?, blobBytes: Int64, indexBytes: Int64) = try await Task.detached(priority: .userInitiated) {
            try VaultFiles.prepareDirectories(paths)
            VaultFiles.wipePlaintextArea()
            let index = try IndexCodec.read(from: paths.indexURL, key: indexKey)
            return (index: index,
                    blobBytes: VaultFiles.totalSize(of: paths.blobsDirectory),
                    indexBytes: VaultFiles.fileSize(at: paths.indexURL) ?? 0)
        }.value

        let index = loaded.index ?? VaultIndex()
        allItems = index.items.sorted(by: Self.isOrderedBefore)
        albums = index.albums
        storedSettings = index.settings
        indexFileBytes = loaded.indexBytes
        storageBytes = loaded.blobBytes + loaded.indexBytes
        rebuildPositions()
        isLoaded = true

        let cutoff = Date().addingTimeInterval(-Self.trashRetention)
        let expired = allItems.filter { ($0.deletedAt ?? .distantFuture) < cutoff }.map(\.id)
        if !expired.isEmpty {
            purge(expired)
        } else if loaded.index == nil {
            await flush()
        }
    }

    /// Debounced atomic save of the index; call after mutations (the mutators below already do).
    func save() {
        guard isLoaded else { return }
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 400_000_000)
            guard !Task.isCancelled else { return }
            await self?.writeIndexNow()
        }
    }

    func flush() async {
        guard isLoaded else { return }
        saveTask?.cancel()
        saveTask = nil
        await writeIndexNow()
    }

    private func writeIndexNow() async {
        saveGeneration += 1
        let generation = saveGeneration
        let snapshot = VaultIndex(version: 1, items: allItems, albums: albums, settings: storedSettings)
        do {
            try await indexWriter.write(snapshot, generation: generation)
            if let size = VaultFiles.fileSize(at: paths.indexURL) {
                storageBytes = max(0, storageBytes - indexFileBytes + size)
                indexFileBytes = size
            }
        } catch {
            Self.logger.error("Index save failed: \(String(describing: error), privacy: .public)")
        }
    }

    // MARK: Adding

    /// Seals a file (moved/copied from `fileURL`, plaintext source deleted afterwards if it lives in tmp),
    /// generates thumbnail + preview off the main actor, reads pixel size/duration/EXIF date/GPS if not given.
    @discardableResult
    func add(fileAt fileURL: URL, metadata: ImportMetadata) async throws -> MediaItem {
        defer {
            VaultFiles.removeIfTemporary(fileURL)
            VaultFiles.removeIfTemporary(metadata.pairedVideoURL)
        }
        guard let plainSize = VaultFiles.fileSize(at: fileURL) else { throw VaultStoreError.notFound }

        let analysis = try await Task.detached(priority: .userInitiated) {
            try await MediaProcessor.analyze(fileAt: fileURL, metadata: metadata)
        }.value

        let createdAt = Self.wholeSeconds(Self.captureDate(metadata: metadata, analysis: analysis))
        if let existing = duplicate(byteSize: plainSize, createdAt: createdAt, filename: metadata.originalFilename) {
            // Importing something that sits in Recently Deleted brings it back.
            if existing.isTrashed { restore([existing.id]) }
            return item(id: existing.id) ?? existing
        }

        let id = UUID()
        let paths = self.paths
        let masterKey = session.masterKey
        let pairedVideo = metadata.kind == .livePhoto ? metadata.pairedVideoURL : nil
        let sealed = try await Task.detached(priority: .userInitiated) {
            try MediaProcessor.seal(id: id, original: fileURL, pairedVideo: pairedVideo,
                                    analysis: analysis, paths: paths, masterKey: masterKey)
        }.value

        let item = MediaItem(
            id: id,
            kind: metadata.kind,
            createdAt: createdAt,
            importedAt: Self.wholeSeconds(Date()),
            pixelWidth: analysis.pixelWidth,
            pixelHeight: analysis.pixelHeight,
            duration: analysis.duration,
            byteSize: sealed.byteSize,
            originalFilename: metadata.originalFilename,
            uti: metadata.uti,
            source: metadata.source,
            albumIDs: metadata.albumIDs.filter { albumID in albums.contains { $0.id == albumID } },
            location: metadata.location ?? analysis.location,
            generation: metadata.generation,
            placeholderHex: analysis.placeholderHex
        )
        insert(item)
        storageBytes += sealed.ciphertextBytes
        save()
        return item
    }

    @discardableResult
    func add(data: Data, metadata: ImportMetadata) async throws -> MediaItem {
        let folder = VaultPaths.plaintextRoot.appendingPathComponent("incoming", isDirectory: true)
        let ext = UTType(metadata.uti)?.preferredFilenameExtension ?? "bin"
        let url = folder.appendingPathComponent("\(UUID().uuidString).\(ext)", isDirectory: false)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try data.write(to: url, options: [.completeFileProtection])
        } catch {
            try? FileManager.default.removeItem(at: url)
            throw VaultStoreError.io("Could not stage the file for sealing.")
        }
        return try await add(fileAt: url, metadata: metadata)
    }

    /// Same plaintext size, capture date (to the second) and filename means the same file.
    private func duplicate(byteSize: Int64, createdAt: Date, filename: String?) -> MediaItem? {
        allItems.first {
            $0.byteSize == byteSize
                && $0.originalFilename == filename
                && abs($0.createdAt.timeIntervalSince(createdAt)) < 1
        }
    }

    /// Files from the Files app carry their import time as `createdAt`, so the embedded capture date wins there.
    private static func captureDate(metadata: ImportMetadata, analysis: MediaAnalysis) -> Date {
        switch metadata.source {
        case .files: return analysis.captureDate ?? metadata.createdAt
        default: return metadata.createdAt
        }
    }

    /// ISO-8601 in the index keeps whole seconds; trimming here keeps memory and disk identical.
    private static func wholeSeconds(_ date: Date) -> Date {
        Date(timeIntervalSince1970: floor(date.timeIntervalSince1970))
    }

    // MARK: Mutating

    func update(_ item: MediaItem) {
        guard let index = indexOf(item.id) else { return }
        let dateChanged = allItems[index].createdAt != item.createdAt
        allItems[index] = item
        if dateChanged {
            allItems.sort(by: Self.isOrderedBefore)
            rebuildPositions()
        }
        save()
    }

    func setFavorite(_ ids: [UUID], _ favorite: Bool) {
        mutate(ids) { $0.isFavorite = favorite }
    }

    func moveToTrash(_ ids: [UUID]) {
        let now = Self.wholeSeconds(Date())
        mutate(ids) { if $0.deletedAt == nil { $0.deletedAt = now } }
    }

    func restore(_ ids: [UUID]) {
        mutate(ids) { $0.deletedAt = nil }
    }

    /// Permanently deletes items and their blobs.
    func purge(_ ids: [UUID]) {
        let doomed = Set(ids)
        guard !doomed.isEmpty else { return }
        var freed: Int64 = 0
        for id in doomed where positions[id] != nil {
            freed += VaultFiles.removeBlobs(of: id, paths: paths)
            try? FileManager.default.removeItem(at: VaultPaths.plaintextDirectory(for: id))
            forgetCachedImages(for: id)
        }
        allItems.removeAll { doomed.contains($0.id) }
        for index in albums.indices where albums[index].coverItemID.map({ doomed.contains($0) }) == true {
            albums[index].coverItemID = nil
        }
        rebuildPositions()
        storageBytes = max(0, storageBytes - freed)
        save()
    }

    func emptyTrash() {
        purge(trash.map(\.id))
    }

    // MARK: Albums

    @discardableResult
    func createAlbum(named name: String, symbol: String = "rectangle.stack") -> Album {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let album = Album(id: UUID(), name: trimmed.isEmpty ? "Untitled Album" : trimmed,
                          createdAt: Self.wholeSeconds(Date()), symbol: symbol)
        albums.append(album)
        save()
        return album
    }

    func renameAlbum(_ id: UUID, to name: String) {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, let index = albums.firstIndex(where: { $0.id == id }) else { return }
        albums[index].name = trimmed
        save()
    }

    /// Deletes the album only; its items stay in the library.
    func deleteAlbum(_ id: UUID) {
        guard albums.contains(where: { $0.id == id }) else { return }
        albums.removeAll { $0.id == id }
        for index in allItems.indices where allItems[index].albumIDs.contains(id) {
            allItems[index].albumIDs.remove(id)
        }
        save()
    }

    func add(_ itemIDs: [UUID], toAlbum albumID: UUID) {
        guard albums.contains(where: { $0.id == albumID }) else { return }
        mutate(itemIDs) { $0.albumIDs.insert(albumID) }
    }

    func remove(_ itemIDs: [UUID], fromAlbum albumID: UUID) {
        mutate(itemIDs) { $0.albumIDs.remove(albumID) }
        if let index = albums.firstIndex(where: { $0.id == albumID }),
           let cover = albums[index].coverItemID, itemIDs.contains(cover) {
            albums[index].coverItemID = nil
            save()
        }
    }

    // MARK: Reading

    /// Decrypted images, memory-cached (NSCache), decoded off the main actor.
    func thumbnail(for id: UUID) async -> UIImage? {
        await cachedImage(for: id, variant: .thumbnail)
    }

    func preview(for id: UUID) async -> UIImage? {
        if let image = await cachedImage(for: id, variant: .preview) { return image }
        return await thumbnail(for: id)
    }

    /// Synchronous cache peek for instant scrolling.
    func cachedThumbnail(for id: UUID) -> UIImage? {
        thumbnailCache.object(forKey: id as NSUUID)
    }

    func originalData(for id: UUID) async throws -> Data {
        try await decryptedData(for: id, variant: .original)
    }

    /// Decrypted bytes of any variant (used by the search indexer for previews). Off the main actor.
    func decryptedData(for id: UUID, variant: BlobVariant) async throws -> Data {
        let url = paths.blobURL(for: id, variant: variant)
        guard FileManager.default.fileExists(atPath: url.path) else { throw VaultStoreError.notFound }
        let masterKey = session.masterKey
        return try await Task.detached(priority: .userInitiated) {
            try SNC1.decrypt(at: url, key: masterKey.blobKey(for: id, variant: variant))
        }.value
    }

    /// Plaintext copy in the temp area for sharing / exporting / editing. Deleted on lock.
    func temporaryPlaintextURL(for id: UUID, variant: BlobVariant = .original) async throws -> URL {
        guard let item = self.item(id: id) else { throw VaultStoreError.notFound }
        let source = paths.blobURL(for: id, variant: variant)
        guard FileManager.default.fileExists(atPath: source.path) else { throw VaultStoreError.notFound }
        let folder = VaultPaths.plaintextDirectory(for: id)
        let destination = folder.appendingPathComponent(Self.plaintextFilename(for: item, variant: variant), isDirectory: false)
        if FileManager.default.fileExists(atPath: destination.path) { return destination }
        let masterKey = session.masterKey
        try await Task.detached(priority: .userInitiated) {
            do {
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            } catch {
                throw VaultStoreError.io("Could not create the temporary folder.")
            }
            do {
                try SNC1.decryptFile(at: source, to: destination, key: masterKey.blobKey(for: id, variant: variant))
            } catch {
                try? FileManager.default.removeItem(at: destination)
                throw error
            }
            VaultFiles.protectFile(at: destination)
        }.value
        return destination
    }

    /// Streams decrypted video straight from ciphertext (no plaintext on disk).
    func playerItem(for id: UUID, variant: BlobVariant = .original) throws -> AVPlayerItem {
        guard let item = self.item(id: id) else { throw VaultStoreError.notFound }
        let blob = paths.blobURL(for: id, variant: variant)
        guard FileManager.default.fileExists(atPath: blob.path),
              let url = DecryptingResourceLoader.assetURL(for: id, variant: variant) else {
            throw VaultStoreError.notFound
        }
        let reader = try SNC1Reader(source: blob, key: session.masterKey.blobKey(for: id, variant: variant))
        return DecryptingResourceLoader.makePlayerItem(url: url, reader: reader,
                                                       contentType: Self.contentType(for: item, variant: variant))
    }

    /// Called by the app on lock: flush, drop caches, wipe plaintext temp.
    func tearDown() async {
        await flush()
        thumbnailTasks.values.forEach { $0.cancel() }
        previewTasks.values.forEach { $0.cancel() }
        thumbnailTasks.removeAll()
        previewTasks.removeAll()
        thumbnailCache.removeAllObjects()
        previewCache.removeAllObjects()
        await Task.detached(priority: .userInitiated) {
            VaultFiles.wipePlaintextArea()
        }.value
    }

    // MARK: Private helpers

    private func cachedImage(for id: UUID, variant: BlobVariant) async -> UIImage? {
        let cache = variant == .thumbnail ? thumbnailCache : previewCache
        if let image = cache.object(forKey: id as NSUUID) { return image }
        if let pending = (variant == .thumbnail ? thumbnailTasks[id] : previewTasks[id]) {
            return await pending.value
        }
        let url = paths.blobURL(for: id, variant: variant)
        let masterKey = session.masterKey
        let task = Task.detached(priority: .userInitiated) { () -> UIImage? in
            guard FileManager.default.fileExists(atPath: url.path),
                  let data = try? SNC1.decrypt(at: url, key: masterKey.blobKey(for: id, variant: variant)),
                  let image = UIImage(data: data) else { return nil }
            return image.preparingForDisplay() ?? image
        }
        setTask(task, for: id, variant: variant)
        let image = await task.value
        setTask(nil, for: id, variant: variant)
        if let image, positions[id] != nil {
            cache.setObject(image, forKey: id as NSUUID)
        }
        return image
    }

    private func setTask(_ task: Task<UIImage?, Never>?, for id: UUID, variant: BlobVariant) {
        if variant == .thumbnail { thumbnailTasks[id] = task } else { previewTasks[id] = task }
    }

    private func forgetCachedImages(for id: UUID) {
        thumbnailCache.removeObject(forKey: id as NSUUID)
        previewCache.removeObject(forKey: id as NSUUID)
        thumbnailTasks.removeValue(forKey: id)?.cancel()
        previewTasks.removeValue(forKey: id)?.cancel()
    }

    private func mutate(_ ids: [UUID], _ change: (inout MediaItem) -> Void) {
        var changed = false
        for id in Set(ids) {
            guard let index = indexOf(id) else { continue }
            change(&allItems[index])
            changed = true
        }
        if changed { save() }
    }

    private func indexOf(_ id: UUID) -> Int? {
        if let index = positions[id], index < allItems.count, allItems[index].id == id { return index }
        return allItems.firstIndex { $0.id == id }
    }

    /// Binary insertion keeps `allItems` sorted newest first without a full sort per import.
    private func insert(_ item: MediaItem) {
        var low = 0
        var high = allItems.count
        while low < high {
            let mid = (low + high) / 2
            if Self.isOrderedBefore(allItems[mid], item) { low = mid + 1 } else { high = mid }
        }
        allItems.insert(item, at: low)
        rebuildPositions()
    }

    private func rebuildPositions() {
        var map: [UUID: Int] = [:]
        map.reserveCapacity(allItems.count)
        for (index, item) in allItems.enumerated() { map[item.id] = index }
        positions = map
    }

    private nonisolated static func isOrderedBefore(_ lhs: MediaItem, _ rhs: MediaItem) -> Bool {
        if lhs.createdAt != rhs.createdAt { return lhs.createdAt > rhs.createdAt }
        return lhs.importedAt > rhs.importedAt
    }

    private static func contentType(for item: MediaItem, variant: BlobVariant) -> String {
        switch variant {
        case .original: return item.uti
        case .livePhotoVideo: return UTType.quickTimeMovie.identifier
        case .preview, .thumbnail: return UTType.jpeg.identifier
        }
    }

    private static func plaintextFilename(for item: MediaItem, variant: BlobVariant) -> String {
        let originalName = item.originalFilename.map(sanitizedFilename) ?? ""
        let base = originalName.isEmpty ? item.id.uuidString : originalName
        let stem = (base as NSString).deletingPathExtension.isEmpty ? item.id.uuidString : (base as NSString).deletingPathExtension
        switch variant {
        case .original:
            if !(base as NSString).pathExtension.isEmpty { return base }
            return "\(stem).\(UTType(item.uti)?.preferredFilenameExtension ?? "bin")"
        case .livePhotoVideo:
            return "\(stem).mov"
        case .preview:
            return "\(stem)-preview.jpg"
        case .thumbnail:
            return "\(stem)-thumbnail.jpg"
        }
    }

    private static func sanitizedFilename(_ name: String) -> String {
        var cleaned = name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
        while cleaned.hasPrefix(".") { cleaned.removeFirst() }
        return cleaned.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
