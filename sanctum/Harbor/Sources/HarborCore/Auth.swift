import Foundation
import CryptoKit

/// Pairing tokens: 32 random bytes, base64url without padding (43 characters).
public enum PairingToken {
    public static let byteCount = 32

    public static func generate() -> String {
        let key = SymmetricKey(size: .bits256)
        let bytes = key.withUnsafeBytes { Data($0) }
        return Base64URL.encode(bytes)
    }

    public static func isWellFormed(_ token: String) -> Bool {
        Base64URL.decode(token)?.count == byteCount
    }

    /// A short, non-reversible label for showing which token is active ("a1b2c3d4").
    public static func fingerprint(_ token: String) -> String {
        String(Hex.encode(SHA256.hash(data: Data(token.utf8))).prefix(8))
    }
}

public enum ConstantTime {
    /// Compares two byte strings without an early exit. Lengths are compared too (unequal → false).
    public static func equals<A: Collection, B: Collection>(_ a: A, _ b: B) -> Bool
    where A.Element == UInt8, B.Element == UInt8 {
        let left = Array(a), right = Array(b)
        var difference: UInt8 = left.count == right.count ? 0 : 1
        let count = max(left.count, right.count)
        for index in 0..<count {
            let x = index < left.count ? left[index] : 0
            let y = index < right.count ? right[index] : 0
            difference |= x ^ y
        }
        return difference == 0
    }
}

/// Request signing (docs/HARBOR_PROTOCOL.md, "Request signatures"). The token itself never goes on the
/// wire: each request carries `X-Harbor-Date` (unix seconds) and
/// `X-Harbor-Sig = hex(HMAC-SHA256(key: UTF-8 of the token, "METHOD\nPATH\nDATE\nBODY-SHA256"))`, where PATH is
/// the request target without its query, exactly as sent (still percent-encoded), and BODY-SHA256 is the
/// lowercase hex SHA-256 of the body, declared in `X-Harbor-Content-SHA256` (the empty body's hash when
/// the header and the body are both absent).
public enum RequestSignature {
    public static let dateHeader = "X-Harbor-Date"
    public static let signatureHeader = "X-Harbor-Sig"
    public static let contentHashHeader = "X-Harbor-Content-SHA256"
    /// Why a request was refused, on every 401: `unpaired`, `missing`, `clock`, `signature` or `replay`.
    public static let errorHeader = "X-Harbor-Error"
    public static let authScheme = "Harbor-HMAC-SHA256"

    /// Requests dated further than this from Harbor's clock are refused.
    public static let maxClockSkew: TimeInterval = 120
    /// A (date, signature) pair is accepted once within this window.
    public static let replayWindow: TimeInterval = 300
    public static let emptyBodySHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"

    public static func canonicalString(method: String, path: String, date: String, bodySHA256: String) -> String {
        "\(method.uppercased())\n\(path)\n\(date)\n\(bodySHA256.lowercased())"
    }

    public static func signature(token: String, method: String, path: String, date: String, bodySHA256: String) -> String {
        let key = SymmetricKey(data: Data(token.utf8))
        let message = Data(canonicalString(method: method, path: path, date: date, bodySHA256: bodySHA256).utf8)
        return Hex.encode(HMAC<SHA256>.authenticationCode(for: message, using: key))
    }

    /// The three headers a client adds (used by `harbor status` and the tests; the phone has its own copy).
    public static func headers(token: String, method: String, path: String, bodySHA256: String = emptyBodySHA256,
                               now: Date = Date()) -> [(String, String)] {
        let date = String(Int64(now.timeIntervalSince1970.rounded(.down)))
        let body = bodySHA256.lowercased()
        return [(dateHeader, date),
                (contentHashHeader, body),
                (signatureHeader, signature(token: token, method: method, path: path, date: date, bodySHA256: body))]
    }
}

/// Checks request signatures and remembers accepted ones so a captured request can't be sent again.
public final class RequestVerifier: @unchecked Sendable {
    public enum Failure: Error, Equatable, Sendable {
        case unpaired, missing, clock, signature, replay

        /// The `X-Harbor-Error` value.
        public var code: String {
            switch self {
            case .unpaired: return "unpaired"
            case .missing: return "missing"
            case .clock: return "clock"
            case .signature: return "signature"
            case .replay: return "replay"
            }
        }

        public var message: String {
            switch self {
            case .unpaired: return "Harbor isn't paired yet. Run harbor pair on the Mac."
            case .missing: return "Unsigned request. Update Sanctum on your iPhone."
            case .clock: return "The iPhone's clock and the Mac's differ by more than two minutes"
            case .signature, .replay: return "Unauthorized"
            }
        }
    }

    public struct Verified: Equatable, Sendable {
        /// The body hash the signature covers (lowercase hex). A body that doesn't hash to it must be refused.
        public var bodySHA256: String
    }

    public let maxClockSkew: TimeInterval
    public let replayWindow: TimeInterval
    public let maxRemembered: Int
    private let clock: @Sendable () -> Date
    private let lock = NSLock()
    /// "date:signature" → when it was accepted.
    private var seen: [String: Date] = [:]

    public init(maxClockSkew: TimeInterval = RequestSignature.maxClockSkew,
                replayWindow: TimeInterval = RequestSignature.replayWindow,
                maxRemembered: Int = 100_000,
                clock: @escaping @Sendable () -> Date = { Date() }) {
        self.maxClockSkew = maxClockSkew
        self.replayWindow = replayWindow
        self.maxRemembered = maxRemembered
        self.clock = clock
    }

    public func verify(_ head: HTTPRequestHead, token: String?) -> Result<Verified, Failure> {
        guard let token, !token.isEmpty else { return .failure(.unpaired) }
        let headers = head.headers
        guard let dateText = headers[RequestSignature.dateHeader]?.trimmingCharacters(in: .whitespaces),
              let provided = headers[RequestSignature.signatureHeader]?.trimmingCharacters(in: .whitespaces) else {
            return .failure(.missing)
        }
        guard !dateText.isEmpty, dateText.count <= 12, dateText.utf8.allSatisfy({ $0 >= 48 && $0 <= 57 }),
              let seconds = Int64(dateText) else {
            return .failure(.signature)
        }
        let bodySHA256: String
        if let declared = headers[RequestSignature.contentHashHeader]?.trimmingCharacters(in: .whitespaces) {
            guard Hex.isSHA256(declared) else { return .failure(.signature) }
            bodySHA256 = declared.lowercased()
        } else if (head.contentLength ?? 0) == 0 {
            bodySHA256 = RequestSignature.emptyBodySHA256
        } else {
            return .failure(.signature)
        }

        let now = clock()
        guard abs(now.timeIntervalSince1970 - Double(seconds)) <= maxClockSkew else { return .failure(.clock) }

        let expected = RequestSignature.signature(token: token, method: head.method, path: head.path,
                                                  date: dateText, bodySHA256: bodySHA256)
        let normalized = provided.lowercased()
        // Hash both sides so the comparison is always 32 bytes and leaks nothing about the length.
        let a = SHA256.hash(data: Data(normalized.utf8))
        let b = SHA256.hash(data: Data(expected.utf8))
        guard ConstantTime.equals(Array(a), Array(b)) else { return .failure(.signature) }

        let key = "\(dateText):\(normalized)"
        lock.lock()
        defer { lock.unlock() }
        prune(now: now)
        // Full of signatures still inside the window: refuse rather than forget one that could be replayed.
        if seen[key] != nil || seen.count >= maxRemembered { return .failure(.replay) }
        seen[key] = now
        return .success(Verified(bodySHA256: bodySHA256))
    }

    var rememberedCount: Int {
        lock.lock()
        defer { lock.unlock() }
        return seen.count
    }

    /// Drops pairs accepted more than `replayWindow` ago. Their dates can no longer pass the clock check
    /// (the window is longer than twice the allowed skew), so forgetting them is safe.
    private func prune(now: Date) {
        if seen.count < 1024 && seen.count < maxRemembered { return }
        seen = seen.filter { now.timeIntervalSince($0.value) < replayWindow }
    }
}

/// Slows down token guessing: after `threshold` failed attempts within `window` seconds from one
/// address, every refusal to that address waits `delay` seconds. A correctly signed request is answered
/// at once and clears the address, because nobody can guess a signature.
public final class RateLimiter: @unchecked Sendable {
    public let threshold: Int
    public let window: TimeInterval
    public let delay: TimeInterval
    private let maxTrackedAddresses = 4096
    private let lock = NSLock()
    private var failures: [String: [Date]] = [:]

    public init(threshold: Int = 20, window: TimeInterval = 600, delay: TimeInterval = 10) {
        self.threshold = threshold
        self.window = window
        self.delay = delay
    }

    public func recordFailure(_ address: String, now: Date = Date()) {
        lock.lock()
        defer { lock.unlock() }
        var list = pruned(failures[address] ?? [], now: now)
        list.append(now)
        if list.count > threshold * 2 { list.removeFirst(list.count - threshold * 2) }
        failures[address] = list
        if failures.count > maxTrackedAddresses { pruneAll(now: now) }
    }

    public func clear(_ address: String) {
        lock.lock()
        defer { lock.unlock() }
        failures[address] = nil
    }

    public func isThrottled(_ address: String, now: Date = Date()) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard let list = failures[address] else { return false }
        let recent = pruned(list, now: now)
        failures[address] = recent.isEmpty ? nil : recent
        return recent.count >= threshold
    }

    public func failureCount(_ address: String, now: Date = Date()) -> Int {
        lock.lock()
        defer { lock.unlock() }
        return pruned(failures[address] ?? [], now: now).count
    }

    private func pruned(_ list: [Date], now: Date) -> [Date] {
        list.filter { now.timeIntervalSince($0) < window }
    }

    private func pruneAll(now: Date) {
        for (address, list) in failures {
            let recent = pruned(list, now: now)
            failures[address] = recent.isEmpty ? nil : recent
        }
        if failures.count > maxTrackedAddresses {
            // Still too many distinct addresses: drop the ones with the oldest last failure.
            let sorted = failures.sorted { ($0.value.last ?? .distantPast) < ($1.value.last ?? .distantPast) }
            for (address, _) in sorted.prefix(failures.count - maxTrackedAddresses) { failures[address] = nil }
        }
    }
}
