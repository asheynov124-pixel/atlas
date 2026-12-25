// SHARED CONTRACT (signatures) — implementation owned by the storage-media agent.
// Keep every public name and signature; replace the bodies, add private helpers / new files freely.
//
// On-disk layout for one slot (all files NSFileProtectionComplete, excluded from iCloud/iTunes backup):
//   <slot dir>/keys.json                         (LockManager)
//   <slot dir>/index.snc                         VaultIndex as JSON, SNC1-sealed with masterKey.indexKey; written atomically
//   <slot dir>/blobs/<2 hex>/<uuid>.<variant>.snc one SNC1 file per (item, variant)
//   <slot dir>/intruders/*.sealed                (IntruderCapture)
//   <slot dir>/captures/<uuid>.<ext>             private-camera files until their sealed copy is in the saved index
//                                                (VaultCaptures.swift); never mirrored, exported or shown
//   <tmp>/sanctum-plain/                         short-lived plaintext for share/export; wiped on lock and on launch
//   <tmp>/sanctum-import/                        plaintext on its way into the vault (ImportTempStorage); wiped likewise
//
// Durability and lifecycle (see DL-1, DL-2, LOCK-04 in docs/AUDIT-1.json):
// - Every index write is atomic and fsync'd; failures are recorded in `lastSaveError` and thrown by `flushDurably()`.
// - One IndexWriter per slot directory (VaultSlotRegistry), shared by every VaultStore instance of that slot.
// - A failed index write is retried until one lands (`saveWarning` says so meanwhile). If the last write before a
//   lock fails, the sealed index stays in memory and the next unlock continues from it.
// - `tearDown()` closes the store: new adds throw "Vault locked", in-flight adds finish, the index is flushed,
//   then plaintext temp is wiped. `load()` of any store waits for stores that are still tearing down; that holds
//   from the moment `beginTearDown()` returns.
// - `purge` writes the index before deleting blobs; blobs go only once an index without them is on disk.
//
// Implementation notes: heavy work lives in Core/Media (MediaProcessor, DecryptingResourceLoader) and
// Core/Storage (VaultPaths, VaultFiles, IndexPersistence). `BackupService` is in BackupService.swift.

import Foundation
import UIKit
import CryptoKit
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
        self.indexWriter = VaultSlotRegistry.writer(for: VaultPaths(root: session.directory),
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
    /// The error of the most recent failed index write; nil once a later write succeeds.
    private(set) var lastSaveError: Error? = nil
    /// True once `tearDown()` has finished: the store writes nothing any more and refuses new work.
    private(set) var isClosed: Bool = false
    /// Private-camera shots whose sealed copy is not in the saved index yet. Set only by VaultCaptures.swift.
    var unsavedCaptureCount: Int = 0

    /// Shown for as long as something in this vault is not on disk yet; nil when everything is saved.
    var saveWarning: String? {
        if unsavedCaptureCount > 0 {
            return unsavedCaptureCount == 1
                ? "1 camera shot isn't in the vault yet. Free up some space on your iPhone. Sanctum keeps trying."
                : "\(unsavedCaptureCount) camera shots aren't in the vault yet. Free up some space on your iPhone. Sanctum keeps trying."
        }
        guard lastSaveError != nil else { return nil }
        return "Your latest changes aren't saved yet. Free up some space on your iPhone and keep Sanctum open. Sanctum keeps trying."
    }

    private var storedSettings = VaultSettings()

    // MARK: Internal state (not observed)

    let paths: VaultPaths
    private let indexWriter: IndexWriter
    @ObservationIgnored private var positions: [UUID: Int] = [:]
    @ObservationIgnored private var indexFileBytes: Int64 = 0
    @ObservationIgnored private var saveTask: Task<Void, Never>?
    /// `systemUptime` of the first change no index write has picked up yet.
    @ObservationIgnored private var unsavedSince: TimeInterval?
    /// Repeats a failed save until it lands.
    @ObservationIgnored private var retryTask: Task<Void, Never>?
    /// Set when teardown starts: new adds / plaintext requests throw; in-flight ones still finish and are saved.
    @ObservationIgnored private(set) var isClosing = false
    @ObservationIgnored private var inFlightOperations = 0
    @ObservationIgnored private var drainWaiters: [CheckedContinuation<Void, Never>] = []
    @ObservationIgnored private var teardownTask: Task<Void, Never>?
    /// Purged items whose blobs are deleted only after an index without them has been written.
    @ObservationIgnored private var pendingBlobDeletions: Set<UUID> = []
    @ObservationIgnored private var blobDeletionTask: Task<Void, Never>?
    private let thumbnailCache = NSCache<NSUUID, UIImage>()
    private let previewCache = NSCache<NSUUID, UIImage>()
    @ObservationIgnored private var thumbnailTasks: [UUID: Task<UIImage?, Never>] = [:]
    @ObservationIgnored private var previewTasks: [UUID: Task<UIImage?, Never>] = [:]
    /// One rebuild of a damaged or missing thumbnail / preview per item while the vault is open.
    @ObservationIgnored private var renditionRebuilds: [UUID: Task<Bool, Never>] = [:]
    @ObservationIgnored private var lastRenditionRebuild: Task<Bool, Never>?
    // Private-camera captures (VaultCaptures.swift).
    @ObservationIgnored var openCaptures: [UUID: VaultCapture] = [:]
    @ObservationIgnored var unwrittenCaptures: [UUID: UnwrittenCapture] = [:]
    @ObservationIgnored var heldCaptureTask: Task<Int, Never>?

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

    /// Wipes every plaintext temp area (`tmp/sanctum-plain/`, `tmp/sanctum-import/`). Call at app launch before
    /// anything else; `tearDown()` does the same on lock once in-flight work has finished.
    nonisolated static func wipeAllPlaintextTemp() {
        VaultFiles.wipeAllPlaintextTemp()
    }

    /// Decrypts the index (or creates an empty one). Purges trash older than 30 days. Wipes stale plaintext temp.
    /// Waits first for any store that is still tearing down (its final index write must land before we read).
    func load() async throws {
        await VaultSlotRegistry.waitForClosingStores()
        guard !isClosing else { throw VaultStoreError.io("Vault locked") }
        let paths = self.paths
        let indexKey = session.masterKey.indexKey
        let unsaved = VaultSlotRegistry.unsavedIndex(for: paths)
        let loaded: (index: VaultIndex?, isUnsaved: Bool, blobBytes: Int64, indexBytes: Int64) = try await Task.detached(priority: .userInitiated) {
            try VaultFiles.prepareDirectories(paths)
            VaultFiles.wipeAllPlaintextTemp()
            // The last lock couldn't write the index: continue from the sealed copy it kept in memory.
            let kept = unsaved?.index(replacing: paths.indexURL, key: indexKey)
            let index = try kept ?? IndexCodec.read(from: paths.indexURL, key: indexKey)
            return (index: index,
                    isUnsaved: kept != nil,
                    blobBytes: VaultFiles.totalSize(of: paths.blobsDirectory),
                    indexBytes: VaultFiles.fileSize(at: paths.indexURL) ?? 0)
        }.value
        guard !isClosing else { throw VaultStoreError.io("Vault locked") }

        let index = loaded.index ?? VaultIndex()
        allItems = index.items.sorted(by: Self.isOrderedBefore)
        albums = index.albums
        storedSettings = index.settings
        indexFileBytes = loaded.indexBytes
        storageBytes = loaded.blobBytes + loaded.indexBytes
        rebuildPositions()
        isLoaded = true
        if let unsaved {
            if loaded.isUnsaved { pendingBlobDeletions.formUnion(unsaved.purgedIDs) }
            VaultSlotRegistry.forgetUnsavedIndex(for: paths)
        }

        let cutoff = Date().addingTimeInterval(-Self.trashRetention)
        let expired = allItems.filter { ($0.deletedAt ?? .distantFuture) < cutoff }.map(\.id)
        let purgedExpired = removeForPurge(expired)
        if purgedExpired || loaded.index == nil || loaded.isUnsaved {
            // Writes the index first; the expired items' blobs are deleted only after it landed.
            await flush()
        }
        // Camera files an earlier session could not seal (a lock, a full iPhone, a crash).
        if !VaultCaptureFiles.heldFiles(in: paths).isEmpty {
            Task { await self.recoverHeldCaptures() }
        }
    }

    /// Debounced atomic save of the index; call after mutations (the mutators below already do). A steady run of
    /// changes can't put the write off: see `saveDelay(unsavedFor:)`.
    func save() {
        guard isLoaded, !isClosed else { return }
        saveTask?.cancel()
        let now = ProcessInfo.processInfo.systemUptime
        let firstChange = unsavedSince ?? now
        unsavedSince = firstChange
        let delay = Self.saveDelay(unsavedFor: now - firstChange)
        // Holds the store strongly until the write is done, so a store released right after a change
        // (camera, Studio, a lock) still persists it.
        saveTask = Task { [self] in
            if delay > 0 { try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000)) }
            guard !Task.isCancelled else { return }
            try? await self.writeIndexNow()
        }
    }

    /// How long a save may still wait for more changes when the oldest unsaved one is `age` seconds old: 0.4 s, and
    /// never beyond 2 s after that first change.
    nonisolated static func saveDelay(unsavedFor age: TimeInterval) -> TimeInterval {
        min(0.4, max(0, 2 - age))
    }

    /// Tries again until the index and every camera capture are on disk, less and less often (2 s up to a minute).
    /// `tearDown()` ends it and makes the last attempts itself.
    func scheduleSaveRetry() {
        guard retryTask == nil, !isClosing else { return }
        retryTask = Task { [weak self] in
            var seconds: UInt64 = 2
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: seconds * 1_000_000_000)
                guard !Task.isCancelled, let store = self, !store.isClosing else { return }
                if store.lastSaveError != nil { try? await store.writeIndexNow() }
                if store.unsavedCaptureCount > 0 { await store.recoverHeldCaptures() }
                if store.lastSaveError == nil, store.unsavedCaptureCount == 0 {
                    store.retryTask = nil
                    return
                }
                seconds = min(seconds * 2, 60)
            }
        }
    }

    /// Writes the index now. Never throws: a failure is recorded in `lastSaveError` (use `flushDurably()` when
    /// the caller must know).
    func flush() async {
        guard isLoaded, !isClosed else { return }
        saveTask?.cancel()
        saveTask = nil
        try? await writeIndexNow()
    }

    /// Cancels the debounce, writes and fsyncs the index, then re-reads `index.snc` and checks that it lists every
    /// item currently in the vault. Throws if the store is closed or not loaded, or if any step fails.
    /// Call before anything irreversible depends on the index (deleting originals from Photos, a backup).
    func flushDurably() async throws {
        try await flushDurably(verifying: allItems.map(\.id))
    }

    /// Like `flushDurably()`, but checks the given IDs (those still in the vault) are in the index on disk.
    func flushDurably(verifying ids: [UUID]) async throws {
        guard isLoaded, !isClosed else { throw VaultStoreError.io("Vault locked") }
        saveTask?.cancel()
        saveTask = nil
        try await writeIndexNow()

        let paths = self.paths
        let indexKey = session.masterKey.indexKey
        let onDisk: Set<UUID> = try await Task.detached(priority: .userInitiated) {
            guard let index = try IndexCodec.read(from: paths.indexURL, key: indexKey) else {
                throw VaultStoreError.io("The vault index is missing.")
            }
            return Set(index.items.map(\.id))
        }.value
        // Items purged since the write are legitimately absent.
        let missing = ids.filter { positions[$0] != nil && !onDisk.contains($0) }
        guard missing.isEmpty else {
            let error = VaultStoreError.io("The saved vault index is missing \(missing.count) item(s).")
            lastSaveError = error
            scheduleSaveRetry()
            throw error
        }
    }

    /// Takes a snapshot and writes it through the slot's shared writer. Deletes the blobs of purged items once
    /// an index without them is on disk. Throws (and records `lastSaveError`) when the write fails.
    private func writeIndexNow() async throws {
        // A closed store never writes again (its final write happened in tearDown); a stray debounced save
        // must not land on top of the index a newer store for this slot owns.
        guard !isClosed else { return }
        let generation = indexWriter.nextGeneration()
        let snapshot = currentIndex
        unsavedSince = nil
        let written: Bool
        do {
            written = try await indexWriter.write(snapshot, generation: generation)
        } catch {
            lastSaveError = error
            Self.logger.error("Index save failed: \(String(describing: error), privacy: .public)")
            scheduleSaveRetry()
            throw error
        }
        // Skipped means a newer snapshot already landed; that write handled everything below.
        guard written else { return }
        lastSaveError = nil
        if let size = VaultFiles.fileSize(at: paths.indexURL) {
            storageBytes = max(0, storageBytes - indexFileBytes + size)
            indexFileBytes = size
        }
        await deletePendingBlobs(notListedIn: snapshot)
    }

    private var currentIndex: VaultIndex {
        VaultIndex(version: 1, items: allItems, albums: albums, settings: storedSettings)
    }

    /// The write a closing store can't put off. If it keeps failing (no space, or the iPhone locked and its files are
    /// out of reach), the sealed index stays in memory for the next unlock instead of being lost.
    private func writeFinalIndex() async {
        for attempt in 0..<3 {
            if attempt > 0 { try? await Task.sleep(nanoseconds: 300_000_000) }
            do {
                try await writeIndexNow()
                return
            } catch {
                continue
            }
        }
        let snapshot = currentIndex
        let indexKey = session.masterKey.indexKey
        let sealed = try? await Task.detached(priority: .userInitiated) {
            try IndexCodec.encode(snapshot, key: indexKey)
        }.value
        guard let sealed else { return }
        VaultSlotRegistry.keepUnsavedIndex(
            UnsavedIndex(sealed: sealed, purgedIDs: pendingBlobDeletions, replaces: IndexFileIdentity(of: paths.indexURL)),
            for: paths)
    }

    /// Deletes the blobs of purged items the written snapshot no longer lists. Deletions run one after another;
    /// every caller (e.g. `flush()`) returns only after earlier deletions have finished too.
    private func deletePendingBlobs(notListedIn snapshot: VaultIndex) async {
        let previous = blobDeletionTask
        let listed = Set(snapshot.items.map(\.id))
        let doomed = pendingBlobDeletions.subtracting(listed)
        guard !doomed.isEmpty else {
            await previous?.value
            return
        }
        pendingBlobDeletions.subtract(doomed)
        let paths = self.paths
        let task = Task { [self] in
            await previous?.value
            let freed = await Task.detached(priority: .utility) { () -> Int64 in
                doomed.reduce(Int64(0)) { total, id in total + VaultFiles.removeBlobs(of: id, paths: paths) }
            }.value
            self.storageBytes = max(0, self.storageBytes - freed)
        }
        blobDeletionTask = task
        await task.value
    }

    // MARK: In-flight work (lock safety)

    /// Counts an add / plaintext request so `tearDown()` can wait for it. Throws once the store is closing.
    func beginOperation() throws {
        guard !isClosing, !isClosed else { throw VaultStoreError.io("Vault locked") }
        inFlightOperations += 1
    }

    func endOperation() {
        inFlightOperations = max(0, inFlightOperations - 1)
        guard inFlightOperations == 0, !drainWaiters.isEmpty else { return }
        let waiters = drainWaiters
        drainWaiters = []
        waiters.forEach { $0.resume() }
    }

    private func waitForInFlightOperations() async {
        guard inFlightOperations > 0 else { return }
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            drainWaiters.append(continuation)
        }
    }

    // MARK: Adding

    /// Seals a file (copied from `fileURL`; the plaintext source is deleted afterwards if it lives in tmp),
    /// generates thumbnail + preview off the main actor, reads pixel size/duration/EXIF date/GPS if not given.
    /// When it throws, the source is left alone: it may be the only copy, so the caller decides.
    /// Throws `VaultStoreError.io("Vault locked")` once `tearDown()` has started.
    @discardableResult
    func add(fileAt fileURL: URL, metadata: ImportMetadata) async throws -> MediaItem {
        try beginOperation()
        defer { endOperation() }
        let item = try await sealAndInsert(fileAt: fileURL, metadata: metadata)
        VaultFiles.removeIfTemporary(fileURL)
        VaultFiles.removeIfTemporary(metadata.pairedVideoURL)
        return item
    }

    @discardableResult
    func add(data: Data, metadata: ImportMetadata) async throws -> MediaItem {
        try beginOperation()
        defer { endOperation() }
        let folder = VaultPaths.plaintextRoot.appendingPathComponent("incoming", isDirectory: true)
        let ext = UTType(metadata.uti)?.preferredFilenameExtension ?? "bin"
        let url = folder.appendingPathComponent("\(UUID().uuidString).\(ext)", isDirectory: false)
        defer { VaultFiles.removeIfTemporary(url) }
        do {
            try VaultFiles.createProtectedDirectory(at: folder)
            try data.write(to: url, options: [.completeFileProtection])
        } catch {
            try? FileManager.default.removeItem(at: url)
            throw VaultStoreError.io("Could not stage the file for sealing.")
        }
        return try await sealAndInsert(fileAt: url, metadata: metadata)
    }

    /// The body of both `add` variants and of camera captures; the caller has counted the operation.
    /// `captureID` is set for a camera file: the item takes that ID, a recording that can't be opened (cut short by a
    /// crash) is sealed as it is instead of refused, and the sealed original is read back before it counts.
    func sealAndInsert(fileAt fileURL: URL, metadata: ImportMetadata, captureID: UUID? = nil) async throws -> MediaItem {
        guard let plainSize = VaultFiles.fileSize(at: fileURL) else { throw VaultStoreError.notFound }

        let analysis: MediaAnalysis
        do {
            analysis = try await Task.detached(priority: .userInitiated) {
                try await MediaProcessor.analyze(fileAt: fileURL, metadata: metadata)
            }.value
        } catch {
            guard captureID != nil, plainSize >= VaultCaptureFiles.smallestCapture else { throw error }
            analysis = MediaAnalysis()
        }

        let createdAt = Self.wholeSeconds(Self.captureDate(metadata: metadata, analysis: analysis))
        if let existing = await existingCopy(of: fileURL, byteSize: plainSize, createdAt: createdAt, metadata: metadata) {
            // Importing something that sits in Recently Deleted brings it back.
            if existing.isTrashed { restore([existing.id]) }
            return item(id: existing.id) ?? existing
        }

        let id = captureID ?? UUID()
        let readsBack = captureID != nil
        let paths = self.paths
        let masterKey = session.masterKey
        let pairedVideo = metadata.kind == .livePhoto ? metadata.pairedVideoURL : nil
        let sealed = try await Task.detached(priority: .userInitiated) { () -> VaultSealResult in
            let result = try MediaProcessor.seal(id: id, original: fileURL, pairedVideo: pairedVideo,
                                                 analysis: analysis, paths: paths, masterKey: masterKey)
            if readsBack {
                do {
                    let length = try VaultFiles.authenticateBlob(at: paths.blobURL(for: id, variant: .original),
                                                                 key: masterKey.blobKey(for: id, variant: .original))
                    guard length == plainSize else { throw VaultStoreError.io("The sealed copy is incomplete.") }
                } catch {
                    VaultFiles.removeBlobs(of: id, paths: paths)
                    throw error
                }
            }
            return result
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

    /// Dedupe applies to imports only (Photos library, Files): camera, Studio, editor and break-in captures are
    /// always new items. A candidate must match plaintext size, capture second and filename, still have its
    /// blobs on disk (an entry whose blobs are gone is dropped), and have byte-identical content (SHA-256).
    /// A Live Photo only matches a Live Photo whose motion is identical too: matching the still alone would leave
    /// the motion out of the vault while the import reports it as secured.
    private func existingCopy(of fileURL: URL, byteSize: Int64, createdAt: Date,
                              metadata: ImportMetadata) async -> MediaItem? {
        guard metadata.source == .photosLibrary || metadata.source == .files else { return nil }
        let candidates = allItems.filter {
            $0.byteSize == byteSize
                && $0.originalFilename == metadata.originalFilename
                && abs($0.createdAt.timeIntervalSince(createdAt)) < 1
        }
        guard !candidates.isEmpty else { return nil }

        let paths = self.paths
        let masterKey = session.masterKey
        let incomingMotion = metadata.kind == .livePhoto ? metadata.pairedVideoURL : nil
        for candidate in candidates {
            if incomingMotion != nil, candidate.kind != .livePhoto { continue }
            guard Self.hasCompleteBlobs(candidate, paths: paths) else {
                dropStaleEntry(candidate.id)
                continue
            }
            let candidateID = candidate.id
            let identical = await Task.detached(priority: .userInitiated) { () -> Bool in
                guard let incoming = try? Self.sha256(ofFileAt: fileURL),
                      let stored = try? Self.sha256(
                        ofBlobAt: paths.blobURL(for: candidateID, variant: .original),
                        key: masterKey.blobKey(for: candidateID, variant: .original)),
                      incoming == stored else { return false }
                guard let incomingMotion else { return true }
                guard let motion = try? Self.sha256(ofFileAt: incomingMotion),
                      let storedMotion = try? Self.sha256(
                        ofBlobAt: paths.blobURL(for: candidateID, variant: .livePhotoVideo),
                        key: masterKey.blobKey(for: candidateID, variant: .livePhotoVideo)) else { return false }
                return motion == storedMotion
            }.value
            if identical, let current = item(id: candidateID) { return current }
        }
        return nil
    }

    /// An index entry whose sealed original is gone (e.g. a purge whose index write was lost) is removed.
    private func dropStaleEntry(_ id: UUID) {
        guard positions[id] != nil else { return }
        Self.logger.error("Dropping a vault entry whose blobs are missing")
        _ = removeForPurge([id])
        save()
    }

    /// True when the item's sealed original (and, for a Live Photo, its motion) are on disk.
    func hasCompleteBlobs(for id: UUID) -> Bool {
        guard let item = item(id: id) else { return false }
        return Self.hasCompleteBlobs(item, paths: paths)
    }

    private nonisolated static func hasCompleteBlobs(_ item: MediaItem, paths: VaultPaths) -> Bool {
        var required: [BlobVariant] = [.original]
        if item.kind == .livePhoto { required.append(.livePhotoVideo) }
        return required.allSatisfy { (VaultFiles.fileSize(at: paths.blobURL(for: item.id, variant: $0)) ?? 0) > 0 }
    }

    private nonisolated static func sha256(ofFileAt url: URL) throws -> SHA256Digest {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        var hasher = SHA256()
        while let chunk = try handle.read(upToCount: 1 << 20), !chunk.isEmpty {
            hasher.update(data: chunk)
        }
        return hasher.finalize()
    }

    private nonisolated static func sha256(ofBlobAt url: URL, key: SymmetricKey) throws -> SHA256Digest {
        let reader = try SNC1Reader(source: url, key: key)
        var hasher = SHA256()
        try reader.forEachChunk { hasher.update(data: $0) }
        return hasher.finalize()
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

    /// Permanently deletes items and their blobs. The index without them is written straight away (no debounce);
    /// their blobs are deleted only once that write has landed, so a crash or a failed write never leaves the
    /// index pointing at deleted blobs. Await `flush()` to wait for both.
    func purge(_ ids: [UUID]) {
        guard !isClosed, removeForPurge(ids) else { return }
        discardCaptureFiles(for: ids)
        saveTask?.cancel()
        saveTask = Task { [self] in
            try? await self.writeIndexNow()
        }
    }

    /// Removes the items from memory and queues their blobs for deletion after the next successful index write.
    /// Returns whether anything was removed.
    private func removeForPurge(_ ids: [UUID]) -> Bool {
        let doomed = Set(ids).filter { positions[$0] != nil }
        guard !doomed.isEmpty else { return false }
        for id in doomed {
            try? FileManager.default.removeItem(at: VaultPaths.plaintextDirectory(for: id))
            forgetCachedImages(for: id)
        }
        pendingBlobDeletions.formUnion(doomed)
        allItems.removeAll { doomed.contains($0.id) }
        for index in albums.indices where albums[index].coverItemID.map({ doomed.contains($0) }) == true {
            albums[index].coverItemID = nil
        }
        rebuildPositions()
        return true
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

    /// Decrypted images, memory-cached (NSCache), decoded off the main actor. One that is missing or damaged is
    /// made again from the original, once per item while the vault is open.
    func thumbnail(for id: UUID) async -> UIImage? {
        if let image = await cachedImage(for: id, variant: .thumbnail) { return image }
        guard await rebuildRenditions(for: id) else { return nil }
        return await cachedImage(for: id, variant: .thumbnail)
    }

    func preview(for id: UUID) async -> UIImage? {
        if let image = await cachedImage(for: id, variant: .preview) { return image }
        if await rebuildRenditions(for: id), let image = await cachedImage(for: id, variant: .preview) { return image }
        return await cachedImage(for: id, variant: .thumbnail)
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

    /// Plaintext copy in the temp area for sharing / exporting / editing: a fresh copy in its own request folder
    /// (`tmp/sanctum-plain/<item>/<request>/<name>`), created with `.complete` protection from the start.
    /// Callers delete it with `discardTemporaryPlaintext(_:)` as soon as the share / export finished; anything
    /// left is wiped on lock and at launch.
    func temporaryPlaintextURL(for id: UUID, variant: BlobVariant = .original) async throws -> URL {
        guard let item = self.item(id: id) else { throw VaultStoreError.notFound }
        let source = paths.blobURL(for: id, variant: variant)
        guard FileManager.default.fileExists(atPath: source.path) else { throw VaultStoreError.notFound }
        try beginOperation()
        defer { endOperation() }
        let folder = VaultPaths.plaintextDirectory(for: id)
            .appendingPathComponent(UUID().uuidString.lowercased(), isDirectory: true)
        let destination = folder.appendingPathComponent(Self.plaintextFilename(for: item, variant: variant), isDirectory: false)
        let masterKey = session.masterKey
        try await Task.detached(priority: .userInitiated) {
            try VaultFiles.createProtectedDirectory(at: folder)
            do {
                try SNC1.decryptFile(at: source, to: destination, key: masterKey.blobKey(for: id, variant: variant))
                try FileManager.default.setAttributes([.protectionKey: FileProtectionType.complete],
                                                      ofItemAtPath: destination.path)
            } catch {
                try? FileManager.default.removeItem(at: folder)
                if error is VaultStoreError { throw error }
                throw VaultStoreError.io("Could not prepare a temporary copy.")
            }
        }.value
        return destination
    }

    /// Deletes plaintext copies from `temporaryPlaintextURL` once a share sheet / Photos export is done with them.
    func discardTemporaryPlaintext(_ urls: [URL]) {
        VaultFiles.discardTemporaryPlaintext(urls)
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

    /// Called by the app on lock. Closes the store: new adds and plaintext requests throw "Vault locked" at once;
    /// adds already in flight (a sealing video) finish and are included in the final index write, a running camera
    /// recording is stopped and sealed; then caches are dropped and every plaintext temp area is wiped. Afterwards
    /// the store writes nothing. Safe to call more than once; every caller returns when the teardown is complete.
    /// Stores loading meanwhile (a quick re-unlock) wait for it.
    func tearDown() async {
        beginTearDown()
        await teardownTask?.value
    }

    /// The part of `tearDown()` that must not wait for a later turn of the main actor: from the moment this returns,
    /// new work is refused and any store that loads (another vault, a quick re-unlock) waits for this one. A caller
    /// that can't await calls this directly, then `tearDown()` from a task.
    func beginTearDown() {
        guard teardownTask == nil else { return }
        isClosing = true
        retryTask?.cancel()
        retryTask = nil
        let task = Task { [self] in
            await self.performTearDown()
        }
        teardownTask = task
        let token = VaultSlotRegistry.registerClosing(task)
        Task {
            await task.value
            VaultSlotRegistry.finishClosing(token)
        }
        stopOpenCaptures()
    }

    private func performTearDown() async {
        await waitForInFlightOperations()
        await writeOutUnwrittenCaptures()
        if isLoaded {
            saveTask?.cancel()
            saveTask = nil
            await writeFinalIndex()
        }
        isClosed = true
        thumbnailTasks.values.forEach { $0.cancel() }
        previewTasks.values.forEach { $0.cancel() }
        thumbnailTasks.removeAll()
        previewTasks.removeAll()
        thumbnailCache.removeAllObjects()
        previewCache.removeAllObjects()
        await Task.detached(priority: .userInitiated) {
            VaultFiles.wipeAllPlaintextTemp()
        }.value
    }

    // MARK: Private helpers

    private func cachedImage(for id: UUID, variant: BlobVariant) async -> UIImage? {
        let cache = variant == .thumbnail ? thumbnailCache : previewCache
        if let image = cache.object(forKey: id as NSUUID) { return image }
        // Purged, blobs about to be deleted.
        guard !pendingBlobDeletions.contains(id), !isClosed else { return nil }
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

    /// Makes an item's thumbnail and preview again from its original. Returns whether new ones were sealed.
    private func rebuildRenditions(for id: UUID) async -> Bool {
        if let running = renditionRebuilds[id] { return await running.value }
        guard let item = item(id: id), item.kind != .audio, !isClosing else { return false }
        // One at a time: a video is decrypted to the plaintext area for it.
        let previous = lastRenditionRebuild
        let task = Task { [self] () -> Bool in
            _ = await previous?.value
            return await self.sealNewRenditions(for: item)
        }
        renditionRebuilds[id] = task
        lastRenditionRebuild = task
        return await task.value
    }

    private func sealNewRenditions(for item: MediaItem) async -> Bool {
        let id = item.id
        guard (try? beginOperation()) != nil else { return false }
        defer { endOperation() }
        guard let plain = try? await temporaryPlaintextURL(for: id) else { return false }
        defer { discardTemporaryPlaintext([plain]) }
        let metadata = ImportMetadata(kind: item.kind, uti: item.uti, source: item.source)
        let paths = self.paths
        let masterKey = session.masterKey
        let added = try? await Task.detached(priority: .utility) { () -> Int64 in
            let analysis = try await MediaProcessor.analyze(fileAt: plain, metadata: metadata)
            guard analysis.thumbnailJPEG != nil else { throw VaultStoreError.notFound }
            let before = MediaProcessor.renditionBytes(of: id, paths: paths)
            try MediaProcessor.sealRenditions(id: id, analysis: analysis, paths: paths, masterKey: masterKey)
            return MediaProcessor.renditionBytes(of: id, paths: paths) - before
        }.value
        guard positions[id] != nil else {
            // Deleted for good meanwhile: nothing of it may come back.
            VaultFiles.removeBlobs(of: id, paths: paths)
            return false
        }
        guard let added else { return false }
        storageBytes = max(0, storageBytes + added)
        return true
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
