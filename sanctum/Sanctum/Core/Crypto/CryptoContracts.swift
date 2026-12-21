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
//
// Where the implementations live (same module, same signatures):
//   SNC1Writer, SNC1Reader, SNC1   → SNC1.swift (format helpers in SNC1Format.swift)
//   KeyDerivation                  → KeyDerivation.swift
//   RecoveryKey                    → RecoveryKey.swift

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
        let salt = withUnsafeBytes(of: itemID.uuid) { Data($0) }
        return HKDF<SHA256>.deriveKey(
            inputKeyMaterial: key,
            salt: salt,
            info: Data("sanctum.blob.\(variant.rawValue)".utf8),
            outputByteCount: 32
        )
    }

    /// Key for the encrypted catalogue (info = "sanctum.index").
    var indexKey: SymmetricKey { derivedKey(info: "sanctum.index") }

    /// A purpose-specific sub-key (HKDF-SHA256, empty salt). Distinct `info` strings give independent keys.
    func derivedKey(info: String) -> SymmetricKey {
        HKDF<SHA256>.deriveKey(
            inputKeyMaterial: key,
            salt: Data(),
            info: Data(info.utf8),
            outputByteCount: 32
        )
    }
}
