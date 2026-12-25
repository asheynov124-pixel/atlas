import Foundation
import CryptoKit
import os

/// Encodes / decodes the vault catalogue (JSON, ISO-8601 dates) sealed with SNC1.
enum IndexCodec {
    static func encode(_ index: VaultIndex, key: SymmetricKey) throws -> Data {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        let json = try encoder.encode(index)
        return try SNC1.seal(json, key: key)
    }

    static func decode(_ sealed: Data, key: SymmetricKey) throws -> VaultIndex {
        let json = try SNC1.open(sealed, key: key)
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return try decoder.decode(VaultIndex.self, from: json)
    }

    /// Returns nil when no index exists yet.
    static func read(from url: URL, key: SymmetricKey) throws -> VaultIndex? {
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        let sealed: Data
        do {
            sealed = try Data(contentsOf: url)
        } catch {
            throw VaultStoreError.io("Could not read the vault index.")
        }
        return try decode(sealed, key: key)
    }
}

/// Serialises index writes off the main actor. A write older than the last one written is skipped.
///
/// There is exactly one writer per slot directory (see `VaultSlotRegistry`), so two `VaultStore` instances for
/// the same slot (one still closing after a lock, one opened by a quick re-unlock) share its generation counter
/// and can never overwrite a newer index with an older snapshot.
actor IndexWriter {
    private let url: URL
    private let key: SymmetricKey
    private var lastWrittenGeneration = 0
    private let generations = OSAllocatedUnfairLock(initialState: 0)

    init(url: URL, key: SymmetricKey) {
        self.url = url
        self.key = key
    }

    /// A strictly increasing number for the snapshot about to be taken. Call it right when taking the snapshot.
    nonisolated func nextGeneration() -> Int {
        generations.withLock { value -> Int in
            value += 1
            return value
        }
    }

    /// Seals and atomically writes (with fsync) the snapshot. Returns false when a newer snapshot is already on
    /// disk (this one was skipped). Throws when the write failed; the previous index is then left untouched.
    @discardableResult
    func write(_ index: VaultIndex, generation: Int) throws -> Bool {
        guard generation > lastWrittenGeneration else { return false }
        let sealed = try IndexCodec.encode(index, key: key)
        try VaultFiles.atomicWrite(sealed, to: url)
        lastWrittenGeneration = generation
        return true
    }
}

/// Tells whether `index.snc` is still the same file: every write swaps in a new one. Readable while the iPhone is
/// locked, when the contents are not.
struct IndexFileIdentity: Equatable, Sendable {
    private let fileNumber: UInt64?
    private let modified: Date?

    init(of url: URL) {
        let attributes = try? FileManager.default.attributesOfItem(atPath: url.path)
        fileNumber = (attributes?[.systemFileNumber] as? NSNumber)?.uint64Value
        modified = attributes?[.modificationDate] as? Date
    }
}

/// The catalogue a closing store could not write. Ciphertext only: it stays in memory after a lock, when the key and
/// the plaintext catalogue are gone.
struct UnsavedIndex: Sendable {
    let sealed: Data
    /// Items deleted for good whose blobs still have to go once an index without them is on disk.
    let purgedIDs: Set<UUID>
    /// `index.snc` as it was when the write failed.
    let replaces: IndexFileIdentity

    /// The kept catalogue, or nil when it belongs to another key or `index.snc` changed since (a restored backup).
    func index(replacing url: URL, key: SymmetricKey) -> VaultIndex? {
        guard IndexFileIdentity(of: url) == replaces else { return nil }
        return try? IndexCodec.decode(sealed, key: key)
    }
}

/// Process-wide bookkeeping per vault slot, shared by every `VaultStore` instance.
@MainActor
enum VaultSlotRegistry {
    private final class Entry {
        weak var writer: IndexWriter?
        var keyDigest = Data()
    }

    private static var entries: [String: Entry] = [:]
    private static var closingStores: [UUID: Task<Void, Never>] = [:]
    private static var unsavedIndexes: [String: UnsavedIndex] = [:]

    /// The single index writer for `paths.root` (a new one if the slot was re-created with another key).
    static func writer(for paths: VaultPaths, key: SymmetricKey) -> IndexWriter {
        let slot = slotKey(paths)
        let digest = Data(SHA256.hash(data: key.withUnsafeBytes { Data($0) }))
        if let entry = entries[slot], let writer = entry.writer, entry.keyDigest == digest {
            return writer
        }
        let writer = IndexWriter(url: paths.indexURL, key: key)
        let entry = Entry()
        entry.writer = writer
        entry.keyDigest = digest
        entries[slot] = entry
        return writer
    }

    private static func slotKey(_ paths: VaultPaths) -> String {
        paths.root.standardizedFileURL.resolvingSymlinksInPath().path
    }

    static func keepUnsavedIndex(_ index: UnsavedIndex, for paths: VaultPaths) {
        unsavedIndexes[slotKey(paths)] = index
    }

    static func unsavedIndex(for paths: VaultPaths) -> UnsavedIndex? {
        unsavedIndexes[slotKey(paths)]
    }

    static func forgetUnsavedIndex(for paths: VaultPaths) {
        unsavedIndexes[slotKey(paths)] = nil
    }

    /// Registers a store's teardown so stores opened meanwhile wait for its final flush and plaintext wipe.
    static func registerClosing(_ task: Task<Void, Never>) -> UUID {
        let token = UUID()
        closingStores[token] = task
        return token
    }

    static func finishClosing(_ token: UUID) {
        closingStores[token] = nil
    }

    /// Returns once every store that was tearing down has finished (final index write and temp wipe done).
    static func waitForClosingStores() async {
        while let entry = closingStores.first {
            await entry.value.value
            closingStores[entry.key] = nil
        }
    }
}
