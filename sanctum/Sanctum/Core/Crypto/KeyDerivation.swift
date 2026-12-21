import Foundation
import CryptoKit
import CommonCrypto
import Security

enum KeyDerivation {
    static let minimumIterations = 310_000
    static let maximumIterations = 10_000_000

    /// PBKDF2-HMAC-SHA256 via CommonCrypto.
    static func pbkdf2(password: String, salt: Data, iterations: Int, length: Int = 32) throws -> SymmetricKey {
        guard iterations > 0, iterations <= Int(UInt32.max), length > 0 else {
            throw SanctumCryptoError.keyDerivationFailed
        }
        let passwordBytes = Data(password.utf8)
        var derived = Data(count: length)
        let status: Int32 = derived.withUnsafeMutableBytes { output in
            passwordBytes.withUnsafeBytes { passwordBuffer in
                salt.withUnsafeBytes { saltBuffer in
                    CCKeyDerivationPBKDF(
                        CCPBKDFAlgorithm(kCCPBKDF2),
                        passwordBuffer.baseAddress?.assumingMemoryBound(to: CChar.self),
                        passwordBuffer.count,
                        saltBuffer.baseAddress?.assumingMemoryBound(to: UInt8.self),
                        saltBuffer.count,
                        CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),
                        UInt32(iterations),
                        output.baseAddress?.assumingMemoryBound(to: UInt8.self),
                        output.count
                    )
                }
            }
        }
        guard status == Int32(kCCSuccess) else { throw SanctumCryptoError.keyDerivationFailed }
        return SymmetricKey(data: derived)
    }

    /// Iterations that take ~`targetSeconds` on this device (clamped to >= 310_000).
    static func calibratedIterations(targetSeconds: Double = 0.35) -> Int {
        let milliseconds = UInt32(max(1, min(targetSeconds * 1000, 60_000)))
        let rounds = CCCalibratePBKDF(
            CCPBKDFAlgorithm(kCCPBKDF2),
            8,      // typical PIN length in bytes
            16,     // salt length
            CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),
            32,
            milliseconds
        )
        return min(max(Int(rounds), minimumIterations), maximumIterations)
    }

    static func randomBytes(_ count: Int) -> Data {
        guard count > 0 else { return Data() }
        var data = Data(count: count)
        let status = data.withUnsafeMutableBytes { (buffer: UnsafeMutableRawBufferPointer) -> OSStatus in
            guard let base = buffer.baseAddress else { return errSecParam }
            return SecRandomCopyBytes(kSecRandomDefault, count, base)
        }
        if status != errSecSuccess {
            // SecRandomCopyBytes essentially never fails; SystemRandomNumberGenerator is also a CSPRNG.
            var generator = SystemRandomNumberGenerator()
            data = Data((0..<count).map { _ in UInt8.random(in: .min ... .max, using: &generator) })
        }
        return data
    }
}
