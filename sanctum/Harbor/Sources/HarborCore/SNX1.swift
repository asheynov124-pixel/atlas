import Foundation
import CryptoKit

/// `generation` inside an SNX1 header: shaped like the app's `GenerationMeta`
/// (providerID, model, prompt, negativePrompt?, seed?, parameters, parentItemID?, createdAt).
public struct SNX1Generation: Codable, Equatable, Sendable {
    public var providerID: String
    public var model: String
    public var prompt: String
    public var negativePrompt: String?
    public var seed: Int?
    public var parameters: [String: String]
    public var parentItemID: UUID?
    public var createdAt: Date

    public init(providerID: String, model: String, prompt: String, negativePrompt: String? = nil,
                seed: Int? = nil, parameters: [String: String] = [:], parentItemID: UUID? = nil,
                createdAt: Date = Date()) {
        self.providerID = providerID
        self.model = model
        self.prompt = prompt
        self.negativePrompt = negativePrompt
        self.seed = seed
        self.parameters = parameters
        self.parentItemID = parentItemID
        self.createdAt = createdAt
    }

    enum CodingKeys: String, CodingKey {
        case providerID, model, prompt, negativePrompt, seed, parameters, parentItemID, createdAt
    }

    /// Like the synthesized encoder, but UUIDs go out lowercase, as the phone writes them.
    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(providerID, forKey: .providerID)
        try container.encode(model, forKey: .model)
        try container.encode(prompt, forKey: .prompt)
        try container.encodeIfPresent(negativePrompt, forKey: .negativePrompt)
        try container.encodeIfPresent(seed, forKey: .seed)
        try container.encode(parameters, forKey: .parameters)
        try container.encodeIfPresent(parentItemID?.lowercasedString, forKey: .parentItemID)
        try container.encode(createdAt, forKey: .createdAt)
    }
}

/// The header JSON of an SNX1 item (docs/HARBOR_PROTOCOL.md, "Sealed Inbox format").
public struct SNX1Header: Codable, Equatable, Sendable {
    public var kind: String
    public var uti: String
    public var source: String
    public var createdAt: Date
    public var filename: String?
    public var parentItemID: UUID?
    public var generation: SNX1Generation?

    public init(kind: String, uti: String, source: String, createdAt: Date = Date(),
                filename: String? = nil, parentItemID: UUID? = nil, generation: SNX1Generation? = nil) {
        self.kind = kind
        self.uti = uti
        self.source = source
        self.createdAt = createdAt
        self.filename = filename
        self.parentItemID = parentItemID
        self.generation = generation
    }

    enum CodingKeys: String, CodingKey {
        case kind, uti, source, createdAt, filename, parentItemID, generation
    }

    /// Like the synthesized encoder, but UUIDs go out lowercase, as the phone writes them.
    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(kind, forKey: .kind)
        try container.encode(uti, forKey: .uti)
        try container.encode(source, forKey: .source)
        try container.encode(createdAt, forKey: .createdAt)
        try container.encodeIfPresent(filename, forKey: .filename)
        try container.encodeIfPresent(parentItemID?.lowercasedString, forKey: .parentItemID)
        try container.encodeIfPresent(generation, forKey: .generation)
    }
}

public enum SNX1Error: Error, Equatable {
    case badMagic, truncated, authenticationFailed, tooLarge, badHeader, badRecipientKey
}

/// Sealed Inbox format "SNX1", byte for byte:
/// ```
/// "SNX1" (4) | ephemeral X25519 public key (32) | AES-GCM combined (12-byte nonce || ciphertext || 16-byte tag)
/// key  = HKDF-SHA256(ECDH(ephemeral, recipient), salt = ephemeralPub || recipientPub, info = "sanctum.inbox.v1", 32 bytes)
/// AAD  = "SNX1" || ephemeralPub
/// plaintext = UInt32 big-endian header length | header JSON (UTF-8) | payload bytes
/// ```
public enum SNX1 {
    public static let magic = Data("SNX1".utf8)
    public static let info = Data("sanctum.inbox.v1".utf8)
    public static let maxPayloadBytes = 512 * 1024 * 1024
    static let publicKeyLength = 32
    static let nonceLength = 12
    static let tagLength = 16

    static func deriveKey(_ secret: SharedSecret, ephemeralPublic: Data, recipientPublic: Data) -> SymmetricKey {
        var salt = Data()
        salt.append(ephemeralPublic)
        salt.append(recipientPublic)
        return secret.hkdfDerivedSymmetricKey(using: SHA256.self, salt: salt, sharedInfo: info, outputByteCount: 32)
    }

    static func bigEndian(_ value: UInt32) -> Data {
        Data([UInt8(truncatingIfNeeded: value >> 24), UInt8(truncatingIfNeeded: value >> 16),
              UInt8(truncatingIfNeeded: value >> 8), UInt8(truncatingIfNeeded: value)])
    }

    /// Seals `payload` and `header` to a raw 32-byte X25519 public key.
    public static func seal(payload: Data, header: SNX1Header, recipientPublicKey: Data) throws -> Data {
        let headerJSON: Data
        do {
            headerJSON = try HarborJSON.encoder().encode(header)
        } catch {
            throw SNX1Error.badHeader
        }
        return try seal(payload: payload, headerJSON: headerJSON, recipientPublicKey: recipientPublicKey)
    }

    /// Lower level: seals an already-encoded header.
    public static func seal(payload: Data, headerJSON: Data, recipientPublicKey: Data) throws -> Data {
        guard payload.count <= maxPayloadBytes else { throw SNX1Error.tooLarge }
        guard headerJSON.count <= Int(UInt32.max) else { throw SNX1Error.badHeader }
        guard recipientPublicKey.count == publicKeyLength,
              let recipient = try? Curve25519.KeyAgreement.PublicKey(rawRepresentation: recipientPublicKey) else {
            throw SNX1Error.badRecipientKey
        }

        let ephemeral = Curve25519.KeyAgreement.PrivateKey()
        let ephemeralPublic = ephemeral.publicKey.rawRepresentation
        let secret: SharedSecret
        do {
            secret = try ephemeral.sharedSecretFromKeyAgreement(with: recipient)
        } catch {
            throw SNX1Error.badRecipientKey
        }
        let key = deriveKey(secret, ephemeralPublic: ephemeralPublic, recipientPublic: recipient.rawRepresentation)

        var plaintext = Data(capacity: 4 + headerJSON.count + payload.count)
        plaintext.append(bigEndian(UInt32(headerJSON.count)))
        plaintext.append(headerJSON)
        plaintext.append(payload)

        var aad = magic
        aad.append(ephemeralPublic)
        let box = try AES.GCM.seal(plaintext, using: key, authenticating: aad)
        guard let combined = box.combined else { throw SNX1Error.authenticationFailed }

        var out = Data(capacity: magic.count + ephemeralPublic.count + combined.count)
        out.append(magic)
        out.append(ephemeralPublic)
        out.append(combined)
        return out
    }

    /// Opens an SNX1 item and returns the raw header JSON and the payload.
    public static func openRaw(_ sealed: Data, privateKey: Curve25519.KeyAgreement.PrivateKey) throws -> (headerJSON: Data, payload: Data) {
        let bytes = [UInt8](sealed)
        guard bytes.count >= magic.count else { throw SNX1Error.truncated }
        guard bytes[0..<magic.count].elementsEqual(magic) else { throw SNX1Error.badMagic }
        let minimum = magic.count + publicKeyLength + nonceLength + tagLength
        guard bytes.count >= minimum else { throw SNX1Error.truncated }

        let ephemeralPublic = Data(bytes[magic.count..<(magic.count + publicKeyLength)])
        guard let ephemeral = try? Curve25519.KeyAgreement.PublicKey(rawRepresentation: ephemeralPublic),
              let secret = try? privateKey.sharedSecretFromKeyAgreement(with: ephemeral) else {
            throw SNX1Error.authenticationFailed
        }
        let key = deriveKey(secret, ephemeralPublic: ephemeralPublic, recipientPublic: privateKey.publicKey.rawRepresentation)

        var aad = magic
        aad.append(ephemeralPublic)
        let plaintext: Data
        do {
            let box = try AES.GCM.SealedBox(combined: Data(bytes[(magic.count + publicKeyLength)...]))
            plaintext = try AES.GCM.open(box, using: key, authenticating: aad)
        } catch {
            throw SNX1Error.authenticationFailed
        }

        let plain = [UInt8](plaintext)
        guard plain.count >= 4 else { throw SNX1Error.badHeader }
        let headerLength = Int(UInt32(plain[0]) << 24 | UInt32(plain[1]) << 16 | UInt32(plain[2]) << 8 | UInt32(plain[3]))
        guard headerLength <= plain.count - 4 else { throw SNX1Error.badHeader }
        let headerJSON = Data(plain[4..<(4 + headerLength)])
        let payload = Data(plain[(4 + headerLength)...])
        guard payload.count <= maxPayloadBytes else { throw SNX1Error.tooLarge }
        return (headerJSON, payload)
    }

    /// Opens an SNX1 item. Harbor itself never opens anything; this exists for tests and tools.
    public static func open(_ sealed: Data, privateKey: Curve25519.KeyAgreement.PrivateKey) throws -> (header: SNX1Header, payload: Data) {
        let (headerJSON, payload) = try openRaw(sealed, privateKey: privateKey)
        guard let header = try? HarborJSON.decoder().decode(SNX1Header.self, from: headerJSON) else {
            throw SNX1Error.badHeader
        }
        return (header, payload)
    }
}
