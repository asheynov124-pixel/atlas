import Foundation
import CryptoKit

/// Reading and writing `<slot dir>/keys.json` (default JSONEncoder strategies: Data as base64, Date as seconds
/// since 2001), plus helpers other modules may use, e.g. BackupService validating a package with the Recovery Key.
extension VaultKeyFile {
    static let fileName = "keys.json"

    static func load(from url: URL) throws -> VaultKeyFile {
        try JSONDecoder().decode(VaultKeyFile.self, from: Data(contentsOf: url))
    }

    /// Atomic write, NSFileProtectionComplete: unreadable while the phone is locked, so an after-first-unlock
    /// extraction can't take it (CK-4). The lock screen only runs on an unlocked phone; LockManager re-reads the
    /// file when protected data becomes available after a launch while locked.
    func write(to url: URL) throws {
        try SecureFile.write(try encoded(), to: url, protection: .completeFileProtection)
    }

    private func encoded() throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        return try encoder.encode(self)
    }

    /// The key file at `url` as it may leave this iPhone (a backup package, the Mac mirror). The primary's is copied
    /// byte for byte. A decoy's says nothing about being one: same fields, same slot name, and the recovery envelope
    /// it keeps for this (`VaultKeyOps.standInRecoveryEnvelope`), so the bytes are the same every time. The file on
    /// this iPhone keeps its slot, which its PIN envelope is bound to.
    static func bytesForExport(at url: URL, slot: VaultSlot) throws -> Data {
        let data = try Data(contentsOf: url)
        guard slot == .decoy else { return data }
        var file = try JSONDecoder().decode(VaultKeyFile.self, from: data)
        guard file.recovery != nil else { throw LockManagerError.keyFileMissing }
        file.slot = .primary
        return try file.encoded()
    }

    /// The MasterKey behind the recovery envelope, or nil if the key is wrong or there is no envelope.
    func openRecovery(with recoveryKey: RecoveryKey) -> MasterKey? {
        guard let recovery else { return nil }
        guard let masterKey = VaultKeyOps.openRecoveryEnvelope(recovery, recoveryKey: recoveryKey),
              isOpened(by: masterKey) else { return nil }
        return masterKey
    }

    /// True if `masterKey` belongs to this file (it can unseal the intruder private key).
    func isOpened(by masterKey: MasterKey) -> Bool {
        intruderPrivateKey(using: masterKey) != nil
    }

    func intruderPrivateKey(using masterKey: MasterKey) -> Curve25519.KeyAgreement.PrivateKey? {
        guard let raw = try? VaultKeyOps.open(intruderPrivateKeySealed,
                                              key: VaultKeyOps.intruderWrappingKey(masterKey)) else { return nil }
        return try? Curve25519.KeyAgreement.PrivateKey(rawRepresentation: raw)
    }
}
