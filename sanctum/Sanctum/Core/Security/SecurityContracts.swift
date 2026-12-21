// SHARED CONTRACT (signatures) — implementation owned by the crypto-security agent.
// Keep every public name and signature; replace the bodies, add private helpers / new files freely.
//
// Unlock ladder (any rung unwraps the slot's MasterKey):
//   1. Face ID / Touch ID — MasterKey copy in Keychain, SecAccessControl .biometryAny, WhenPasscodeSetThisDeviceOnly.
//   2. PIN — KeyEnvelope in keys.json: PBKDF2(PIN) mixed with a device-bound 32-byte pepper kept in the Keychain
//      (AfterFirstUnlockThisDeviceOnly), so a copied keys.json cannot be brute-forced off the phone.
//      Escalating lockout after wrong PINs (5 → 1 min, 6 → 5 min, 7 → 15 min, 8+ → 1 h), persisted.
//   3. iPhone passcode (optional) — MasterKey copy in Keychain with .devicePasscode access control.
//   4. Recovery Key — KeyEnvelope wrapped by RecoveryKey.wrappingKey. Not device-bound: also opens backups on a new phone.
//   After a recovery-key or passcode unlock the UI asks for a new PIN.
//
// Decoy: the decoy slot has its own MasterKey and PIN envelope only (no biometrics, no recovery). Entering the
// decoy PIN opens it silently. Face ID always opens the primary slot.
//
// Break-in photos: an X25519 key pair per slot. Public key stored plain in keys.json; private key sealed by MasterKey.
// While locked, IntruderCapture seals the photo to the public key (ephemeral ECDH + HKDF + AES-GCM) into
// <slot>/intruders/. On the next unlock they are opened and imported as `.intruder` items.

import Foundation
import CryptoKit
import LocalAuthentication
import Observation

struct KeyEnvelope: Codable, Sendable {
    var salt: Data
    var iterations: Int          // 0 for the recovery envelope (high-entropy key, no stretching)
    var sealedMasterKey: Data    // AES.GCM combined representation
}

/// keys.json for one slot. Contains no secrets in the clear.
struct VaultKeyFile: Codable, Sendable {
    var version: Int = 1
    var slot: VaultSlot
    var createdAt: Date
    var pin: KeyEnvelope
    var recovery: KeyEnvelope?
    var intruderPublicKey: Data
    var intruderPrivateKeySealed: Data
    var pinLength: Int
}

enum KeychainAccess: Sendable {
    case deviceOnly                 // kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly, no user prompt
    case biometry                   // .biometryAny, WhenPasscodeSetThisDeviceOnly
    case devicePasscode             // .devicePasscode, WhenPasscodeSetThisDeviceOnly
}

enum KeychainError: Error, Equatable {
    case notFound, userCancelled, authFailed, unexpected(Int32)
}

enum KeychainStore {
    static func set(_ data: Data, account: String, access: KeychainAccess) throws { fatalError("unimplemented") }
    /// For protected items, shows the system prompt with `prompt` as the reason.
    static func get(account: String, prompt: String? = nil, context: LAContext? = nil) throws -> Data { fatalError("unimplemented") }
    static func delete(account: String) { fatalError("unimplemented") }
    static func exists(account: String) -> Bool { fatalError("unimplemented") }
}

/// An unlocked vault: the slot, its key and its storage root.
struct VaultSession: Sendable {
    let slot: VaultSlot
    let masterKey: MasterKey
    let directory: URL
}

enum PINResult: Equatable, Sendable {
    case success
    case wrong(attemptsBeforeLockout: Int)
    case lockedOut(until: Date)
}

enum LockState: Equatable {
    case needsSetup
    case locked
    case unlocked(VaultSlot)
}

@MainActor
@Observable
final class LockManager {
    /// Root folder that holds one sub-folder per slot. Defaults to Application Support/Vaults.
    init(rootDirectory: URL? = nil) { fatalError("unimplemented") }

    private(set) var state: LockState = .locked
    private(set) var session: VaultSession? = nil
    private(set) var failedAttempts: Int = 0
    private(set) var lockedOutUntil: Date? = nil
    /// Set after a recovery-key or passcode unlock; the UI must then collect a new PIN.
    private(set) var mustChooseNewPIN: Bool = false

    var biometryType: LABiometryType { fatalError("unimplemented") }
    var isBiometricUnlockEnabled: Bool { fatalError("unimplemented") }
    var isPasscodeFallbackEnabled: Bool { fatalError("unimplemented") }
    var hasDecoy: Bool { fatalError("unimplemented") }
    var pinLength: Int { fatalError("unimplemented") }
    var rootDirectory: URL { fatalError("unimplemented") }

    /// Creates the primary vault. Returns the Recovery Key to show exactly once. Leaves the vault unlocked.
    func setUp(pin: String, enableBiometrics: Bool, enablePasscodeFallback: Bool) async throws -> RecoveryKey { fatalError("unimplemented") }
    func unlockWithBiometrics() async -> Bool { fatalError("unimplemented") }
    func unlock(pin: String) async -> PINResult { fatalError("unimplemented") }
    func unlockWithDevicePasscode() async -> Bool { fatalError("unimplemented") }
    func unlock(recoveryKey: RecoveryKey) async -> Bool { fatalError("unimplemented") }
    func lock() { fatalError("unimplemented") }

    // Changes while unlocked (primary slot)
    func changePIN(to newPIN: String) async throws { fatalError("unimplemented") }
    func setBiometricUnlock(_ enabled: Bool) async throws { fatalError("unimplemented") }
    func setPasscodeFallback(_ enabled: Bool) async throws { fatalError("unimplemented") }
    func regenerateRecoveryKey() async throws -> RecoveryKey { fatalError("unimplemented") }
    func setDecoyPIN(_ pin: String?) async throws { fatalError("unimplemented") }
    /// Opens sealed break-in photos for the unlocked slot and deletes the sealed copies.
    func takeIntruderPhotos() -> [(date: Date, jpeg: Data)] { fatalError("unimplemented") }
    /// Destroys every slot, key and Keychain item. Irreversible.
    func eraseEverything() throws { fatalError("unimplemented") }
}

/// Silent front-camera snapshot after wrong PINs, sealed to the slot's public key.
enum IntruderCapture {
    static func captureIfAllowed(publicKey: Data, into directory: URL) async { fatalError("unimplemented") }
}
