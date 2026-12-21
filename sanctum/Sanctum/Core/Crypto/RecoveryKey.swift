import Foundation
import CryptoKit

/// A 130-bit recovery secret shown once as 7 groups of 4 Crockford-base32 characters
/// (26 data chars + 2 checksum chars), e.g. "K7QM-2XRA-9T4D-…".
///
/// Encoding: the 16 secret bytes as a big-endian bit stream, padded with 2 zero bits to 130 bits → 26 chars.
/// Checksum: the first 10 bits of SHA-256("sanctum.recovery.checksum" || secret) → 2 chars.
struct RecoveryKey: Sendable, Equatable {
    let secret: Data    // 16 bytes of entropy (+2 bits padding in the encoding)

    static let secretLength = 16
    private static let alphabet: [Character] = Array("0123456789ABCDEFGHJKMNPQRSTVWXYZ")
    private static let dataCharacters = 26
    private static let checksumCharacters = 2
    private static let groupSize = 4

    static func generate() -> RecoveryKey { RecoveryKey(secret: KeyDerivation.randomBytes(secretLength)) }

    /// Accepts any case, with or without dashes/spaces; maps O→0, I/L→1. Fails on a bad checksum.
    init?(displayString: String) {
        var values: [UInt8] = []
        for character in displayString.uppercased() {
            if character == "-" || character.isWhitespace { continue }
            guard let value = Self.value(of: character) else { return nil }
            values.append(value)
        }
        guard values.count == Self.dataCharacters + Self.checksumCharacters else { return nil }

        var bytes: [UInt8] = []
        var accumulator: UInt32 = 0
        var bitCount: UInt32 = 0
        for value in values.prefix(Self.dataCharacters) {
            accumulator = (accumulator << 5) | UInt32(value)
            bitCount += 5
            if bitCount >= 8 {
                bitCount -= 8
                bytes.append(UInt8(truncatingIfNeeded: accumulator >> bitCount))
            }
            accumulator &= (UInt32(1) << bitCount) - 1
        }
        // 130 bits decode to 16 bytes plus 2 padding bits, which must be zero.
        guard bytes.count == Self.secretLength, bitCount == 2, accumulator == 0 else { return nil }

        let secret = Data(bytes)
        let checksum = Self.checksum(of: secret)
        guard values[Self.dataCharacters] == checksum.high,
              values[Self.dataCharacters + 1] == checksum.low else { return nil }
        self.init(secret: secret)
    }

    init(secret: Data) { self.secret = secret }

    var displayString: String {
        var characters: [Character] = []
        var accumulator: UInt32 = 0
        var bitCount: UInt32 = 0
        for byte in secret {
            accumulator = (accumulator << 8) | UInt32(byte)
            bitCount += 8
            while bitCount >= 5 {
                bitCount -= 5
                characters.append(Self.alphabet[Int((accumulator >> bitCount) & 31)])
            }
            accumulator &= (UInt32(1) << bitCount) - 1
        }
        if bitCount > 0 {
            characters.append(Self.alphabet[Int((accumulator << (5 - bitCount)) & 31)])
        }
        let checksum = Self.checksum(of: secret)
        characters.append(Self.alphabet[Int(checksum.high)])
        characters.append(Self.alphabet[Int(checksum.low)])

        var groups: [String] = []
        var index = 0
        while index < characters.count {
            let end = min(index + Self.groupSize, characters.count)
            groups.append(String(characters[index..<end]))
            index = end
        }
        return groups.joined(separator: "-")
    }

    /// Key-encryption key derived from the secret (HKDF-SHA256, info "sanctum.recovery").
    var wrappingKey: SymmetricKey {
        HKDF<SHA256>.deriveKey(
            inputKeyMaterial: SymmetricKey(data: secret),
            salt: Data(),
            info: Data("sanctum.recovery".utf8),
            outputByteCount: 32
        )
    }

    private static func value(of character: Character) -> UInt8? {
        switch character {
        case "O": return 0
        case "I", "L": return 1
        default:
            guard let index = alphabet.firstIndex(of: character) else { return nil }
            return UInt8(index)
        }
    }

    /// 10-bit checksum split into two 5-bit symbols.
    private static func checksum(of secret: Data) -> (high: UInt8, low: UInt8) {
        var input = Data("sanctum.recovery.checksum".utf8)
        input.append(secret)
        let digest = Array(SHA256.hash(data: input))
        let value = (UInt16(digest[0]) << 2) | UInt16(digest[1] >> 6)
        return (UInt8(value >> 5), UInt8(value & 31))
    }
}
