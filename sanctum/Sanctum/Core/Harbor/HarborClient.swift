// Phone side of Harbor (docs/HARBOR_PROTOCOL.md): pairing, configuration and the HTTP client.
// Harbor is reached over Tailscale (plain HTTP inside WireGuard). The pairing token never goes on the wire:
// every request is signed with it (HMAC-SHA256 over method, path, time and body hash; see HarborSigner).
// Nothing here logs the token, file contents or paths derived from user content.

import Foundation
import CryptoKit
import Security
import os

private let harborLogger = Logger(subsystem: "app.sanctum", category: "harbor")

// MARK: - Errors

enum HarborError: Error, Equatable, LocalizedError {
    case notPaired
    case invalidLink
    case invalidPath
    case unauthorized
    /// Harbor refused the request's clock (X-Harbor-Error: clock).
    case clockSkew
    /// Harbor had already received this exact request (X-Harbor-Error: replay) and it couldn't safely be resent.
    case alreadySent
    /// Harbor answered 403: it only talks to devices on the tailnet (or the LAN with `--allow-lan`).
    case offTailnet
    case notFound
    case hashMismatch
    case tooLarge
    case unreachable
    case timedOut
    case server(status: Int)
    case badResponse
    case keychain(Int32)
    case io(String)

    var errorDescription: String? {
        switch self {
        case .notPaired:
            return "Pair your Mac first."
        case .invalidLink:
            return "That isn't a Harbor pairing code for your tailnet. Turn on Tailscale on your Mac, run “harbor pair” and scan or paste what it shows."
        case .invalidPath:
            return "A vault file has a name Harbor can't store."
        case .unauthorized:
            return "Your Mac didn't accept this iPhone. Pair again with a fresh code from “harbor pair”."
        case .clockSkew:
            return "This iPhone's clock and your Mac's are more than two minutes apart. Turn on Set Automatically in Settings › General › Date & Time on both, then try again."
        case .alreadySent:
            return "Your Mac already received this. Check Night shift for the job before sending it again."
        case .offTailnet:
            return "Your Mac only answers devices on your tailnet. Turn on Tailscale on this iPhone and try again."
        case .notFound:
            return "Your Mac doesn't have that file."
        case .hashMismatch:
            return "A file changed on the way. Try again."
        case .tooLarge:
            return "That's too big to send to your Mac in one go."
        case .unreachable:
            return "Can't reach your Mac. Make sure it's awake, Harbor is running, and Tailscale is on for both devices."
        case .timedOut:
            return "Your Mac took too long to answer. Check that it's awake and on Tailscale."
        case .server(let status):
            return "Your Mac answered with an error (\(status))."
        case .badResponse:
            return "Your Mac sent an answer Sanctum doesn't understand. Update Harbor on your Mac."
        case .keychain:
            return "Sanctum couldn't save the pairing in the Keychain."
        case .io(let message):
            return message
        }
    }
}

// MARK: - Pairing

/// What a `sanctum-harbor://pair?…` link carries.
struct HarborPairing: Equatable, Sendable {
    /// IP address or host name, without brackets.
    var host: String
    var port: Int
    /// base64url token: the HMAC key for request signatures. Never sent.
    var token: String
    var name: String?
    /// Optional mirror id (proposed protocol addition `vault=`), used by Restore from Mac.
    var vaultHint: String?
    /// The link carried `lan=1` (`harbor pair --allow-lan`) and the host is a private LAN address, not a
    /// tailnet one. Only then does the client talk to a LAN address; the Mac Mirror screen shows a warning.
    var allowsLAN = false

    static let defaultPort = 7878

    /// "host:port", with brackets for IPv6 — the value stored in UserDefaults `harbor.host`.
    var hostAndPort: String {
        host.contains(":") ? "[\(host)]:\(port)" : "\(host):\(port)"
    }

    var baseURL: URL? { URL(string: "http://\(hostAndPort)") }

    /// Parses a pairing link. Accepts the bare link or a pasted line that contains it.
    static func parse(_ text: String) -> HarborPairing? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let start = trimmed.range(of: "sanctum-harbor://", options: [.caseInsensitive]) else { return nil }
        let tail = trimmed[start.lowerBound...]
        let linkText = String(tail.prefix { !$0.isWhitespace && $0 != "\"" && $0 != "'" && $0 != "<" && $0 != ">" })
        guard let components = URLComponents(string: linkText),
              components.scheme?.lowercased() == "sanctum-harbor",
              components.host?.lowercased() == "pair" else { return nil }

        var values: [String: String] = [:]
        for item in components.queryItems ?? [] {
            guard let value = item.value, values[item.name.lowercased()] == nil else { continue }
            values[item.name.lowercased()] = value
        }
        let lan = values["lan"] == "1"
        guard let hostField = values["host"], let endpoint = parseEndpoint(hostField, allowLAN: lan),
              let token = values["token"], isValidToken(token) else { return nil }

        var name = values["name"]?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let current = name {
            name = current.isEmpty ? nil : String(current.prefix(64))
        }
        let vault = values["vault"].flatMap(HarborVaultID.normalized)
        return HarborPairing(host: endpoint.host, port: endpoint.port, token: token, name: name, vaultHint: vault,
                             allowsLAN: lan && !isTailnetHost(endpoint.host))
    }

    /// "100.101.102.103:7878", "mac.tail1234.ts.net", "[fd7a:115c:a1e0::1]:7878". LAN addresses only with
    /// `allowLAN` (a link that carried `lan=1`).
    static func parseEndpoint(_ raw: String, allowLAN: Bool = false) -> (host: String, port: Int)? {
        let text = raw.trimmingCharacters(in: .whitespaces)
        guard !text.isEmpty, text.count <= 255 else { return nil }
        var host: String
        var portText: String?
        if text.hasPrefix("[") {
            guard let close = text.firstIndex(of: "]") else { return nil }
            host = String(text[text.index(after: text.startIndex) ..< close])
            let rest = text[text.index(after: close)...]
            if !rest.isEmpty {
                guard rest.hasPrefix(":") else { return nil }
                portText = String(rest.dropFirst())
            }
            guard host.contains(":"), host.allSatisfy({ $0.isHexDigit || $0 == ":" || $0 == "." }) else { return nil }
        } else {
            let parts = text.split(separator: ":", omittingEmptySubsequences: false)
            guard parts.count <= 2 else { return nil }
            host = String(parts[0])
            if parts.count == 2 { portText = String(parts[1]) }
            let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-")
            guard !host.isEmpty, host.unicodeScalars.allSatisfy({ allowed.contains($0) }),
                  !host.hasPrefix("."), !host.hasPrefix("-") else { return nil }
        }
        host = host.lowercased()
        // Harbor lives on the tailnet. Manifests, uploads and night-shift photos go over plain HTTP (inside
        // WireGuard), so a link that points anywhere else is refused here, not left to ATS. A LAN address
        // only with `lan=1`, which `harbor pair` writes only when run with `--allow-lan`.
        guard isAllowedHost(host, allowLAN: allowLAN) else { return nil }
        var port = defaultPort
        if let portText {
            guard let value = Int(portText), (1 ... 65_535).contains(value) else { return nil }
            port = value
        }
        return (host: host, port: port)
    }

    /// Hosts the client talks to (lowercase, no brackets). By default the tailnet only:
    /// - IPv4 in 100.64.0.0/10 and IPv6 in fd7a:115c:a1e0::/48 (Tailscale's ranges);
    /// - a MagicDNS machine name, `<machine>.<tailnet>.ts.net`.
    /// With `allowLAN` (a `lan=1` link) also private address literals: 10/8, 172.16/12, 192.168/16,
    /// 169.254/16, 127/8, fc00::/7, fe80::/10 and ::1. Never `.local` or single-label names, which anyone on the
    /// same network can answer for.
    static func isAllowedHost(_ host: String, allowLAN: Bool = false) -> Bool {
        if isTailnetHost(host) { return true }
        guard allowLAN else { return false }
        if host.contains(":") {
            guard let bytes = ipv6Bytes(host) else { return false }
            if bytes[0] & 0xFE == 0xFC { return true }                        // fc00::/7 (unique local)
            if bytes[0] == 0xFE && bytes[1] & 0xC0 == 0x80 { return true }    // fe80::/10 (link local)
            return bytes[0 ..< 15].allSatisfy { $0 == 0 } && bytes[15] == 1   // ::1
        }
        guard let octets = ipv4Octets(host) else { return false }
        switch (octets[0], octets[1]) {
        case (10, _): return true
        case (172, 16 ... 31): return true
        case (192, 168): return true
        case (169, 254): return true            // link local
        case (127, _): return true
        default: return false
        }
    }

    /// A Tailscale address or MagicDNS machine name (lowercase, no brackets). Matches Harbor's
    /// `PairingLink.isTailnetHost`.
    static func isTailnetHost(_ host: String) -> Bool {
        if host.contains(":") {
            guard let bytes = ipv6Bytes(host) else { return false }
            return bytes[0 ..< 6] == [0xFD, 0x7A, 0x11, 0x5C, 0xA1, 0xE0]       // fd7a:115c:a1e0::/48
        }
        if let octets = ipv4Octets(host) {
            return octets[0] == 100 && (64 ... 127).contains(octets[1])        // 100.64.0.0/10
        }
        let labels = host.split(separator: ".", omittingEmptySubsequences: false)
        let allowed = Set("abcdefghijklmnopqrstuvwxyz0123456789-")
        return labels.count >= 4 && host.hasSuffix(".ts.net")
            && labels.allSatisfy { !$0.isEmpty && $0.count <= 63 && $0.allSatisfy(allowed.contains) }
    }

    /// The four octets of a dotted-quad IPv4 literal (no leading zeros), or nil for anything else.
    private static func ipv4Octets(_ host: String) -> [Int]? {
        let labels = host.split(separator: ".", omittingEmptySubsequences: false)
        guard labels.count == 4,
              labels.allSatisfy({ label in !label.isEmpty && label.count <= 3 && label.allSatisfy { $0.isASCII && $0.isNumber } }),
              labels.allSatisfy({ $0.count == 1 || !$0.hasPrefix("0") }) else { return nil }
        let octets = labels.compactMap { Int($0) }
        guard octets.count == 4, octets.allSatisfy({ (0 ... 255).contains($0) }) else { return nil }
        return octets
    }

    /// The 16 bytes of an IPv6 literal (no zone, no brackets), or nil.
    private static func ipv6Bytes(_ text: String) -> [UInt8]? {
        var address = in6_addr()
        let parsed = text.withCString { inet_pton(AF_INET6, $0, &address) }
        guard parsed == 1 else { return nil }
        return withUnsafeBytes(of: &address) { Array($0) }
    }

    /// base64url (padding optional), at least 16 bytes of entropy.
    static func isValidToken(_ token: String) -> Bool {
        guard (22 ... 256).contains(token.count) else { return false }
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_=")
        guard token.unicodeScalars.allSatisfy({ allowed.contains($0) }) else { return false }
        var base64 = token.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        base64 = base64.trimmingCharacters(in: CharacterSet(charactersIn: "="))
        while base64.count % 4 != 0 { base64.append("=") }
        guard let bytes = Data(base64Encoded: base64) else { return false }
        return bytes.count >= 16
    }
}

/// Where the pairing lives: host and name in UserDefaults, token in the Keychain.
enum HarborSettings {
    static let hostKey = "harbor.host"
    static let nameKey = "harbor.name"
    /// Set only when the pairing came from a `lan=1` link with a LAN host.
    static let lanKey = "harbor.lan"

    static func load(defaults: UserDefaults = .standard) -> HarborPairing? {
        let allowsLAN = defaults.bool(forKey: lanKey)
        guard let stored = defaults.string(forKey: hostKey),
              let endpoint = HarborPairing.parseEndpoint(stored, allowLAN: allowsLAN),
              let token = HarborKeychain.readToken() else { return nil }
        return HarborPairing(host: endpoint.host, port: endpoint.port, token: token,
                             name: defaults.string(forKey: nameKey), vaultHint: nil,
                             allowsLAN: allowsLAN && !HarborPairing.isTailnetHost(endpoint.host))
    }

    static var isPaired: Bool { load() != nil }

    static func save(_ pairing: HarborPairing, displayName: String? = nil, defaults: UserDefaults = .standard) throws {
        try HarborKeychain.writeToken(pairing.token)
        defaults.set(pairing.hostAndPort, forKey: hostKey)
        if pairing.allowsLAN {
            defaults.set(true, forKey: lanKey)
        } else {
            defaults.removeObject(forKey: lanKey)
        }
        if let name = displayName ?? pairing.name {
            defaults.set(name, forKey: nameKey)
        } else {
            defaults.removeObject(forKey: nameKey)
        }
    }

    static func clear(defaults: UserDefaults = .standard) {
        HarborKeychain.deleteToken()
        defaults.removeObject(forKey: hostKey)
        defaults.removeObject(forKey: nameKey)
        defaults.removeObject(forKey: lanKey)
    }
}

/// Tiny dedicated Keychain helper (service `app.sanctum.harbor`, account `token`,
/// AfterFirstUnlockThisDeviceOnly so the night-time background mirror can read it).
enum HarborKeychain {
    static let service = "app.sanctum.harbor"
    static let account = "token"

    private static func baseQuery() -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: service,
         kSecAttrAccount as String: account]
    }

    static func readToken() -> String? {
        var query = baseQuery()
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func writeToken(_ token: String) throws {
        let data = Data(token.utf8)
        let attributes: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        let updateStatus = SecItemUpdate(baseQuery() as CFDictionary, attributes as CFDictionary)
        if updateStatus == errSecSuccess { return }
        guard updateStatus == errSecItemNotFound else { throw HarborError.keychain(updateStatus) }
        var add = baseQuery()
        add.merge(attributes) { _, new in new }
        let addStatus = SecItemAdd(add as CFDictionary, nil)
        guard addStatus == errSecSuccess else { throw HarborError.keychain(addStatus) }
    }

    static func deleteToken() {
        SecItemDelete(baseQuery() as CFDictionary)
    }
}

/// The per-slot mirror id: a lowercase UUID created once and kept in UserDefaults `mirror.vaultID.<slot>`.
enum HarborVaultID {
    static func key(for slot: VaultSlot) -> String { "mirror.vaultID.\(slot.rawValue)" }

    static func existing(for slot: VaultSlot, defaults: UserDefaults = .standard) -> String? {
        defaults.string(forKey: key(for: slot)).flatMap(normalized)
    }

    static func ensure(for slot: VaultSlot, defaults: UserDefaults = .standard) -> String {
        if let id = existing(for: slot, defaults: defaults) { return id }
        let id = UUID().uuidString.lowercased()
        defaults.set(id, forKey: key(for: slot))
        return id
    }

    static func set(_ id: String, for slot: VaultSlot, defaults: UserDefaults = .standard) {
        guard let id = normalized(id) else { return }
        defaults.set(id, forKey: key(for: slot))
    }

    /// Erase everything: forgets every slot's mirror id, so a new vault never mirrors under the old one.
    static func clearAll(defaults: UserDefaults = .standard) {
        for slot in VaultSlot.allCases { defaults.removeObject(forKey: key(for: slot)) }
    }

    /// A UUID in canonical lowercase form, or nil.
    static func normalized(_ raw: String) -> String? {
        UUID(uuidString: raw.trimmingCharacters(in: .whitespacesAndNewlines))?.uuidString.lowercased()
    }
}

/// Path rules from the protocol: `[A-Za-z0-9._/-]`, no empty or `..` segment, at most 200 characters.
enum HarborPath {
    private static let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._/-")
    private static let segmentAllowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-")

    static func isValid(_ path: String) -> Bool {
        guard !path.isEmpty, path.count <= 200,
              path.unicodeScalars.allSatisfy({ allowed.contains($0) }) else { return false }
        let segments = path.split(separator: "/", omittingEmptySubsequences: false)
        return segments.allSatisfy { !$0.isEmpty && $0 != ".." && $0 != "." }
    }

    /// Each segment percent-encoded (a no-op for valid paths, but never trust that).
    static func encoded(_ path: String) -> String? {
        guard isValid(path) else { return nil }
        let parts = path.split(separator: "/").map { String($0).addingPercentEncoding(withAllowedCharacters: segmentAllowed) }
        guard parts.allSatisfy({ $0 != nil }) else { return nil }
        return parts.compactMap { $0 }.joined(separator: "/")
    }
}

/// Streaming SHA-256 so multi-gigabyte files never load into memory. Call off the main actor.
enum HarborHash {
    static func sha256Hex(ofFileAt url: URL) throws -> String {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        var hasher = SHA256()
        while true {
            let chunk: Data? = try autoreleasepool { try handle.read(upToCount: 1 << 20) }
            guard let chunk, !chunk.isEmpty else { break }
            hasher.update(data: chunk)
        }
        return hex(hasher.finalize())
    }

    static func sha256Hex(of data: Data) -> String {
        hex(SHA256.hash(data: data))
    }

    private static func hex(_ digest: SHA256.Digest) -> String {
        digest.map { String(format: "%02x", $0) }.joined()
    }
}

// MARK: - Request signatures

/// Signs Harbor requests (docs/HARBOR_PROTOCOL.md, "Request signatures"). The pairing token is the HMAC key and
/// never leaves the phone. Each request carries:
/// - `X-Harbor-Date`: unix seconds;
/// - `X-Harbor-Content-SHA256`: lowercase hex SHA-256 of the body (of nothing, for a request without one);
/// - `X-Harbor-Sig`: lowercase hex HMAC-SHA256(token, "METHOD\npath\ndate\nbody-sha256").
/// `path` is the request path exactly as sent (percent-encoded, no query). Harbor refuses a date more than 120 s
/// off its clock, a wrong signature, and a (date, signature) pair it has seen in the last five minutes.
enum HarborSigner {
    static let dateHeader = "X-Harbor-Date"
    static let signatureHeader = "X-Harbor-Sig"
    static let contentHashHeader = "X-Harbor-Content-SHA256"
    static let errorHeader = "X-Harbor-Error"
    static let emptyBodySHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"

    static func canonicalString(method: String, path: String, date: String, bodySHA256: String) -> String {
        "\(method.uppercased())\n\(path)\n\(date)\n\(bodySHA256.lowercased())"
    }

    static func signature(token: String, method: String, path: String, date: String, bodySHA256: String) -> String {
        let key = SymmetricKey(data: Data(token.utf8))
        let message = Data(canonicalString(method: method, path: path, date: date, bodySHA256: bodySHA256).utf8)
        return HMAC<SHA256>.authenticationCode(for: message, using: key).map { String(format: "%02x", $0) }.joined()
    }

    /// The request with fresh signature headers. The body hash is the one already declared on the request
    /// (`X-Harbor-Content-SHA256`), else `bodySHA256`, else the empty-body hash. Two identical requests in one
    /// second would sign alike and the second would look like a replay, so the ledger moves a repeat to the
    /// next free second (well inside the allowed skew).
    static func signed(_ request: URLRequest, token: String, bodySHA256: String? = nil, now: Date = Date(),
                       ledger: HarborSignatureLedger = .shared) -> URLRequest {
        var request = request
        let method = (request.httpMethod ?? "GET").uppercased()
        let path = request.url.map { $0.path(percentEncoded: true) }.flatMap { $0.isEmpty ? nil : $0 } ?? "/"
        let body = (request.value(forHTTPHeaderField: contentHashHeader) ?? bodySHA256 ?? emptyBodySHA256).lowercased()
        let nowSeconds = Int64(now.timeIntervalSince1970.rounded(.down))
        var seconds = nowSeconds
        var signature = self.signature(token: token, method: method, path: path, date: String(seconds), bodySHA256: body)
        while !ledger.claim(date: seconds, signature: signature, now: nowSeconds), seconds < nowSeconds + 60 {
            seconds += 1
            signature = self.signature(token: token, method: method, path: path, date: String(seconds), bodySHA256: body)
        }
        request.setValue(String(seconds), forHTTPHeaderField: dateHeader)
        request.setValue(body, forHTTPHeaderField: contentHashHeader)
        request.setValue(signature, forHTTPHeaderField: signatureHeader)
        request.setValue(nil, forHTTPHeaderField: "Authorization")
        return request
    }
}

/// The (date, signature) pairs this app sent in the last five minutes, so it never sends the same pair twice.
final class HarborSignatureLedger: @unchecked Sendable {
    // @unchecked: all state is behind `lock`.
    static let shared = HarborSignatureLedger()

    private let lock = NSLock()
    private var sent: [String: Int64] = [:]
    private let window: Int64 = 300
    private let limit = 10_000

    /// True (and remembered) when this pair hasn't been sent yet.
    func claim(date: Int64, signature: String, now: Int64) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if sent.count >= 512 { sent = sent.filter { $0.value >= now - window } }
        if sent.count >= limit { sent.removeAll() }   // Harbor's replay answer then triggers one re-sign.
        let key = "\(date):\(signature)"
        guard sent[key] == nil else { return false }
        sent[key] = date
        return true
    }
}

// MARK: - Wire models

struct HarborHello: Decodable, Sendable, Equatable {
    var name: String
    var version: String
    var freeBytes: Int64?
    var drawThings: Bool
    var drawThingsURL: String?

    private enum CodingKeys: String, CodingKey { case name, version, freeBytes, drawThings, drawThingsURL }

    init(name: String, version: String, freeBytes: Int64?, drawThings: Bool, drawThingsURL: String?) {
        self.name = name
        self.version = version
        self.freeBytes = freeBytes
        self.drawThings = drawThings
        self.drawThingsURL = drawThingsURL
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        name = (try? container.decodeIfPresent(String.self, forKey: .name)) ?? "Mac"
        version = (try? container.decodeIfPresent(String.self, forKey: .version)) ?? "?"
        freeBytes = try? container.decodeIfPresent(Int64.self, forKey: .freeBytes)
        drawThings = (try? container.decodeIfPresent(Bool.self, forKey: .drawThings)) ?? false
        drawThingsURL = try? container.decodeIfPresent(String.self, forKey: .drawThingsURL)
    }
}

struct HarborFileEntry: Codable, Sendable, Equatable {
    var path: String
    var size: Int64
    var sha256: String
}

private struct HarborManifest: Decodable {
    var files: [HarborFileEntry]
}

struct HarborInboxItem: Codable, Sendable, Equatable {
    var name: String
    var size: Int64
    var createdAt: String?

    /// `<uuid>.snx` only — the name goes into a URL path.
    var isValidName: Bool {
        guard name.hasSuffix(".snx") else { return false }
        return UUID(uuidString: String(name.dropLast(4))) != nil
    }
}

private struct HarborInboxList: Decodable {
    var items: [HarborInboxItem]
}

/// Proposed addition: `GET /v1/vaults` → `{"vaults":[{"id":"…","files":12,"bytes":123,"updatedAt":"…"}]}`.
struct HarborVaultSummary: Decodable, Sendable, Equatable, Identifiable {
    var id: String
    var files: Int?
    var bytes: Int64?
    var updatedAt: String?

    var updatedDate: Date? { updatedAt.flatMap(InboxWire.date(fromISO8601:)) }
}

private struct HarborVaultList: Decodable {
    var vaults: [HarborVaultSummary]
}

struct HarborJobStyle: Codable, Sendable, Equatable {
    var prompt: String
    var negativePrompt: String
    var strength: Double
    var steps: Int
    var guidance: Double
    var seed: Int = -1
    var model: String = ""
}

struct HarborJobItem: Codable, Sendable, Equatable {
    var id: UUID
    var jpegBase64: String

    private enum CodingKeys: String, CodingKey { case id, jpegBase64 }

    init(id: UUID, jpegBase64: String) {
        self.id = id
        self.jpegBase64 = jpegBase64
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let raw = try container.decode(String.self, forKey: .id)
        guard let id = UUID(uuidString: raw) else {
            throw DecodingError.dataCorruptedError(forKey: .id, in: container, debugDescription: "Bad UUID")
        }
        self.id = id
        jpegBase64 = try container.decode(String.self, forKey: .jpegBase64)
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(id.uuidString.lowercased(), forKey: .id)
        try container.encode(jpegBase64, forKey: .jpegBase64)
    }
}

struct HarborJobRequest: Encodable, Sendable {
    /// Chosen here (lowercase UUID) so that resending the job after a lost response is safe: Harbor returns the
    /// existing job for a repeated id instead of queueing a second one.
    var jobID: String = UUID().uuidString.lowercased()
    var vault: String
    /// base64 of the raw 32-byte X25519 inbox public key.
    var recipientPublicKey: String
    var style: HarborJobStyle
    var items: [HarborJobItem]
}

private struct HarborJobCreated: Decodable {
    var jobID: String
}

struct HarborJobStatus: Decodable, Sendable, Equatable {
    enum Phase: String, Decodable, Sendable {
        case queued, running, done, failed, cancelled, unknown
    }
    var status: Phase
    var done: Int
    var total: Int
    var message: String?

    private enum CodingKeys: String, CodingKey { case status, done, total, message }

    init(status: Phase, done: Int, total: Int, message: String?) {
        self.status = status
        self.done = done
        self.total = total
        self.message = message
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let raw = try? container.decodeIfPresent(String.self, forKey: .status)
        status = raw.flatMap(Phase.init(rawValue:)) ?? .unknown
        done = (try? container.decodeIfPresent(Int.self, forKey: .done)) ?? 0
        total = (try? container.decodeIfPresent(Int.self, forKey: .total)) ?? 0
        message = try? container.decodeIfPresent(String.self, forKey: .message)
    }

    var isFinished: Bool { status == .done || status == .failed || status == .cancelled }
}

// MARK: - Client

/// Stateless HTTP client for one paired Mac. Safe to use from any task.
final class HarborClient: @unchecked Sendable {
    // @unchecked: every stored property is immutable and URLSession is thread-safe.
    let pairing: HarborPairing
    private let baseURL: URL
    private let session: URLSession

    private static let maxUploadBytes: Int64 = 8 * 1024 * 1024 * 1024

    /// `bulk` sessions skip Low Data Mode networks (mirror and restore); others don't.
    init(pairing: HarborPairing, bulk: Bool = false) throws {
        // Every pairing passes here, however it was made or restored: never send the token off the tailnet.
        guard HarborPairing.isAllowedHost(pairing.host.lowercased(), allowLAN: pairing.allowsLAN),
              let baseURL = pairing.baseURL else { throw HarborError.invalidLink }
        self.pairing = pairing
        self.baseURL = baseURL
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 30           // idle time between packets
        configuration.timeoutIntervalForResource = 6 * 60 * 60  // a whole multi-gigabyte upload
        configuration.waitsForConnectivity = false
        configuration.httpMaximumConnectionsPerHost = 4
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        if bulk { configuration.allowsConstrainedNetworkAccess = false }
        self.session = URLSession(configuration: configuration)
    }

    /// A client for the stored pairing, or nil when not paired.
    static func paired(bulk: Bool = false) -> HarborClient? {
        guard let pairing = HarborSettings.load() else { return nil }
        return try? HarborClient(pairing: pairing, bulk: bulk)
    }

    deinit {
        session.finishTasksAndInvalidate()
    }

    // MARK: Endpoints

    func hello() async throws -> HarborHello {
        let request = try makeRequest("GET", "/v1/hello", timeout: 8)
        return try decode(HarborHello.self, from: try await send(request))
    }

    func manifest(vault: String) async throws -> [HarborFileEntry] {
        let vaultID = try vaultSegment(vault)
        let request = try makeRequest("GET", "/v1/vaults/\(vaultID)/manifest", timeout: 60)
        return try decode(HarborManifest.self, from: try await send(request)).files
    }

    /// Proposed endpoint; nil when this Harbor doesn't offer it.
    func listVaults() async throws -> [HarborVaultSummary]? {
        let request = try makeRequest("GET", "/v1/vaults", timeout: 15)
        do {
            return try decode(HarborVaultList.self, from: try await send(request)).vaults
        } catch HarborError.notFound {
            return nil
        } catch HarborError.server(let status) where status == 405 || status == 501 {
            return nil
        }
    }

    /// Streams the file from disk. Computes the SHA-256 by streaming when `sha256` is nil.
    func upload(fileAt url: URL, path: String, vault: String, sha256: String? = nil) async throws {
        guard let encodedPath = HarborPath.encoded(path) else { throw HarborError.invalidPath }
        let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize).map { Int64($0) } ?? 0
        guard size <= Self.maxUploadBytes else { throw HarborError.tooLarge }
        let digest: String
        if let sha256 {
            digest = sha256
        } else {
            digest = try await Task.detached(priority: .utility) { try HarborHash.sha256Hex(ofFileAt: url) }.value
        }
        try Task.checkCancellation()
        let vaultID = try vaultSegment(vault)
        let hash = digest.lowercased()
        // The signature covers the hash, and Harbor checks the body against it as it arrives.
        var request = try makeRequest("PUT", "/v1/vaults/\(vaultID)/files/\(encodedPath)", timeout: 60, bodySHA256: hash)
        request.setValue(hash, forHTTPHeaderField: "X-Sanctum-SHA256")
        request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        let (data, response) = try await exchange(request) { try await self.session.upload(for: $0, fromFile: url) }
        _ = try check(response, data: data)
    }

    /// Downloads into `destination` (replacing it), verifying `X-Sanctum-SHA256` and `expectedSHA256`.
    func download(path: String, vault: String, to destination: URL, expectedSHA256: String? = nil) async throws {
        guard let encodedPath = HarborPath.encoded(path) else { throw HarborError.invalidPath }
        let vaultID = try vaultSegment(vault)
        let request = try makeRequest("GET", "/v1/vaults/\(vaultID)/files/\(encodedPath)", timeout: 60)
        let (temporary, response) = try await exchange(request, discard: { (file: URL) in _ = try? FileManager.default.removeItem(at: file) }) {
            try await self.session.download(for: $0)
        }
        defer { try? FileManager.default.removeItem(at: temporary) }
        _ = try check(response, data: nil)

        let advertised = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "X-Sanctum-SHA256")?.lowercased()
        try await Task.detached(priority: .utility) {
            let fileManager = FileManager.default
            let actual = try HarborHash.sha256Hex(ofFileAt: temporary)
            if let advertised, advertised != actual { throw HarborError.hashMismatch }
            if let expectedSHA256, expectedSHA256.lowercased() != actual { throw HarborError.hashMismatch }
            do {
                try fileManager.createDirectory(at: destination.deletingLastPathComponent(),
                                                withIntermediateDirectories: true)
                if fileManager.fileExists(atPath: destination.path) {
                    try fileManager.removeItem(at: destination)
                }
                try fileManager.moveItem(at: temporary, to: destination)
            } catch {
                throw HarborError.io("Couldn't save a file from your Mac.")
            }
        }.value
    }

    func delete(path: String, vault: String) async throws {
        guard let encodedPath = HarborPath.encoded(path) else { throw HarborError.invalidPath }
        let vaultID = try vaultSegment(vault)
        let request = try makeRequest("DELETE", "/v1/vaults/\(vaultID)/files/\(encodedPath)", timeout: 30)
        do {
            _ = try await send(request)
        } catch HarborError.notFound {
            // Already gone is what we wanted.
        }
    }

    func submitJob(_ job: HarborJobRequest) async throws -> String {
        let body = try JSONEncoder().encode(job)
        var request = try makeRequest("POST", "/v1/jobs", timeout: 120, bodySHA256: HarborHash.sha256Hex(of: body))
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        // Idempotent because the job carries its own id, so a replay refusal may be re-signed and resent.
        let (data, response) = try await exchange(request, idempotent: true) {
            try await self.session.upload(for: $0, from: body)
        }
        let created = try decode(HarborJobCreated.self, from: try check(response, data: data))
        guard UUID(uuidString: created.jobID) != nil else { throw HarborError.badResponse }
        return created.jobID
    }

    func jobStatus(_ jobID: String) async throws -> HarborJobStatus {
        let jobPath = try jobSegment(jobID)
        let request = try makeRequest("GET", "/v1/jobs/\(jobPath)", timeout: 15)
        return try decode(HarborJobStatus.self, from: try await send(request))
    }

    func cancelJob(_ jobID: String) async throws {
        let jobPath = try jobSegment(jobID)
        let request = try makeRequest("DELETE", "/v1/jobs/\(jobPath)", timeout: 15)
        do {
            _ = try await send(request)
        } catch HarborError.notFound {
            // Finished or forgotten (Harbor keeps jobs in memory only).
        }
    }

    func inbox(vault: String) async throws -> [HarborInboxItem] {
        let vaultID = try vaultSegment(vault)
        let request = try makeRequest("GET", "/v1/inbox/\(vaultID)", timeout: 30)
        return try decode(HarborInboxList.self, from: try await send(request)).items.filter(\.isValidName)
    }

    func inboxItem(vault: String, name: String) async throws -> Data {
        guard HarborInboxItem(name: name, size: 0, createdAt: nil).isValidName else { throw HarborError.invalidPath }
        let vaultID = try vaultSegment(vault)
        let request = try makeRequest("GET", "/v1/inbox/\(vaultID)/\(name)", timeout: 60)
        let data = try await send(request)
        guard data.count <= InboxSeal.maxPayloadBytes + InboxWire.maxHeaderBytes + 64 else { throw HarborError.tooLarge }
        return data
    }

    func deleteInboxItem(vault: String, name: String) async throws {
        guard HarborInboxItem(name: name, size: 0, createdAt: nil).isValidName else { throw HarborError.invalidPath }
        let vaultID = try vaultSegment(vault)
        let request = try makeRequest("DELETE", "/v1/inbox/\(vaultID)/\(name)", timeout: 30)
        do {
            _ = try await send(request)
        } catch HarborError.notFound {
            // Already removed.
        }
    }

    // MARK: Plumbing

    private func vaultSegment(_ vault: String) throws -> String {
        guard let id = HarborVaultID.normalized(vault) else { throw HarborError.invalidPath }
        return id
    }

    private func jobSegment(_ jobID: String) throws -> String {
        guard let id = UUID(uuidString: jobID) else { throw HarborError.invalidPath }
        return id.uuidString.lowercased()
    }

    /// A signed request. `bodySHA256` is the hash of the body that will be sent (none: an empty body).
    private func makeRequest(_ method: String, _ path: String, timeout: TimeInterval,
                             bodySHA256: String = HarborSigner.emptyBodySHA256) throws -> URLRequest {
        guard let url = URL(string: baseURL.absoluteString + path) else { throw HarborError.invalidPath }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        return HarborSigner.signed(request, token: pairing.token, bodySHA256: bodySHA256)
    }

    private func send(_ request: URLRequest) async throws -> Data {
        let (data, response) = try await exchange(request) { try await self.session.data(for: $0) }
        return try check(response, data: data)
    }

    /// Runs a signed request. When Harbor says it has already seen this signature (URLSession can resend a
    /// request on its own after a dropped connection), signs it afresh and tries once more.
    private func exchange<T>(_ request: URLRequest, idempotent: Bool? = nil, discard: (T) -> Void = { _ in },
                             _ run: (URLRequest) async throws -> (T, URLResponse)) async throws -> (T, URLResponse) {
        let first = try await perform { try await run(request) }
        guard Self.isReplayRefusal(first.1) else { return first }
        // A replay refusal means Harbor already received this exact request. Re-sending is only safe when the
        // request is idempotent: GET/PUT/DELETE, or a job that carries its own id. Otherwise surface the refusal.
        guard idempotent ?? Self.isIdempotent(request) else { return first }
        discard(first.0)
        try Task.checkCancellation()
        let again = HarborSigner.signed(request, token: pairing.token)
        return try await perform { try await run(again) }
    }

    private static func isIdempotent(_ request: URLRequest) -> Bool {
        ["GET", "HEAD", "PUT", "DELETE"].contains((request.httpMethod ?? "GET").uppercased())
    }

    private static func isReplayRefusal(_ response: URLResponse) -> Bool {
        guard let http = response as? HTTPURLResponse, http.statusCode == 401 else { return false }
        return http.value(forHTTPHeaderField: HarborSigner.errorHeader)?.lowercased() == "replay"
    }

    /// Maps transport errors to `HarborError`; cancellation surfaces as `CancellationError`.
    private func perform<T>(_ body: () async throws -> T) async throws -> T {
        do {
            return try await body()
        } catch let error as URLError {
            harborLogger.notice("Harbor request failed: \(error.code.rawValue, privacy: .public)")
            switch error.code {
            case .cancelled: throw CancellationError()
            case .timedOut: throw HarborError.timedOut
            case .cannotConnectToHost, .cannotFindHost, .notConnectedToInternet, .networkConnectionLost,
                 .dnsLookupFailed, .internationalRoamingOff, .dataNotAllowed, .secureConnectionFailed,
                 .appTransportSecurityRequiresSecureConnection:
                throw HarborError.unreachable
            case .fileDoesNotExist, .noPermissionsToReadFile, .cannotOpenFile:
                throw HarborError.io("Sanctum couldn't read a vault file. Unlock your iPhone and try again.")
            default:
                throw HarborError.unreachable
            }
        }
    }

    private func check(_ response: URLResponse, data: Data?) throws -> Data {
        guard let http = response as? HTTPURLResponse else { throw HarborError.badResponse }
        switch http.statusCode {
        case 200 ..< 300: return data ?? Data()
        case 401:
            let reason = http.value(forHTTPHeaderField: HarborSigner.errorHeader)?.lowercased()
            if reason == "clock" { throw HarborError.clockSkew }
            if reason == "replay" { throw HarborError.alreadySent }
            let scheme = http.value(forHTTPHeaderField: "WWW-Authenticate")?.lowercased() ?? ""
            // A Harbor from before signed requests asks for Bearer: it needs updating, not re-pairing.
            if reason == nil, scheme.hasPrefix("bearer") { throw HarborError.badResponse }
            throw HarborError.unauthorized
        case 403: throw HarborError.offTailnet
        case 404: throw HarborError.notFound
        case 413: throw HarborError.tooLarge
        case 422: throw HarborError.hashMismatch
        default: throw HarborError.server(status: http.statusCode)
        }
    }

    private func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        do {
            return try JSONDecoder().decode(type, from: data)
        } catch {
            throw HarborError.badResponse
        }
    }
}
