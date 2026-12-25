// SHARED CONTRACT — the Sealed Inbox (SNX1, see docs/HARBOR_PROTOCOL.md) and the App Group used by the
// share extension. Compiled into BOTH the app and the SanctumShare extension, so it may only use
// Foundation + CryptoKit (no app types except via the small mirrors declared here).
// Implementation owned by the phone-harbor agent (replace the bodies; keep names and signatures).
//
// Wire format (byte-exact):
//   "SNX1" (4) | ephemeral X25519 public key (32) | AES-GCM combined (12-byte nonce || ciphertext || 16-byte tag)
//   key       = HKDF-SHA256(ECDH(ephemeral, recipient), salt = ephemeralPub || recipientPub,
//                           info = "sanctum.inbox.v1", 32 bytes)
//   AAD       = "SNX1" || ephemeralPub
//   plaintext = UInt32 big-endian header length | header JSON (UTF-8) | payload bytes

import Foundation
import CryptoKit

/// Metadata that travels inside a sealed inbox item.
struct InboxHeader: Codable, Sendable, Equatable {
    var kind: String            // MediaKind raw value
    var uti: String
    var source: String          // MediaSource raw value
    var createdAt: Date
    var filename: String? = nil
    var parentItemID: UUID? = nil
    /// GenerationMeta-shaped JSON object, kept opaque here so the extension needs no app types.
    var generationJSON: Data? = nil
}

enum InboxSealError: Error, Equatable {
    case badMagic, truncated, authenticationFailed, tooLarge, badHeader
}

enum InboxSeal {
    static let magic = Data("SNX1".utf8)
    static let maxPayloadBytes = 512 * 1024 * 1024

    /// Seals `payload` + `header` to the slot's inbox public key (raw 32-byte X25519).
    static func seal(payload: Data, header: InboxHeader, recipientPublicKey: Data) throws -> Data {
        guard payload.count <= maxPayloadBytes else { throw InboxSealError.tooLarge }
        // Throws CryptoKit's own error for a key that isn't 32 bytes.
        let recipient = try Curve25519.KeyAgreement.PublicKey(rawRepresentation: recipientPublicKey)

        let headerData = try InboxWire.encodeHeader(header)
        guard headerData.count <= InboxWire.maxHeaderBytes else { throw InboxSealError.badHeader }

        let ephemeral = Curve25519.KeyAgreement.PrivateKey()
        let ephemeralPublic = ephemeral.publicKey.rawRepresentation
        let key = try InboxWire.deriveKey(
            sharedSecret: ephemeral.sharedSecretFromKeyAgreement(with: recipient),
            ephemeralPublic: ephemeralPublic,
            recipientPublic: recipient.rawRepresentation
        )

        var plaintext = Data(capacity: 4 + headerData.count + payload.count)
        plaintext.append(InboxWire.bigEndianBytes(UInt32(headerData.count)))
        plaintext.append(headerData)
        plaintext.append(payload)

        let box = try AES.GCM.seal(plaintext, using: key, nonce: AES.GCM.Nonce(),
                                   authenticating: magic + ephemeralPublic)
        // `combined` is non-nil whenever the default 12-byte nonce is used.
        guard let combined = box.combined else { throw InboxSealError.authenticationFailed }

        var sealed = Data(capacity: magic.count + ephemeralPublic.count + combined.count)
        sealed.append(magic)
        sealed.append(ephemeralPublic)
        sealed.append(combined)
        return sealed
    }

    static func open(_ sealed: Data, privateKey: Curve25519.KeyAgreement.PrivateKey) throws -> (header: InboxHeader, payload: Data) {
        let base = sealed.startIndex
        guard sealed.count >= magic.count else { throw InboxSealError.truncated }
        guard sealed[base ..< base + magic.count] == magic else { throw InboxSealError.badMagic }
        let minimum = magic.count + InboxWire.publicKeyBytes + InboxWire.nonceBytes + InboxWire.tagBytes
        guard sealed.count >= minimum else { throw InboxSealError.truncated }
        guard sealed.count <= minimum + 4 + InboxWire.maxHeaderBytes + maxPayloadBytes else {
            throw InboxSealError.tooLarge
        }

        let keyStart = base + magic.count
        let boxStart = keyStart + InboxWire.publicKeyBytes
        let ephemeralPublic = Data(sealed[keyStart ..< boxStart])

        let ephemeral: Curve25519.KeyAgreement.PublicKey
        let shared: SharedSecret
        do {
            ephemeral = try Curve25519.KeyAgreement.PublicKey(rawRepresentation: ephemeralPublic)
            shared = try privateKey.sharedSecretFromKeyAgreement(with: ephemeral)
        } catch {
            throw InboxSealError.authenticationFailed
        }
        let key = InboxWire.deriveKey(sharedSecret: shared,
                                      ephemeralPublic: ephemeralPublic,
                                      recipientPublic: privateKey.publicKey.rawRepresentation)

        let box: AES.GCM.SealedBox
        do {
            box = try AES.GCM.SealedBox(combined: sealed[boxStart ..< sealed.endIndex])
        } catch {
            throw InboxSealError.truncated
        }
        var plaintext: Data
        do {
            plaintext = try AES.GCM.open(box, using: key, authenticating: magic + ephemeralPublic)
        } catch {
            throw InboxSealError.authenticationFailed
        }

        // Rebase so integer offsets are safe whatever Data CryptoKit hands back.
        if plaintext.startIndex != 0 { plaintext = Data(plaintext) }
        guard plaintext.count >= 4 else { throw InboxSealError.badHeader }
        let headerLength = Int(InboxWire.readBigEndianUInt32(plaintext, at: 0))
        guard headerLength > 0,
              headerLength <= InboxWire.maxHeaderBytes,
              headerLength <= plaintext.count - 4 else { throw InboxSealError.badHeader }

        let header: InboxHeader
        do {
            header = try InboxWire.decodeHeader(plaintext.subdata(in: 4 ..< 4 + headerLength))
        } catch {
            throw InboxSealError.badHeader
        }
        // Drop the length prefix and header in place instead of copying a payload that may be large.
        plaintext.removeSubrange(0 ..< 4 + headerLength)
        guard plaintext.count <= maxPayloadBytes else { throw InboxSealError.tooLarge }
        return (header: header, payload: plaintext)
    }
}

/// Shared container between the app and the share extension.
/// The identifier is "group." + the app's bundle identifier; read it from Info.plist key `SanctumAppGroup`
/// (set by project.yml) so it follows whatever bundle id the build uses.
enum AppGroup {
    static var identifier: String? { Bundle.main.object(forInfoDictionaryKey: "SanctumAppGroup") as? String }
    static var containerURL: URL? {
        guard let identifier else { return nil }
        return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: identifier)
    }
    /// <group>/Inbox/ — sealed drops waiting for the next unlock (*.snx).
    static var inboxDirectory: URL? { containerURL?.appendingPathComponent("Inbox", isDirectory: true) }
    /// <group>/inbox-public.key — the primary slot's raw X25519 inbox public key (not secret).
    static var publicKeyURL: URL? { containerURL?.appendingPathComponent("inbox-public.key") }
    /// <group>/ShareScratch/ — the share extension's short-lived plaintext copies (see `ShareScratch`).
    static var shareScratchDirectory: URL? { containerURL?.appendingPathComponent("ShareScratch", isDirectory: true) }
}

/// Plaintext copies the share extension makes while it seals. They live in the App Group, not in the extension's
/// own tmp folder, so the app can wipe what an extension that was killed left behind. Each run of the extension
/// has its own folder, with one folder per item inside it.
enum ShareScratch {
    /// A run touches its folder for every item. One that has been still for longer than this has ended.
    static let abandonedAfter: TimeInterval = 10 * 60

    /// `.completeUnlessOpen`, so a copy that is being written survives the phone locking; once closed it is
    /// unreadable while the phone is locked.
    static let protection = FileProtectionType.completeUnlessOpen

    /// A fresh folder for one run of the extension.
    static func makeRunDirectory(in root: URL) throws -> URL {
        let url = root.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true,
                                                attributes: [.protectionKey: protection])
        var excluded = root
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? excluded.setResourceValues(values)
        return url
    }

    /// Copies a file into its own folder inside `run`. A copy can keep the protection class of its source, so the
    /// class is set on the file itself.
    static func copy(_ source: URL, named name: String, into run: URL) throws -> URL {
        let folder = run.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true,
                                                attributes: [.protectionKey: protection])
        let target = folder.appendingPathComponent(name.isEmpty ? "shared-item" : name, isDirectory: false)
        do {
            try FileManager.default.copyItem(at: source, to: target)
            try FileManager.default.setAttributes([.protectionKey: protection], ofItemAtPath: target.path)
        } catch {
            try? FileManager.default.removeItem(at: folder)
            throw error
        }
        return target
    }

    /// Deletes every copy, whoever made it.
    static func wipe(_ root: URL) {
        try? FileManager.default.removeItem(at: root)
    }

    /// Deletes the copies of runs that have ended, and leaves a share that is still going alone.
    static func wipeAbandoned(in root: URL, now: Date = Date()) {
        let fileManager = FileManager.default
        guard let runs = try? fileManager.contentsOfDirectory(at: root, includingPropertiesForKeys: nil) else { return }
        for run in runs {
            let attributes = try? fileManager.attributesOfItem(atPath: run.path)
            if let touched = attributes?[.modificationDate] as? Date,
               abs(now.timeIntervalSince(touched)) < abandonedAfter { continue }
            try? fileManager.removeItem(at: run)
        }
    }
}

// MARK: - Header JSON

extension InboxHeader {
    private enum CodingKeys: String, CodingKey {
        case kind, uti, source, createdAt, filename, parentItemID, generation
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        kind = try container.decode(String.self, forKey: .kind)
        uti = try container.decode(String.self, forKey: .uti)
        source = try container.decode(String.self, forKey: .source)
        createdAt = try InboxWire.decodeDate(from: container, forKey: .createdAt)
        filename = try container.decodeIfPresent(String.self, forKey: .filename)
        // A malformed optional id should not cost the user the whole item.
        if let raw = try? container.decodeIfPresent(String.self, forKey: .parentItemID) {
            parentItemID = UUID(uuidString: raw)
        } else {
            parentItemID = nil
        }
        if let value = try container.decodeIfPresent(InboxJSONValue.self, forKey: .generation),
           case .object = value {
            generationJSON = try InboxWire.canonicalEncoder().encode(value)
        } else {
            generationJSON = nil
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(kind, forKey: .kind)
        try container.encode(uti, forKey: .uti)
        try container.encode(source, forKey: .source)
        try container.encode(InboxWire.iso8601String(from: createdAt), forKey: .createdAt)
        try container.encodeIfPresent(filename, forKey: .filename)
        try container.encodeIfPresent(parentItemID?.uuidString.lowercased(), forKey: .parentItemID)
        if let generationJSON {
            let value = try JSONDecoder().decode(InboxJSONValue.self, from: generationJSON)
            guard case .object = value else {
                var path = container.codingPath
                path.append(CodingKeys.generation)
                throw EncodingError.invalidValue(generationJSON, EncodingError.Context(
                    codingPath: path, debugDescription: "generationJSON must be a JSON object"))
            }
            try container.encode(value, forKey: .generation)
        }
    }
}

/// Any JSON value. Used to embed `generationJSON` as a real nested object in the wire header, and by the
/// app to read GenerationMeta leniently (Harbor sends numbers where the app keeps strings).
enum InboxJSONValue: Codable, Sendable, Equatable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([InboxJSONValue])
    case object([String: InboxJSONValue])

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let value = try? container.decode(Bool.self) {
            self = .bool(value)
        } else if let value = try? container.decode(Double.self) {
            self = .number(value)
        } else if let value = try? container.decode(String.self) {
            self = .string(value)
        } else if let value = try? container.decode([InboxJSONValue].self) {
            self = .array(value)
        } else if let value = try? container.decode([String: InboxJSONValue].self) {
            self = .object(value)
        } else {
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Unsupported JSON value")
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null: try container.encodeNil()
        case .bool(let value): try container.encode(value)
        case .number(let value): try container.encode(value)
        case .string(let value): try container.encode(value)
        case .array(let value): try container.encode(value)
        case .object(let value): try container.encode(value)
        }
    }

    /// A plain string rendering: strings as-is, whole numbers without ".0", booleans as true/false.
    var stringValue: String? {
        switch self {
        case .string(let value): return value
        case .bool(let value): return value ? "true" : "false"
        case .number(let value):
            if value.isFinite, value == value.rounded(), abs(value) < 1e15 { return String(Int64(value)) }
            return String(value)
        case .null, .array, .object: return nil
        }
    }
}

/// Byte-level helpers shared by seal and open.
enum InboxWire {
    static let publicKeyBytes = 32
    static let nonceBytes = 12
    static let tagBytes = 16
    /// Headers are tiny; anything bigger is malformed.
    static let maxHeaderBytes = 1024 * 1024
    static let info = Data("sanctum.inbox.v1".utf8)

    static func deriveKey(sharedSecret: SharedSecret, ephemeralPublic: Data, recipientPublic: Data) -> SymmetricKey {
        sharedSecret.hkdfDerivedSymmetricKey(using: SHA256.self,
                                             salt: ephemeralPublic + recipientPublic,
                                             sharedInfo: info,
                                             outputByteCount: 32)
    }

    static func bigEndianBytes(_ value: UInt32) -> Data {
        Data([UInt8((value >> 24) & 0xFF), UInt8((value >> 16) & 0xFF),
              UInt8((value >> 8) & 0xFF), UInt8(value & 0xFF)])
    }

    /// `data` must have at least `offset + 4` bytes; offsets are relative to `startIndex`.
    static func readBigEndianUInt32(_ data: Data, at offset: Int) -> UInt32 {
        let start = data.startIndex + offset
        return (UInt32(data[start]) << 24) | (UInt32(data[start + 1]) << 16)
            | (UInt32(data[start + 2]) << 8) | UInt32(data[start + 3])
    }

    static func canonicalEncoder() -> JSONEncoder {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        return encoder
    }

    static func encodeHeader(_ header: InboxHeader) throws -> Data {
        try canonicalEncoder().encode(header)
    }

    static func decodeHeader(_ data: Data) throws -> InboxHeader {
        try JSONDecoder().decode(InboxHeader.self, from: data)
    }

    static func iso8601String(from date: Date) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.string(from: date)
    }

    /// ISO-8601 with or without fractional seconds.
    static func date(fromISO8601 string: String) -> Date? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = formatter.date(from: string) { return date }
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.date(from: string)
    }

    fileprivate static func decodeDate<Key: CodingKey>(from container: KeyedDecodingContainer<Key>, forKey key: Key) throws -> Date {
        let raw = try container.decode(String.self, forKey: key)
        guard let date = date(fromISO8601: raw) else {
            throw DecodingError.dataCorruptedError(forKey: key, in: container,
                                                   debugDescription: "Expected an ISO-8601 date")
        }
        return date
    }
}
