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

public enum TokenAuth {
    /// Extracts the token from an `Authorization: Bearer <token>` header value.
    public static func bearerToken(from header: String?) -> String? {
        guard let header else { return nil }
        let trimmed = header.trimmingCharacters(in: .whitespaces)
        let parts = trimmed.split(separator: " ", maxSplits: 1, omittingEmptySubsequences: true)
        guard parts.count == 2, parts[0].lowercased() == "bearer" else { return nil }
        let token = parts[1].trimmingCharacters(in: .whitespaces)
        return token.isEmpty ? nil : token
    }

    /// Constant-time check of the request's bearer token against the paired token. Both sides are
    /// hashed first so the comparison is always 32 bytes regardless of what the client sent.
    public static func verify(authorizationHeader: String?, expected: String?) -> Bool {
        guard let expected, !expected.isEmpty else { return false }
        let provided = bearerToken(from: authorizationHeader) ?? ""
        let a = SHA256.hash(data: Data(provided.utf8))
        let b = SHA256.hash(data: Data(expected.utf8))
        return ConstantTime.equals(Array(a), Array(b)) && !provided.isEmpty
    }
}

/// Slows down token guessing: after `threshold` failed attempts within `window` seconds from one
/// address, every answer to that address waits `delay` seconds.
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
