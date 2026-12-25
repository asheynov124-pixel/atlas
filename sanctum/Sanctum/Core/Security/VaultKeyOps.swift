import Foundation
import CryptoKit

/// Pure key-wrapping operations behind LockManager. Nonisolated so the slow PBKDF2 work runs off the main actor.
enum VaultKeyOps {
    // MARK: Envelopes

    /// PBKDF2(PIN) stretched, then mixed with the device-bound pepper via HKDF.
    static func pinWrappingKey(pin: String, salt: Data, iterations: Int, pepper: Data, slot: VaultSlot) throws -> SymmetricKey {
        let stretched = try KeyDerivation.pbkdf2(password: pin, salt: salt, iterations: iterations)
        return HKDF<SHA256>.deriveKey(
            inputKeyMaterial: stretched,
            salt: pepper,
            info: Data("sanctum.pin.\(slot.rawValue)".utf8),
            outputByteCount: 32
        )
    }

    static func makePINEnvelope(masterKey: MasterKey, pin: String, pepper: Data,
                                iterations: Int, slot: VaultSlot) throws -> KeyEnvelope {
        let salt = KeyDerivation.randomBytes(16)
        let wrappingKey = try pinWrappingKey(pin: pin, salt: salt, iterations: iterations, pepper: pepper, slot: slot)
        return KeyEnvelope(salt: salt, iterations: iterations,
                           sealedMasterKey: try seal(masterKey.rawRepresentation, key: wrappingKey))
    }

    static func openPINEnvelope(_ envelope: KeyEnvelope, pin: String, pepper: Data, slot: VaultSlot) -> MasterKey? {
        guard envelope.iterations > 0,
              let wrappingKey = try? pinWrappingKey(pin: pin, salt: envelope.salt, iterations: envelope.iterations,
                                                    pepper: pepper, slot: slot),
              let raw = try? open(envelope.sealedMasterKey, key: wrappingKey) else { return nil }
        return try? MasterKey(rawRepresentation: raw)
    }

    /// Tries `pin` against a slot's key file, reading that slot's pepper from `store`. When the pepper can't be
    /// read the full derivation still runs (with a random pepper that can't match), so the time taken never
    /// depends on which Keychain items exist (LOCK-08).
    static func openPIN(_ file: VaultKeyFile, pin: String, pepperAccount: String, store: any SecretStore) -> MasterKey? {
        let pepper = (try? store.get(account: pepperAccount)) ?? KeyDerivation.randomBytes(32)
        return openPINEnvelope(file.pin, pin: pin, pepper: pepper, slot: file.slot)
    }

    /// Spends exactly the work of one failed PIN check (PBKDF2 at `iterations`, HKDF, one AES-GCM open) on a
    /// random envelope. Used in place of the decoy check when there is no decoy, so a wrong PIN takes the same
    /// time with or without one.
    static func burnPINAttempt(pin: String, iterations: Int) {
        let dummy = KeyEnvelope(salt: KeyDerivation.randomBytes(16), iterations: max(1, iterations),
                                sealedMasterKey: KeyDerivation.randomBytes(12 + 32 + 16))
        _ = openPINEnvelope(dummy, pin: pin, pepper: KeyDerivation.randomBytes(32), slot: .decoy)
    }

    /// The recovery envelope is plain AES-GCM under `RecoveryKey.wrappingKey` (no salt, no stretching),
    /// so a backup can be opened on any device with only the Recovery Key.
    static func makeRecoveryEnvelope(masterKey: MasterKey, recoveryKey: RecoveryKey) throws -> KeyEnvelope {
        KeyEnvelope(salt: Data(), iterations: 0,
                    sealedMasterKey: try seal(masterKey.rawRepresentation, key: recoveryKey.wrappingKey))
    }

    static func openRecoveryEnvelope(_ envelope: KeyEnvelope, recoveryKey: RecoveryKey) -> MasterKey? {
        guard let raw = try? open(envelope.sealedMasterKey, key: recoveryKey.wrappingKey) else { return nil }
        return try? MasterKey(rawRepresentation: raw)
    }

    /// A recovery envelope that no key opens, in the exact shape of a real one (random bytes look like AES-GCM
    /// output). The decoy keeps one in its own key file, so every copy of a vault that leaves this iPhone has the
    /// same parts and stays the same between exports.
    static func standInRecoveryEnvelope() -> KeyEnvelope {
        KeyEnvelope(salt: Data(), iterations: 0, sealedMasterKey: KeyDerivation.randomBytes(12 + 32 + 16))
    }

    // MARK: Key files

    static func makeKeyFile(slot: VaultSlot, masterKey: MasterKey, pin: String, pepper: Data,
                            iterations: Int, recoveryKey: RecoveryKey?) throws -> VaultKeyFile {
        let pinEnvelope = try makePINEnvelope(masterKey: masterKey, pin: pin, pepper: pepper,
                                              iterations: iterations, slot: slot)
        let recovery = try recoveryKey.map { try makeRecoveryEnvelope(masterKey: masterKey, recoveryKey: $0) }
        let intruderKey = Curve25519.KeyAgreement.PrivateKey()
        let sealedPrivateKey = try seal(intruderKey.rawRepresentation, key: intruderWrappingKey(masterKey))
        return VaultKeyFile(
            slot: slot,
            createdAt: Date(),
            pin: pinEnvelope,
            recovery: recovery,
            intruderPublicKey: intruderKey.publicKey.rawRepresentation,
            intruderPrivateKeySealed: sealedPrivateKey,
            pinLength: pin.count
        )
    }

    static func intruderWrappingKey(_ masterKey: MasterKey) -> SymmetricKey {
        masterKey.derivedKey(info: "sanctum.intruder")
    }

    /// The primary vault keeps the decoy's MasterKey sealed under its own key, so the decoy PIN can be
    /// changed later without losing the decoy's contents.
    static func decoyEscrowKey(_ primaryKey: MasterKey) -> SymmetricKey {
        primaryKey.derivedKey(info: "sanctum.decoy-escrow")
    }

    // MARK: AES-GCM

    static func seal(_ data: Data, key: SymmetricKey) throws -> Data {
        guard let combined = try AES.GCM.seal(data, using: key).combined else {
            throw SanctumCryptoError.io("Encryption failed")
        }
        return combined
    }

    static func open(_ combined: Data, key: SymmetricKey) throws -> Data {
        do {
            return try AES.GCM.open(try AES.GCM.SealedBox(combined: combined), using: key)
        } catch {
            throw SanctumCryptoError.authenticationFailed
        }
    }
}
