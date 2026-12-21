import Foundation
import CryptoKit

/// Streams plaintext into an SNC1 file. Not thread-safe; use from one task.
final class SNC1Writer {
    private let destination: URL
    private let key: SymmetricKey
    private let chunkSize: Int
    private let header: SNC1Format.Header
    private var handle: FileHandle?
    private var buffer = Data()
    private var nextIndex: Int64 = 0
    private var plaintextCount: Int64 = 0
    private var isFinished = false
    /// True once this writer created `destination`, so cleanup never removes something it didn't make.
    private var ownsFile = false

    init(destination: URL, key: SymmetricKey, chunkSize: Int = 1 << 20) throws {
        guard let log2 = SNC1Format.chunkSizeLog2(for: chunkSize) else {
            throw SanctumCryptoError.io("Chunk size must be a power of two between 256 B and 16 MiB")
        }
        self.destination = destination
        self.key = key
        self.chunkSize = chunkSize
        self.header = try SNC1Format.makeHeader(chunkSizeLog2: log2,
                                                noncePrefix: KeyDerivation.randomBytes(SNC1Format.noncePrefixSize))
        guard FileManager.default.createFile(atPath: destination.path, contents: nil) else {
            throw SanctumCryptoError.io("Cannot create encrypted file")
        }
        ownsFile = true
        do {
            let opened = try FileHandle(forWritingTo: destination)
            try opened.write(contentsOf: header.raw)
            handle = opened
        } catch {
            try? FileManager.default.removeItem(at: destination)
            ownsFile = false
            throw SNC1Format.wrap(error)
        }
    }

    deinit {
        guard !isFinished, ownsFile else { return }
        // An unfinished SNC1 file can never authenticate; don't leave it behind.
        try? handle?.close()
        try? FileManager.default.removeItem(at: destination)
    }

    /// Append plaintext; full chunks are sealed and written as they fill.
    func append(_ data: Data) throws {
        guard !isFinished else { throw SanctumCryptoError.io("Writer already finished") }
        guard !data.isEmpty else { return }
        buffer.append(data)
        plaintextCount += Int64(data.count)
        // Keep at least one byte back: only `finish()` knows which chunk is final.
        var consumed = 0
        while buffer.count - consumed > chunkSize {
            let start = buffer.startIndex + consumed
            try emit(buffer[start..<(start + chunkSize)], isFinal: false)
            consumed += chunkSize
        }
        if consumed > 0 {
            buffer = Data(buffer[(buffer.startIndex + consumed)...])
        }
    }

    /// Seal the final chunk, close and set NSFileProtectionComplete. Returns plaintext length.
    @discardableResult func finish() throws -> Int64 {
        guard !isFinished else { return plaintextCount }
        try emit(buffer, isFinal: true)
        buffer = Data()
        do {
            try handle?.synchronize()
            try handle?.close()
        } catch {
            throw SNC1Format.wrap(error)
        }
        handle = nil
        isFinished = true
        SecureFile.applyProtection(.complete, to: destination)
        return plaintextCount
    }

    private func emit<D: DataProtocol>(_ plaintext: D, isFinal: Bool) throws {
        guard let handle else { throw SanctumCryptoError.io("Writer is closed") }
        let record = try SNC1Format.sealChunk(plaintext, key: key, header: header,
                                              index: nextIndex, isFinal: isFinal)
        do {
            try handle.write(contentsOf: record)
        } catch {
            throw SNC1Format.wrap(error)
        }
        nextIndex += 1
    }
}

/// Random-access reader for an SNC1 file. Thread-safe for concurrent `read` calls.
final class SNC1Reader: @unchecked Sendable {
    private let source: SNC1ByteSource
    private let key: SymmetricKey
    private let header: SNC1Format.Header
    private let recordSize: Int64
    private let chunkCount: Int64
    private let lastRecordSize: Int
    private let length: Int64

    private let lock = NSLock()
    /// Most recently used chunk last. Guarded by `lock`.
    private var cache: [(index: Int64, plaintext: Data)] = []
    private let cacheCapacity = 4

    convenience init(source: URL, key: SymmetricKey) throws {
        try self.init(byteSource: SNC1FileSource(url: source), key: key)
    }

    init(byteSource: SNC1ByteSource, key: SymmetricKey) throws {
        let size = byteSource.size
        guard size >= Int64(SNC1Format.headerSize) else { throw SanctumCryptoError.truncated }
        let header = try SNC1Format.parseHeader(try byteSource.read(at: 0, count: SNC1Format.headerSize))
        let body = size - Int64(SNC1Format.headerSize)
        guard body >= Int64(SNC1Format.tagSize) else { throw SanctumCryptoError.truncated }

        let recordSize = Int64(header.chunkSize + SNC1Format.tagSize)
        let chunkCount = (body + recordSize - 1) / recordSize
        let lastRecordSize = body - (chunkCount - 1) * recordSize
        guard lastRecordSize >= Int64(SNC1Format.tagSize) else { throw SanctumCryptoError.truncated }
        guard chunkCount - 1 <= Int64(UInt32.max) else { throw SanctumCryptoError.badHeader }

        self.source = byteSource
        self.key = key
        self.header = header
        self.recordSize = recordSize
        self.chunkCount = chunkCount
        self.lastRecordSize = Int(lastRecordSize)
        self.length = body - chunkCount * Int64(SNC1Format.tagSize)
    }

    var plaintextLength: Int64 { length }

    /// Decrypts exactly the requested range (clamped to the end). Caches the last few chunks.
    func read(offset: Int64, length requested: Int) throws -> Data {
        guard offset >= 0, requested >= 0 else { throw SanctumCryptoError.io("Invalid range") }
        guard offset < length, requested > 0 else { return Data() }
        let end = offset + min(Int64(requested), length - offset)
        let chunkSize = Int64(header.chunkSize)

        var output = Data(capacity: Int(end - offset))
        var position = offset
        while position < end {
            let index = position / chunkSize
            let plaintext = try chunk(at: index, useCache: true)
            let inChunk = Int(position - index * chunkSize)
            let take = min(plaintext.count - inChunk, Int(end - position))
            guard take > 0 else { throw SanctumCryptoError.truncated }
            let start = plaintext.startIndex + inChunk
            output.append(plaintext[start..<(start + take)])
            position += Int64(take)
        }
        return output
    }

    func readAll() throws -> Data {
        var output = Data(capacity: Int(clamping: length))
        try forEachChunk { output.append($0) }
        return output
    }

    /// Decrypts every chunk in order without touching the cache (streaming use).
    func forEachChunk(_ body: (Data) throws -> Void) throws {
        for index in 0..<chunkCount {
            try autoreleasepool {
                try body(try chunk(at: index, useCache: false))
            }
        }
    }

    private func chunk(at index: Int64, useCache: Bool) throws -> Data {
        if useCache, let hit = cachedChunk(index) { return hit }
        let isFinal = index == chunkCount - 1
        let offset = Int64(SNC1Format.headerSize) + index * recordSize
        let count = isFinal ? lastRecordSize : Int(recordSize)
        let record = try lock.withLock { try source.read(at: offset, count: count) }
        let plaintext = try SNC1Format.openChunk(record, key: key, header: header,
                                                 index: index, isFinal: isFinal)
        if useCache { store(plaintext, at: index) }
        return plaintext
    }

    private func cachedChunk(_ index: Int64) -> Data? {
        lock.withLock {
            guard let position = cache.firstIndex(where: { $0.index == index }) else { return nil }
            let entry = cache.remove(at: position)
            cache.append(entry)
            return entry.plaintext
        }
    }

    private func store(_ plaintext: Data, at index: Int64) {
        lock.withLock {
            cache.removeAll { $0.index == index }
            cache.append((index: index, plaintext: plaintext))
            if cache.count > cacheCapacity { cache.removeFirst(cache.count - cacheCapacity) }
        }
    }
}

enum SNC1 {
    private static let streamPieceSize = 1 << 20

    /// Encrypts a whole file, streaming in chunks (constant memory). Returns plaintext length.
    @discardableResult
    static func encryptFile(at source: URL, to destination: URL, key: SymmetricKey) throws -> Int64 {
        let input: FileHandle
        do {
            input = try FileHandle(forReadingFrom: source)
        } catch {
            throw SanctumCryptoError.io(error.localizedDescription)
        }
        defer { try? input.close() }

        let writer = try SNC1Writer(destination: destination, key: key)
        var reachedEnd = false
        while !reachedEnd {
            try autoreleasepool {
                let piece: Data
                do {
                    piece = try input.read(upToCount: streamPieceSize) ?? Data()
                } catch {
                    throw SanctumCryptoError.io(error.localizedDescription)
                }
                if piece.isEmpty {
                    reachedEnd = true
                } else {
                    try writer.append(piece)
                }
            }
        }
        return try writer.finish()
    }

    static func encrypt(_ data: Data, to destination: URL, key: SymmetricKey) throws {
        let writer = try SNC1Writer(destination: destination, key: key)
        try writer.append(data)
        try writer.finish()
    }

    static func decrypt(at source: URL, key: SymmetricKey) throws -> Data {
        try SNC1Reader(source: source, key: key).readAll()
    }

    static func decryptFile(at source: URL, to destination: URL, key: SymmetricKey) throws {
        let reader = try SNC1Reader(source: source, key: key)
        let fileManager = FileManager.default
        // Plaintext output is protected (.complete) from its first byte, not only after decryption (CK-7).
        guard fileManager.createFile(atPath: destination.path, contents: nil,
                                     attributes: [.protectionKey: FileProtectionType.complete]) else {
            throw SanctumCryptoError.io("Cannot create output file")
        }
        do {
            let output = try FileHandle(forWritingTo: destination)
            defer { try? output.close() }
            try reader.forEachChunk { try output.write(contentsOf: $0) }
        } catch {
            // Never leave partial plaintext behind.
            try? fileManager.removeItem(at: destination)
            throw SNC1Format.wrap(error)
        }
    }

    /// In-memory seal/open using the same format (for small payloads such as the index).
    static func seal(_ data: Data, key: SymmetricKey) throws -> Data {
        let log2 = SNC1Format.defaultChunkSizeLog2
        let chunkSize = 1 << Int(log2)
        let header = try SNC1Format.makeHeader(chunkSizeLog2: log2,
                                               noncePrefix: KeyDerivation.randomBytes(SNC1Format.noncePrefixSize))
        let chunkCount = max(1, (data.count + chunkSize - 1) / chunkSize)
        var output = header.raw
        output.reserveCapacity(SNC1Format.headerSize + data.count + chunkCount * SNC1Format.tagSize)
        for index in 0..<chunkCount {
            let start = data.startIndex + index * chunkSize
            let end = min(start + chunkSize, data.endIndex)
            output.append(try SNC1Format.sealChunk(data[start..<end], key: key, header: header,
                                                   index: Int64(index), isFinal: index == chunkCount - 1))
        }
        return output
    }

    static func open(_ blob: Data, key: SymmetricKey) throws -> Data {
        try SNC1Reader(byteSource: SNC1DataSource(data: blob), key: key).readAll()
    }
}
