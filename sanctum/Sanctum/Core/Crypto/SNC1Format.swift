import Foundation
import CryptoKit

/// Low-level pieces of the SNC1 format shared by the writer, the reader and the in-memory seal/open.
enum SNC1Format {
    static let magic: [UInt8] = Array("SNC1".utf8)
    static let version: UInt8 = 1
    static let headerSize = 16
    static let tagSize = 16
    static let noncePrefixSize = 8
    static let defaultChunkSizeLog2: UInt8 = 20
    static let chunkSizeLog2Range: ClosedRange<Int> = 8...24

    struct Header {
        /// The exact 16 header bytes (also the start of every chunk's AAD).
        let raw: Data
        let chunkSize: Int
        let noncePrefix: Data
    }

    /// `log2(n)` when `n` is a supported power-of-two chunk size.
    static func chunkSizeLog2(for chunkSize: Int) -> UInt8? {
        guard chunkSize > 0, chunkSize & (chunkSize - 1) == 0 else { return nil }
        let log2 = chunkSize.trailingZeroBitCount
        guard chunkSizeLog2Range.contains(log2) else { return nil }
        return UInt8(log2)
    }

    static func makeHeader(chunkSizeLog2: UInt8, noncePrefix: Data) throws -> Header {
        guard noncePrefix.count == noncePrefixSize else { throw SanctumCryptoError.badHeader }
        var raw = Data(magic)
        raw.append(version)
        raw.append(chunkSizeLog2)
        raw.append(contentsOf: [0, 0] as [UInt8])
        raw.append(noncePrefix)
        return try parseHeader(raw)
    }

    static func parseHeader(_ data: Data) throws -> Header {
        guard data.count >= headerSize else { throw SanctumCryptoError.truncated }
        let bytes = [UInt8](data.prefix(headerSize))
        guard Array(bytes[0..<4]) == magic else { throw SanctumCryptoError.badHeader }
        guard bytes[4] == version else { throw SanctumCryptoError.unsupportedVersion }
        let log2 = Int(bytes[5])
        guard chunkSizeLog2Range.contains(log2), bytes[6] == 0, bytes[7] == 0 else {
            throw SanctumCryptoError.badHeader
        }
        return Header(raw: Data(bytes), chunkSize: 1 << log2, noncePrefix: Data(bytes[8..<16]))
    }

    static func bigEndian<T: FixedWidthInteger>(_ value: T) -> Data {
        withUnsafeBytes(of: value.bigEndian) { Data($0) }
    }

    static func nonce(header: Header, index: Int64) throws -> AES.GCM.Nonce {
        guard index >= 0, index <= Int64(UInt32.max) else { throw SanctumCryptoError.io("Too many chunks") }
        var bytes = header.noncePrefix
        bytes.append(bigEndian(UInt32(index)))
        return try AES.GCM.Nonce(data: bytes)
    }

    static func aad(header: Header, index: Int64, isFinal: Bool) -> Data {
        var aad = header.raw
        aad.append(bigEndian(UInt64(index)))
        aad.append(UInt8(isFinal ? 1 : 0))
        return aad
    }

    /// Returns ciphertext || tag for one chunk.
    static func sealChunk<D: DataProtocol>(_ plaintext: D, key: SymmetricKey, header: Header,
                                            index: Int64, isFinal: Bool) throws -> Data {
        do {
            let box = try AES.GCM.seal(plaintext, using: key,
                                       nonce: try nonce(header: header, index: index),
                                       authenticating: aad(header: header, index: index, isFinal: isFinal))
            var record = Data(capacity: plaintext.count + tagSize)
            record.append(box.ciphertext)
            record.append(box.tag)
            return record
        } catch let error as SanctumCryptoError {
            throw error
        } catch {
            throw SanctumCryptoError.io("Encryption failed")
        }
    }

    /// Authenticates and decrypts one chunk record (ciphertext || tag).
    static func openChunk(_ record: Data, key: SymmetricKey, header: Header,
                          index: Int64, isFinal: Bool) throws -> Data {
        guard record.count >= tagSize else { throw SanctumCryptoError.truncated }
        let nonce = try nonce(header: header, index: index)
        do {
            let box = try AES.GCM.SealedBox(nonce: nonce,
                                            ciphertext: record.prefix(record.count - tagSize),
                                            tag: record.suffix(tagSize))
            return try AES.GCM.open(box, using: key,
                                    authenticating: aad(header: header, index: index, isFinal: isFinal))
        } catch {
            throw SanctumCryptoError.authenticationFailed
        }
    }

    static func wrap(_ error: Error) -> SanctumCryptoError {
        (error as? SanctumCryptoError) ?? .io(error.localizedDescription)
    }
}

/// Where an SNC1 reader gets its bytes from. Callers serialise access (SNC1Reader holds a lock).
protocol SNC1ByteSource: AnyObject {
    var size: Int64 { get }
    func read(at offset: Int64, count: Int) throws -> Data
}

final class SNC1FileSource: SNC1ByteSource {
    private let handle: FileHandle
    let size: Int64

    init(url: URL) throws {
        do {
            let opened = try FileHandle(forReadingFrom: url)
            let end = try opened.seekToEnd()
            handle = opened
            size = Int64(end)
        } catch {
            throw SanctumCryptoError.io(error.localizedDescription)
        }
    }

    deinit { try? handle.close() }

    func read(at offset: Int64, count: Int) throws -> Data {
        let data: Data
        do {
            try handle.seek(toOffset: UInt64(offset))
            data = try handle.read(upToCount: count) ?? Data()
        } catch {
            throw SanctumCryptoError.io(error.localizedDescription)
        }
        guard data.count == count else { throw SanctumCryptoError.truncated }
        return data
    }
}

final class SNC1DataSource: SNC1ByteSource {
    private let data: Data
    var size: Int64 { Int64(data.count) }

    init(data: Data) { self.data = data }

    func read(at offset: Int64, count: Int) throws -> Data {
        guard offset >= 0, count >= 0, offset + Int64(count) <= Int64(data.count) else {
            throw SanctumCryptoError.truncated
        }
        let start = data.startIndex + Int(offset)
        return data.subdata(in: start..<(start + count))
    }
}

/// Applies Data Protection to vault files, tolerating volumes that do not support it (Simulator, tmp on some hosts).
enum SecureFile {
    static func applyProtection(_ type: FileProtectionType, to url: URL) {
        try? FileManager.default.setAttributes([.protectionKey: type], ofItemAtPath: url.path)
    }

    /// Atomic write with the given protection; falls back to a plain atomic write if protection is rejected.
    static func write(_ data: Data, to url: URL,
                      protection: Data.WritingOptions = .completeFileProtection) throws {
        do {
            try data.write(to: url, options: [.atomic, protection])
        } catch {
            try data.write(to: url, options: [.atomic])
        }
    }
}
