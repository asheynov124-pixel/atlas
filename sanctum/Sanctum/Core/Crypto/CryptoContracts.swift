// SHARED CONTRACT (signatures) — implementation owned by the crypto-security agent.
// Keep every public name and signature below exactly; replace the bodies.
//
// SNC1 blob format (random-access authenticated encryption):
//   header (16 bytes) = "SNC1" | version u8 (=1) | chunkSizeLog2 u8 (=20 → 1 MiB) | reserved u16 (=0) | noncePrefix 8 random bytes
//   then N chunks, each = AES-GCM ciphertext (chunkSize bytes, last may be shorter, may be 0) || 16-byte tag
//   nonce(i) = noncePrefix (8) || UInt32(i) big-endian (4)
//   AAD(i)   = header (16) || UInt64(i) big-endian || isFinal u8 (1 for the last chunk, else 0)
//   An empty plaintext is a single final chunk of 0 bytes.
//   Plaintext length is derived from file size; truncation / reordering / chunk swapping all fail authentication.
//   Every blob gets its own key: HKDF-SHA256(masterKey, salt: item UUID bytes, info: "sanctum.blob." + variant).

import Foundation
import CryptoKit

enum SanctumCryptoError: Error, Equatable {
    case badHeader
    case unsupportedVersion
    case authenticationFailed
    case truncated
    case io(String)
    case keyDerivationFailed
}

/// The 256-bit key that encrypts one vault. Never written to disk unwrapped.
struct MasterKey: Sendable {
    let key: SymmetricKey

    static func generate() -> MasterKey { MasterKey(key: SymmetricKey(size: .bits256)) }

    init(key: SymmetricKey) { self.key = key }

    init(rawRepresentation: Data) throws {
        guard rawRepresentation.count == 32 else { throw SanctumCryptoError.keyDerivationFailed }
        self.key = SymmetricKey(data: rawRepresentation)
    }

    var rawRepresentation: Data { key.withUnsafeBytes { Data($0) } }

    /// Per-blob key (HKDF-SHA256, salt = UUID bytes, info = "sanctum.blob.<variant>").
    func blobKey(for itemID: UUID, variant: BlobVariant) -> SymmetricKey {
        fatalError("unimplemented")
    }

    /// Key for the encrypted catalogue (info = "sanctum.index").
    var indexKey: SymmetricKey { fatalError("unimplemented") }
}

/// Streams plaintext into an SNC1 file. Not thread-safe; use from one task.
final class SNC1Writer {
    init(destination: URL, key: SymmetricKey, chunkSize: Int = 1 << 20) throws { fatalError("unimplemented") }
    /// Append plaintext; full chunks are sealed and written as they fill.
    func append(_ data: Data) throws { fatalError("unimplemented") }
    /// Seal the final chunk, close and set NSFileProtectionComplete. Returns plaintext length.
    @discardableResult func finish() throws -> Int64 { fatalError("unimplemented") }
}

/// Random-access reader for an SNC1 file. Thread-safe for concurrent `read` calls.
final class SNC1Reader: @unchecked Sendable {
    init(source: URL, key: SymmetricKey) throws { fatalError("unimplemented") }
    var plaintextLength: Int64 { fatalError("unimplemented") }
    /// Decrypts exactly the requested range (clamped to the end). Caches the last few chunks.
    func read(offset: Int64, length: Int) throws -> Data { fatalError("unimplemented") }
    func readAll() throws -> Data { fatalError("unimplemented") }
}

enum SNC1 {
    /// Encrypts a whole file, streaming in chunks (constant memory). Returns plaintext length.
    @discardableResult
    static func encryptFile(at source: URL, to destination: URL, key: SymmetricKey) throws -> Int64 { fatalError("unimplemented") }
    static func encrypt(_ data: Data, to destination: URL, key: SymmetricKey) throws { fatalError("unimplemented") }
    static func decrypt(at source: URL, key: SymmetricKey) throws -> Data { fatalError("unimplemented") }
    static func decryptFile(at source: URL, to destination: URL, key: SymmetricKey) throws { fatalError("unimplemented") }
    /// In-memory seal/open using the same format (for small payloads such as the index).
    static func seal(_ data: Data, key: SymmetricKey) throws -> Data { fatalError("unimplemented") }
    static func open(_ blob: Data, key: SymmetricKey) throws -> Data { fatalError("unimplemented") }
}

enum KeyDerivation {
    /// PBKDF2-HMAC-SHA256 via CommonCrypto.
    static func pbkdf2(password: String, salt: Data, iterations: Int, length: Int = 32) throws -> SymmetricKey { fatalError("unimplemented") }
    /// Iterations that take ~`targetSeconds` on this device (clamped to >= 310_000).
    static func calibratedIterations(targetSeconds: Double = 0.35) -> Int { fatalError("unimplemented") }
    static func randomBytes(_ count: Int) -> Data { fatalError("unimplemented") }
}

/// A 130-bit recovery secret shown once as 7 groups of 4 Crockford-base32 characters
/// (26 data chars + 2 checksum chars), e.g. "K7QM-2XRA-9T4D-…".
struct RecoveryKey: Sendable, Equatable {
    let secret: Data    // 16 bytes of entropy (+2 bits padding in the encoding)

    static func generate() -> RecoveryKey { fatalError("unimplemented") }
    /// Accepts any case, with or without dashes/spaces; maps O→0, I/L→1. Fails on a bad checksum.
    init?(displayString: String) { fatalError("unimplemented") }
    init(secret: Data) { self.secret = secret }
    var displayString: String { fatalError("unimplemented") }
    /// Key-encryption key derived from the secret (HKDF-SHA256, info "sanctum.recovery").
    var wrappingKey: SymmetricKey { fatalError("unimplemented") }
}
