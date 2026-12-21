import Foundation

/// A vault's mirror id: a UUID the phone creates once per slot. Stored in its lowercase form.
public struct VaultID: Hashable, Sendable, CustomStringConvertible {
    public let rawValue: String

    public init?(_ string: String) {
        guard string.utf8.count == 36, let uuid = UUID(uuidString: string) else { return nil }
        rawValue = uuid.lowercasedString
    }

    public var description: String { rawValue }
}

/// A relative path inside the vault folder, e.g. `keys.json`, `index.snc`, `blobs/ab/<uuid>.<variant>.snc`.
///
/// Rules (docs/HARBOR_PROTOCOL.md): characters `[A-Za-z0-9._/-]` only, no empty segment, no `..`
/// segment (Harbor also refuses `.`), at most 200 characters. Absolute paths start with an empty
/// segment and are therefore refused too.
public struct MirrorPath: Hashable, Sendable, CustomStringConvertible {
    public static let maxLength = 200
    public let rawValue: String

    public init?(_ string: String) {
        guard MirrorPath.isValid(string) else { return nil }
        rawValue = string
    }

    public var description: String { rawValue }
    public var segments: [String] { rawValue.split(separator: "/").map(String.init) }

    public static func isValid(_ string: String) -> Bool {
        let bytes = Array(string.utf8)
        guard !bytes.isEmpty, bytes.count <= maxLength else { return false }
        for byte in bytes where !isAllowed(byte) { return false }
        for segment in string.split(separator: "/", omittingEmptySubsequences: false) {
            if segment.isEmpty || segment == "." || segment == ".." { return false }
        }
        return true
    }

    private static func isAllowed(_ c: UInt8) -> Bool {
        switch c {
        case UInt8(ascii: "A")...UInt8(ascii: "Z"), UInt8(ascii: "a")...UInt8(ascii: "z"),
             UInt8(ascii: "0")...UInt8(ascii: "9"),
             UInt8(ascii: "."), UInt8(ascii: "_"), UInt8(ascii: "/"), UInt8(ascii: "-"):
            return true
        default:
            return false
        }
    }
}

/// The name of a sealed result in a vault's inbox: `<lowercase uuid>.snx`.
public struct InboxName: Hashable, Sendable, CustomStringConvertible {
    public static let fileExtension = "snx"
    public let rawValue: String

    public init?(_ string: String) {
        let suffix = "." + InboxName.fileExtension
        guard string.hasSuffix(suffix) else { return nil }
        let stem = String(string.dropLast(suffix.count))
        guard stem.utf8.count == 36, let uuid = UUID(uuidString: stem) else { return nil }
        rawValue = uuid.lowercasedString + suffix
    }

    public init(id: UUID) {
        rawValue = id.lowercasedString + "." + InboxName.fileExtension
    }

    public var description: String { rawValue }
}
