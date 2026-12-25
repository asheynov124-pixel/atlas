import Foundation
import CryptoKit

public struct ManifestEntry: Codable, Equatable, Sendable {
    public var path: String
    public var size: Int64
    public var sha256: String
}

public struct ManifestResponse: Codable, Equatable, Sendable {
    public var files: [ManifestEntry]
}

/// One mirrored vault in `GET /v1/vaults` (used by the phone's "Restore from Mac").
public struct VaultSummary: Codable, Equatable, Sendable {
    public var id: String
    public var files: Int
    public var bytes: Int64
    public var updatedAt: Date?
}

public struct VaultListResponse: Codable, Equatable, Sendable {
    public var vaults: [VaultSummary]
}

public enum MirrorError: Error, Equatable {
    case hashMismatch
    case lengthMismatch
    case storageFailed
}

/// Receives one PUT body: streams it into a temp file while hashing it.
/// Used from a single connection queue, then handed to `MirrorStore.commit`.
public final class UploadSink: @unchecked Sendable {
    public let tempURL: URL
    public let expectedSHA256: String
    public let expectedLength: Int64
    public private(set) var received: Int64 = 0
    private var handle: FileHandle?
    private var hasher = SHA256()

    init(tempURL: URL, expectedSHA256: String, expectedLength: Int64) throws {
        self.tempURL = tempURL
        self.expectedSHA256 = expectedSHA256.lowercased()
        self.expectedLength = expectedLength
        guard FileManager.default.createFile(atPath: tempURL.path, contents: nil,
                                             attributes: [.posixPermissions: 0o600]) else {
            throw MirrorError.storageFailed
        }
        handle = try FileHandle(forWritingTo: tempURL)
    }

    public func write(_ chunk: Data) throws {
        guard let handle else { throw MirrorError.storageFailed }
        try handle.write(contentsOf: chunk)
        hasher.update(data: chunk)
        received += Int64(chunk.count)
    }

    /// Flushes to disk and returns the lowercase hex SHA-256 of everything written.
    func finish() throws -> String {
        guard let handle else { throw MirrorError.storageFailed }
        FileOps.fullSync(handle.fileDescriptor)
        try handle.close()
        self.handle = nil
        return Hex.encode(hasher.finalize())
    }

    /// Drops the temp file (on error or a dropped connection). Safe to call more than once.
    public func discard() {
        if let handle { try? handle.close() }
        handle = nil
        try? FileManager.default.removeItem(at: tempURL)
    }
}

/// The mirror: exact copies of each vault's ciphertext plus a SHA-256 cache per vault
/// (`state/<vault>/manifest.json`, keyed on size + mtime). What it replaces or deletes goes to `MirrorHistory`.
public actor MirrorStore {
    public let paths: HarborPaths
    private let history: MirrorHistory

    struct CacheEntry: Codable, Equatable {
        var size: Int64
        var mtime: Double
        var sha256: String
    }

    struct CacheFile: Codable {
        var version: Int = 1
        var files: [String: CacheEntry] = [:]
    }

    private var caches: [VaultID: CacheFile] = [:]
    private var dirty: Set<VaultID> = []
    private var flushScheduled = false

    public init(paths: HarborPaths, now: @escaping @Sendable () -> Date = { Date() }) {
        self.paths = paths
        self.history = MirrorHistory(paths: paths, now: now)
    }

    // MARK: Manifest

    /// Every mirrored file of `vault`, sorted by path. Unknown vault → empty list.
    public func manifest(_ vault: VaultID) throws -> [ManifestEntry] {
        let directory = paths.vaultDirectory(vault)
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: directory.path, isDirectory: &isDirectory),
              isDirectory.boolValue else { return [] }

        var cache = loadCache(vault)
        var seen = Set<String>()
        var entries: [ManifestEntry] = []
        var changed = false

        guard let enumerator = FileManager.default.enumerator(atPath: directory.path) else { return [] }
        while let relative = enumerator.nextObject() as? String {
            if isHistoryFolder(relative) {
                enumerator.skipDescendants()
                continue
            }
            let name = (relative as NSString).lastPathComponent
            if name == ".DS_Store" { continue }
            guard let path = MirrorPath(relative) else { continue }
            let url = paths.fileURL(vault, path)
            guard let stat = FileOps.stat(url), stat.isRegularFile else { continue }
            let sha: String
            if let cached = cache.files[path.rawValue], cached.size == stat.size, cached.mtime == stat.modified {
                sha = cached.sha256
            } else {
                sha = try FileOps.sha256(ofFileAt: url)
                cache.files[path.rawValue] = CacheEntry(size: stat.size, mtime: stat.modified, sha256: sha)
                changed = true
            }
            seen.insert(path.rawValue)
            entries.append(ManifestEntry(path: path.rawValue, size: stat.size, sha256: sha))
        }

        let stale = cache.files.keys.filter { !seen.contains($0) }
        if !stale.isEmpty {
            for key in stale { cache.files[key] = nil }
            changed = true
        }
        caches[vault] = cache
        if changed {
            dirty.insert(vault)
            flush(vault)
        }
        return entries.sorted { $0.path < $1.path }
    }

    /// Every vault folder with its file count, total size and newest modification. No hashing.
    public func summaries() -> [VaultSummary] {
        let fm = FileManager.default
        guard let names = try? fm.contentsOfDirectory(atPath: paths.vaultsDirectory.path) else { return [] }
        var result: [VaultSummary] = []
        for name in names {
            guard let vault = VaultID(name), vault.rawValue == name else { continue }
            let directory = paths.vaultDirectory(vault)
            guard let enumerator = fm.enumerator(atPath: directory.path) else { continue }
            var files = 0
            var bytes: Int64 = 0
            var newest: Double?
            while let relative = enumerator.nextObject() as? String {
                if isHistoryFolder(relative) {
                    enumerator.skipDescendants()
                    continue
                }
                guard let path = MirrorPath(relative),
                      let stat = FileOps.stat(paths.fileURL(vault, path)), stat.isRegularFile else { continue }
                files += 1
                bytes += stat.size
                newest = max(newest ?? stat.modified, stat.modified)
            }
            result.append(VaultSummary(id: vault.rawValue, files: files, bytes: bytes,
                                       updatedAt: newest.map { Date(timeIntervalSince1970: $0.rounded(.down)) }))
        }
        return result.sorted { ($0.updatedAt ?? .distantPast) > ($1.updatedAt ?? .distantPast) }
    }

    /// Whether a path inside a vault folder is one of `MirrorHistory`'s own folders, which are never listed.
    private func isHistoryFolder(_ relative: String) -> Bool {
        relative == MirrorHistory.trashFolder || relative == MirrorHistory.versionsFolder
    }

    public struct FileInfo: Sendable, Equatable {
        public var url: URL
        public var size: Int64
        public var sha256: String
    }

    /// Location, size and hash of one mirrored file, or nil if it isn't there.
    public func fileInfo(_ vault: VaultID, _ path: MirrorPath) throws -> FileInfo? {
        let url = paths.fileURL(vault, path)
        guard let stat = FileOps.stat(url), stat.isRegularFile else { return nil }
        var cache = loadCache(vault)
        if let cached = cache.files[path.rawValue], cached.size == stat.size, cached.mtime == stat.modified {
            return FileInfo(url: url, size: stat.size, sha256: cached.sha256)
        }
        let sha = try FileOps.sha256(ofFileAt: url)
        cache.files[path.rawValue] = CacheEntry(size: stat.size, mtime: stat.modified, sha256: sha)
        caches[vault] = cache
        markDirty(vault)
        return FileInfo(url: url, size: stat.size, sha256: sha)
    }

    // MARK: Upload

    /// A new temp file in `tmp/` to stream a PUT body into.
    public nonisolated func makeUploadSink(expectedSHA256: String, expectedLength: Int64) throws -> UploadSink {
        try FileOps.ensureDirectory(paths.tmpDirectory)
        let temp = paths.tmpDirectory.appendingPathComponent("u-" + UUID().lowercasedString + ".part")
        return try UploadSink(tempURL: temp, expectedSHA256: expectedSHA256, expectedLength: expectedLength)
    }

    /// Verifies the hash, fsyncs and atomically renames the upload into place. A different file already there
    /// is kept in `MirrorHistory` first; if that fails, the upload is refused and the old file stays.
    public func commit(_ sink: UploadSink, vault: VaultID, path: MirrorPath) throws {
        let digest: String
        do {
            digest = try sink.finish()
        } catch {
            sink.discard()
            throw MirrorError.storageFailed
        }
        guard sink.received == sink.expectedLength else {
            sink.discard()
            throw MirrorError.lengthMismatch
        }
        guard digest == sink.expectedSHA256 else {
            sink.discard()
            throw MirrorError.hashMismatch
        }
        let destination = paths.fileURL(vault, path)
        do {
            try FileOps.ensureDirectory(destination.deletingLastPathComponent())
            try setAside(vault, path, replacedBy: digest)
            try FileOps.atomicRename(sink.tempURL, to: destination)
            FileOps.syncDirectory(destination.deletingLastPathComponent())
        } catch {
            sink.discard()
            throw MirrorError.storageFailed
        }
        var cache = loadCache(vault)
        if let stat = FileOps.stat(destination) {
            cache.files[path.rawValue] = CacheEntry(size: stat.size, mtime: stat.modified, sha256: digest)
        } else {
            cache.files[path.rawValue] = nil
        }
        caches[vault] = cache
        markDirty(vault)
    }

    private func setAside(_ vault: VaultID, _ path: MirrorPath, replacedBy digest: String) throws {
        guard let stat = FileOps.stat(paths.fileURL(vault, path)) else { return }
        if stat.isRegularFile {
            if let current = try? fileInfo(vault, path), current.sha256 == digest { return }
            try history.keepBeforeReplacing(vault, path)
        } else {
            // A directory where the file should go (an old layout) would make rename fail; move it out of the way.
            try history.moveAway(vault, path)
        }
    }

    // MARK: Delete

    /// Takes the file out of the mirror. It moves to `MirrorHistory`, and leaves the disk 30 days later.
    public func delete(_ vault: VaultID, _ path: MirrorPath) throws {
        let url = paths.fileURL(vault, path)
        if let stat = FileOps.stat(url) {
            guard stat.isRegularFile else { throw MirrorError.storageFailed }
            try history.moveAway(vault, path)
            FileOps.pruneEmptyDirectories(from: url.deletingLastPathComponent(), stopAt: paths.vaultDirectory(vault))
        }
        var cache = loadCache(vault)
        if cache.files.removeValue(forKey: path.rawValue) != nil {
            caches[vault] = cache
            markDirty(vault)
        }
    }

    /// Deletes for good what has been in the trash for more than 30 days. `harbor serve` runs it regularly.
    public func removeExpiredTrash() {
        history.removeExpiredTrash()
    }

    // MARK: Cache persistence

    private func loadCache(_ vault: VaultID) -> CacheFile {
        if let cache = caches[vault] { return cache }
        let url = paths.manifestCacheURL(vault)
        let cache = (try? Data(contentsOf: url)).flatMap { try? JSONDecoder().decode(CacheFile.self, from: $0) } ?? CacheFile()
        caches[vault] = cache
        return cache
    }

    /// Batches cache writes: many small PUTs in a row write the cache once, a few seconds later.
    private func markDirty(_ vault: VaultID) {
        dirty.insert(vault)
        guard !flushScheduled else { return }
        flushScheduled = true
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: 3_000_000_000)
            await self?.flushAll()
        }
    }

    private func flush(_ vault: VaultID) {
        guard dirty.contains(vault), let cache = caches[vault] else { return }
        dirty.remove(vault)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        guard let data = try? encoder.encode(cache) else { return }
        try? FileOps.writeAtomically(data, to: paths.manifestCacheURL(vault), tmpDirectory: paths.tmpDirectory)
    }

    /// Writes every pending cache to disk. Called on shutdown too.
    public func flushAll() {
        flushScheduled = false
        for vault in dirty { flush(vault) }
    }
}
