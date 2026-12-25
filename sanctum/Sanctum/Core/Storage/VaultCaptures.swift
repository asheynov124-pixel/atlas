import Foundation
import UniformTypeIdentifiers
import os

// The private camera's way into the vault. A shot exists nowhere else, so its file lives in the vault's own folder
// (`<slot>/captures/`, outside the plaintext temp areas that every lock and launch wipes) and is deleted only once a
// sealed copy has been read back and is in the saved index. Whatever interrupts that (a lock, a full iPhone, a
// crash), the file is still there at the next unlock of the same vault and is sealed then. It is never readable
// while the iPhone is locked, no other vault looks for it, and the mirror and backups only take `blobs/`.

/// One shot or recording between the shutter and the saved index. While it is open, `VaultStore.tearDown()` waits for
/// it. Always hand it back: `finishCapture` with what the camera made, or `abandonCapture` when it made nothing.
@MainActor
final class VaultCapture {
    let id: UUID
    /// Where the camera writes a movie, or the store a photo.
    let fileURL: URL
    let store: VaultStore
    /// Called once when the vault starts to close: end the recording now.
    fileprivate let onStoreClosing: (@MainActor () -> Void)?
    /// The camera has handed over its result; from here on the store is working on it.
    fileprivate var hasArrived = false
    /// Still counted as in-flight work of the store.
    fileprivate var isCounted = true

    fileprivate init(id: UUID, fileURL: URL, store: VaultStore, onStoreClosing: (@MainActor () -> Void)?) {
        self.id = id
        self.fileURL = fileURL
        self.store = store
        self.onStoreClosing = onStoreClosing
    }
}

/// A photo that could not even be written to `captures/`. Kept in memory while the vault is open and tried again.
struct UnwrittenCapture {
    let data: Data
    let fileURL: URL
    let takenAt: Date
}

/// The files below `<slot>/captures/`.
@MainActor
enum VaultCaptureFiles {
    /// A file smaller than this that can't be opened holds headers only, no picture.
    nonisolated static let smallestCapture: Int64 = 4096

    /// Captures a camera may still be writing, in any store of this process: never picked up from the folder.
    fileprivate static var busyIDs: Set<UUID> = []

    /// Every finished capture that is still waiting, with the item ID in its name.
    static func heldFiles(in paths: VaultPaths) -> [(id: UUID, url: URL)] {
        guard let urls = try? FileManager.default.contentsOfDirectory(at: paths.capturesDirectory,
                                                                      includingPropertiesForKeys: nil) else { return [] }
        return urls.compactMap { url -> (id: UUID, url: URL)? in
            guard let id = UUID(uuidString: url.deletingPathExtension().lastPathComponent),
                  !busyIDs.contains(id) else { return nil }
            return (id: id, url: url)
        }
    }

    /// `.completeUnlessOpen` lets a recording that is already running go on when the iPhone locks; the file can't be
    /// opened again until it is unlocked.
    fileprivate static func prepareDirectory(_ paths: VaultPaths) {
        try? FileManager.default.createDirectory(at: paths.capturesDirectory, withIntermediateDirectories: true,
                                                 attributes: [.protectionKey: FileProtectionType.completeUnlessOpen])
    }

    nonisolated fileprivate static func write(_ data: Data, to url: URL, takenAt: Date) throws {
        do {
            try data.write(to: url, options: [.completeFileProtectionUnlessOpen])
        } catch {
            try? FileManager.default.removeItem(at: url)
            throw VaultStoreError.io("Could not write the photo.")
        }
        try? FileManager.default.setAttributes([.modificationDate: takenAt], ofItemAtPath: url.path)
    }

    /// What a file found in the folder is; the camera's own metadata went with the session that took it.
    fileprivate static func metadata(for url: URL) -> ImportMetadata {
        let type = UTType(filenameExtension: url.pathExtension)
        let isMovie = type?.conforms(to: .movie) ?? false
        let attributes = try? FileManager.default.attributesOfItem(atPath: url.path)
        return ImportMetadata(kind: isMovie ? .video : .photo,
                              uti: type?.identifier ?? UTType.data.identifier,
                              source: .camera,
                              createdAt: (attributes?[.modificationDate] as? Date) ?? Date())
    }
}

extension VaultStore {
    private static let captureLogger = Logger(subsystem: "app.sanctum", category: "captures")
    /// How long a lock waits for the camera to hand over a shot it has started. A late one is sealed at the next unlock.
    private static let handOverTenths = 50

    /// Call when the shutter is pressed, before the camera starts. Throws "Vault locked" once the store is closing.
    func beginCapture(pathExtension: String, onStoreClosing: (@MainActor () -> Void)? = nil) throws -> VaultCapture {
        try beginOperation()
        // A failure here shows up when the file is written.
        VaultCaptureFiles.prepareDirectory(paths)
        let id = UUID()
        let url = paths.capturesDirectory
            .appendingPathComponent(id.uuidString.lowercased(), isDirectory: false)
            .appendingPathExtension(pathExtension)
        let capture = VaultCapture(id: id, fileURL: url, store: self, onStoreClosing: onStoreClosing)
        openCaptures[id] = capture
        VaultCaptureFiles.busyIDs.insert(id)
        return capture
    }

    /// The camera made nothing.
    func abandonCapture(_ capture: VaultCapture) {
        capture.hasArrived = true
        try? FileManager.default.removeItem(at: capture.fileURL)
        settle(capture)
    }

    /// Seals the shot, saves the index with it, then deletes the plaintext file. `photo` is written to
    /// `capture.fileURL` first; without it the camera has already written a movie there. Works while the store is
    /// closing. When it throws, the shot is not lost: it stays in `captures/` (or in memory, if there was no room to
    /// write it) and is tried again while the vault is open and at the next unlock.
    @discardableResult
    func finishCapture(_ capture: VaultCapture, photo: Data? = nil, metadata: ImportMetadata) async throws -> MediaItem {
        capture.hasArrived = true
        defer { settle(capture) }
        let url = capture.fileURL
        if let photo {
            let takenAt = metadata.createdAt
            do {
                try await Task.detached(priority: .userInitiated) {
                    try VaultCaptureFiles.write(photo, to: url, takenAt: takenAt)
                }.value
            } catch {
                if !isClosed {
                    unwrittenCaptures[capture.id] = UnwrittenCapture(data: photo, fileURL: url, takenAt: takenAt)
                }
                throw error
            }
        }
        VaultFiles.protectFile(at: url)
        // The lock stopped waiting for this one before it arrived.
        guard capture.isCounted else { throw VaultStoreError.io("Vault locked") }
        return try await sealHeldFile(at: url, id: capture.id, metadata: metadata)
    }

    /// Seals everything in `captures/` that no camera is still writing. Runs after every unlock and whenever an
    /// earlier attempt failed. Returns how many shots reached the saved index.
    @discardableResult
    func recoverHeldCaptures() async -> Int {
        if let running = heldCaptureTask { return await running.value }
        let task = Task { [self] () -> Int in
            let saved = await self.sealHeldFiles()
            self.heldCaptureTask = nil
            return saved
        }
        heldCaptureTask = task
        return await task.value
    }

    // MARK: Called by VaultStore

    /// The store is closing: recordings end now, and the lock waits a few seconds at most for shots under way.
    func stopOpenCaptures() {
        let waiting = Array(openCaptures.values)
        guard !waiting.isEmpty else { return }
        waiting.forEach { $0.onStoreClosing?() }
        Task {
            for _ in 0..<Self.handOverTenths {
                if waiting.allSatisfy({ $0.hasArrived }) { return }
                try? await Task.sleep(nanoseconds: 100_000_000)
            }
            for capture in waiting where !capture.hasArrived {
                Self.captureLogger.error("The camera did not hand over a capture before the lock")
                self.release(capture)
            }
        }
    }

    /// The last chance for photos that only exist in memory.
    func writeOutUnwrittenCaptures() async {
        for (id, capture) in unwrittenCaptures {
            let written = try? await Task.detached(priority: .userInitiated) {
                try VaultCaptureFiles.write(capture.data, to: capture.fileURL, takenAt: capture.takenAt)
            }.value
            if written != nil { unwrittenCaptures[id] = nil }
        }
        if isClosing { unwrittenCaptures.removeAll() }
    }

    /// The user deleted these for good: a file still waiting for one of them goes too.
    func discardCaptureFiles(for ids: [UUID]) {
        guard unsavedCaptureCount > 0 else { return }
        let doomed = Set(ids)
        for held in VaultCaptureFiles.heldFiles(in: paths) where doomed.contains(held.id) {
            try? FileManager.default.removeItem(at: held.url)
        }
        countUnsavedCaptures()
    }

    // MARK: Private

    private func sealHeldFiles() async -> Int {
        guard (try? beginOperation()) != nil else { return 0 }
        defer { endOperation() }
        if !unwrittenCaptures.isEmpty {
            VaultCaptureFiles.prepareDirectory(paths)
            await writeOutUnwrittenCaptures()
        }
        var saved = 0
        for held in VaultCaptureFiles.heldFiles(in: paths) {
            // A lock isn't held up by a long list; the rest is still here at the next unlock.
            if isClosing { break }
            // Sealing a large recording only to run out of space again helps nobody.
            if let free = VaultFiles.availableBytes(near: paths.root), let size = VaultFiles.fileSize(at: held.url),
               item(id: held.id) == nil, free < size + CaptureSpace.reserve / 4 { continue }
            VaultFiles.protectFile(at: held.url)
            do {
                try await sealHeldFile(at: held.url, id: held.id, metadata: VaultCaptureFiles.metadata(for: held.url))
                saved += 1
            } catch {
                Self.captureLogger.error("A held capture could not be sealed: \(String(describing: error), privacy: .private)")
            }
        }
        countUnsavedCaptures()
        return saved
    }

    /// Seal, save the index, then delete the file, in that order. The item takes the ID in the file's name, so a file
    /// that outlived its own import (a crash before the delete) is recognised instead of imported twice.
    @discardableResult
    private func sealHeldFile(at url: URL, id: UUID, metadata: ImportMetadata) async throws -> MediaItem {
        let stored: MediaItem
        if let existing = item(id: id), hasCompleteBlobs(for: id) {
            stored = existing
        } else {
            do {
                stored = try await sealAndInsert(fileAt: url, metadata: metadata, captureID: id)
            } catch VaultStoreError.unsupportedMedia(let reason) {
                // Only headers were ever written (see `smallestCapture`): there is no picture to keep.
                try? FileManager.default.removeItem(at: url)
                throw VaultStoreError.unsupportedMedia(reason)
            }
        }
        try await flushDurably(verifying: [id])
        try? FileManager.default.removeItem(at: url)
        return item(id: id) ?? stored
    }

    private func settle(_ capture: VaultCapture) {
        openCaptures[capture.id] = nil
        VaultCaptureFiles.busyIDs.remove(capture.id)
        countUnsavedCaptures()
        release(capture)
    }

    private func release(_ capture: VaultCapture) {
        guard capture.isCounted else { return }
        capture.isCounted = false
        endOperation()
    }

    private func countUnsavedCaptures() {
        let count = unwrittenCaptures.count + VaultCaptureFiles.heldFiles(in: paths).count
        if unsavedCaptureCount != count { unsavedCaptureCount = count }
        if count > 0 { scheduleSaveRetry() }
    }
}

/// Room for a recording. The sealed copy is made while the plaintext one is still there, so a recording may take at
/// most half of the free space, less a reserve for the index and everything else.
enum CaptureSpace {
    static let reserve: Int64 = 200 * 1024 * 1024
    /// Under this there is no point in starting.
    static let smallestRecording: Int64 = 50 * 1024 * 1024

    /// The largest file a recording may grow to, or nil when there is too little room to start one.
    static func recordingLimit(freeBytes: Int64) -> Int64? {
        let limit = (freeBytes - reserve) / 2
        return limit >= smallestRecording ? limit : nil
    }
}
