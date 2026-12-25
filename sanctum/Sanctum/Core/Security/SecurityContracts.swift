// SHARED CONTRACT (signatures) — implementation owned by the crypto-security agent.
// Keep every public name and signature; replace the bodies, add private helpers / new files freely.
//
// Unlock ladder (any rung unwraps the slot's MasterKey):
//   1. Face ID / Touch ID — MasterKey copy in Keychain, SecAccessControl .biometryCurrentSet,
//      WhenPasscodeSetThisDeviceOnly. Changing the enrolled faces/fingers invalidates it. It is never re-created
//      silently after such a change: Face ID turns off, the owner sees a one-time notice after the next primary
//      unlock and turns it on again in Settings (CK-2).
//   2. PIN — KeyEnvelope in keys.json (NSFileProtectionComplete): PBKDF2(PIN) mixed with a device-bound 32-byte
//      pepper kept in the Keychain (WhenUnlockedThisDeviceOnly), so a copied keys.json cannot be brute-forced off
//      the phone, nor taken from a locked phone. Every PIN check runs two full derivations (decoy or a dummy).
//      Escalating lockout after wrong PINs (5 → 1 min, 6 → 5 min, 7 → 15 min, 8+ → 1 h), persisted, measured with
//      wall + monotonic clocks so clock changes can't shorten it, and reset only by a primary-vault unlock. Each
//      check is charged before its derivation starts, so interrupting or killing it doesn't refund it (LOCK-14).
//   3. iPhone passcode (optional) — MasterKey copy in Keychain with .devicePasscode access control.
//   4. Recovery Key — KeyEnvelope wrapped by RecoveryKey.wrappingKey. Not device-bound: also opens backups on a new phone.
//   After a recovery-key or passcode unlock the UI asks for a new PIN.
//
// Decoy: the decoy slot has its own MasterKey and PIN envelope only (no biometrics; its recovery envelope is a
// stand-in no key opens). Entering the decoy PIN opens it silently. Face ID always opens the primary slot.
//
// Lasting changes in an open vault (PIN, Recovery Key, turning on Face ID or the passcode copy) need the PIN again:
// LockManager.confirmOwner(pin:for:).
//
// Break-in photos: an X25519 key pair per slot. Public key stored plain in keys.json; private key sealed by MasterKey.
// While locked, IntruderCapture seals the photo to the public key (ephemeral ECDH + HKDF + AES-GCM) into
// <slot>/intruders/. On the next unlock they are opened and imported as `.intruder` items.
//
// Where the implementations live (same module, same signatures):
//   KeychainStore    → KeychainStore.swift
//   LockManager      → LockManager.swift (key-file helpers in VaultKeyFile+IO.swift, VaultKeyOps.swift)
//   IntruderCapture  → IntruderCapture.swift (sealing format in IntruderSeal.swift)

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
    case deviceOnly                 // kSecAttrAccessibleWhenUnlockedThisDeviceOnly, no user prompt
    case biometry                   // .biometryCurrentSet, WhenPasscodeSetThisDeviceOnly
    case devicePasscode             // .devicePasscode, WhenPasscodeSetThisDeviceOnly
}

enum KeychainError: Error, Equatable {
    case notFound, userCancelled, authFailed, unexpected(Int32)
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
