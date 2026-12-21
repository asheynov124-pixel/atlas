import Foundation
import CryptoKit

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
actor IndexWriter {
    private let url: URL
    private let key: SymmetricKey
    private var lastWrittenGeneration = 0

    init(url: URL, key: SymmetricKey) {
        self.url = url
        self.key = key
    }

    func write(_ index: VaultIndex, generation: Int) throws {
        guard generation > lastWrittenGeneration else { return }
        let sealed = try IndexCodec.encode(index, key: key)
        try VaultFiles.atomicWrite(sealed, to: url)
        lastWrittenGeneration = generation
    }
}
