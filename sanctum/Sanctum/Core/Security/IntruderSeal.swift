import Foundation
import CryptoKit

/// Sealed break-in photo format (`<slot>/intruders/*.sealed`):
///   ephemeralPublicKey (32) || AES-GCM combined (nonce 12 || ciphertext || tag 16)
///   key       = HKDF-SHA256(X25519(ephemeral, recipient), salt: ephemeralPub || recipientPub, info: "sanctum.intruder.photo")
///   AAD       = ephemeralPublicKey
///   plaintext = capture time (Float64 seconds since 1970, bit pattern, big-endian, 8 bytes) || JPEG
enum IntruderSeal {
    static let fileExtension = "sealed"
    private static let info = Data("sanctum.intruder.photo".utf8)
    private static let keySize = 32

    static func seal(jpeg: Data, date: Date, recipientPublicKey: Data) throws -> Data {
        let recipient = try Curve25519.KeyAgreement.PublicKey(rawRepresentation: recipientPublicKey)
        let ephemeral = Curve25519.KeyAgreement.PrivateKey()
        let ephemeralPublic = ephemeral.publicKey.rawRepresentation
        let key = try sharedKey(privateKey: ephemeral, peer: recipient,
                                ephemeralPublic: ephemeralPublic, recipientPublic: recipient.rawRepresentation)

        var plaintext = SNC1Format.bigEndian(date.timeIntervalSince1970.bitPattern)
        plaintext.append(jpeg)
        guard let combined = try AES.GCM.seal(plaintext, using: key, authenticating: ephemeralPublic).combined else {
            throw SanctumCryptoError.io("Encryption failed")
        }
        var output = ephemeralPublic
        output.append(combined)
        return output
    }

    static func open(_ sealed: Data, privateKey: Curve25519.KeyAgreement.PrivateKey) throws -> (date: Date, jpeg: Data) {
        guard sealed.count >= keySize + 12 + 16 + 8 else { throw SanctumCryptoError.truncated }
        let ephemeralPublic = Data(sealed.prefix(keySize))
        let plaintext: Data
        do {
            let peer = try Curve25519.KeyAgreement.PublicKey(rawRepresentation: ephemeralPublic)
            let key = try sharedKey(privateKey: privateKey, peer: peer,
                                    ephemeralPublic: ephemeralPublic,
                                    recipientPublic: privateKey.publicKey.rawRepresentation)
            let box = try AES.GCM.SealedBox(combined: sealed.dropFirst(keySize))
            plaintext = try AES.GCM.open(box, using: key, authenticating: ephemeralPublic)
        } catch {
            throw SanctumCryptoError.authenticationFailed
        }
        guard plaintext.count >= 8 else { throw SanctumCryptoError.truncated }
        let bits = plaintext.prefix(8).reduce(UInt64(0)) { ($0 << 8) | UInt64($1) }
        return (Date(timeIntervalSince1970: Double(bitPattern: bits)), Data(plaintext.dropFirst(8)))
    }

    private static func sharedKey(privateKey: Curve25519.KeyAgreement.PrivateKey,
                                  peer: Curve25519.KeyAgreement.PublicKey,
                                  ephemeralPublic: Data, recipientPublic: Data) throws -> SymmetricKey {
        let secret = try privateKey.sharedSecretFromKeyAgreement(with: peer)
        var salt = ephemeralPublic
        salt.append(recipientPublic)
        return secret.hkdfDerivedSymmetricKey(using: SHA256.self, salt: salt, sharedInfo: info, outputByteCount: 32)
    }
}
