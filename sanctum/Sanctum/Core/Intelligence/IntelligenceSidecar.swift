import Foundation
import CryptoKit

/// What the on-device intelligence features remember between unlocks, per vault slot.
/// Stored as `<slot dir>/intelligence.snc`: a binary property list sealed with SNC1 under a key derived
/// from the slot's master key (HKDF-SHA256, info "sanctum.intelligence"). Nothing here is ever written
/// in the clear, and it is safe to delete: everything in it can be recomputed from the vault.
struct IntelligenceSidecar: Codable, Sendable {
    static let currentVersion = 1

    enum CaptionSource: Int, Codable, Sendable {
        /// Synonyms from the on-device word embedding (no Apple Intelligence).
        case embedding = 1
        /// Caption + keywords from Apple's on-device language model.
        case languageModel = 2
    }

    var version: Int = IntelligenceSidecar.currentVersion
    /// The `VNGenerateImageFeaturePrintRequest` revision that produced `prints`. Prints from different
    /// revisions cannot be compared, so a mismatch discards them.
    var featurePrintRevision: Int
    /// NSKeyedArchiver-encoded `VNFeaturePrintObservation`s (NSSecureCoding), keyed by item.
    var prints: [UUID: Data] = [:]
    /// Laplacian variance of a small grayscale render (higher = sharper), keyed by item.
    var sharpness: [UUID: Float] = [:]
    /// Which captioner last enriched each item's search tokens.
    var captioned: [UUID: CaptionSource] = [:]
}

enum IntelligenceVault {
    static let fileName = "intelligence.snc"
    static let keyInfo = "sanctum.intelligence"

    /// Sub-key for the sidecar. Independent of the blob and index keys.
    static func key(for masterKey: MasterKey) -> SymmetricKey {
        HKDF<SHA256>.deriveKey(inputKeyMaterial: masterKey.key,
                               info: Data(keyInfo.utf8),
                               outputByteCount: 32)
    }

    static func url(inSlotDirectory directory: URL) -> URL {
        directory.appendingPathComponent(fileName, isDirectory: false)
    }

    static func encode(_ sidecar: IntelligenceSidecar, key: SymmetricKey) throws -> Data {
        let encoder = PropertyListEncoder()
        encoder.outputFormat = .binary
        let plain = try encoder.encode(sidecar)
        return try SNC1.seal(plain, key: key)
    }

    static func decode(_ sealed: Data, key: SymmetricKey) throws -> IntelligenceSidecar {
        let plain = try SNC1.open(sealed, key: key)
        return try PropertyListDecoder().decode(IntelligenceSidecar.self, from: plain)
    }

    /// nil when there is no sidecar yet. Throws when it exists but cannot be opened (wrong key, damage).
    static func read(from url: URL, key: SymmetricKey) throws -> IntelligenceSidecar? {
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        let sealed = try Data(contentsOf: url)
        return try decode(sealed, key: key)
    }

    /// Atomic, NSFileProtectionComplete write.
    static func write(_ sidecar: IntelligenceSidecar, to url: URL, key: SymmetricKey) throws {
        let sealed = try encode(sidecar, key: key)
        try VaultFiles.atomicWrite(sealed, to: url)
    }

    static func remove(at url: URL) {
        try? FileManager.default.removeItem(at: url)
    }
}
