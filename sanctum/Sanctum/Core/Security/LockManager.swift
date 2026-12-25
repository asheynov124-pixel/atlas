import Foundation
import CryptoKit
import LocalAuthentication
import Observation
import UIKit
import os

private let lockLogger = Logger(subsystem: "app.sanctum", category: "lock")

enum LockManagerError: Error, Equatable {
    case alreadySetUp
    case notUnlocked
    /// PINs must be 4–64 characters.
    case invalidPIN
    /// The PIN already opens the other slot (primary vs decoy).
    case pinInUse
    case keyFileMissing
    case biometryUnavailable
    case passcodeUnavailable
    /// The operation needs the primary vault (e.g. recovery key or decoy management from the decoy).
    case unavailableInThisVault
    /// A decoy vault exists but its escrowed key can't be read, so changing its PIN would have to start an empty
    /// decoy (deleting its contents). Remove the decoy explicitly first if that is what the user wants.
    case decoyEscrowUnreadable
    /// The change needs the vault's PIN first: `LockManager.confirmOwner(pin:for:)`.
    case ownerCheckRequired
    /// A wrong-PIN pause is running.
    case tooManyAttempts
}

/// A change that can give someone lasting access to the vault, or take the owner's away. Each needs the PIN first,
/// even while the vault is open.
enum OwnerCheckPurpose: Equatable, Sendable {
    case changePIN
    case replaceRecoveryKey
    case passcodeBackup
    case biometricUnlock
    case decoyPIN
}

/// What the app tells the owner about the Recovery Key after a primary unlock.
enum RecoveryKeyNotice: Equatable, Sendable {
    /// Setup ended before the owner confirmed having saved the key.
    case neverConfirmed
    /// A replacement key was shown but never activated: the current key still works, the new one doesn't.
    case replacementNotActivated
}

/// A break-in photo opened from `<slot>/intruders/`. The sealed file stays on disk until the caller has saved the
/// photo into the vault and calls `LockManager.confirmIntruderPhotosImported(_:)`.
struct IntruderPhoto: Sendable {
    let date: Date
    let jpeg: Data
    let fileURL: URL
}

/// What one PIN check did. `interrupted` is true when the vault was locked or the pending check was cancelled
/// (app to the background, screen recording, phone locking) while the PIN was being derived: the vault stays shut,
/// but the attempt was charged before the derivation started and stays charged (LOCK-14), so `result` is the
/// charged state (`.wrong` with the tries left, or `.lockedOut`). Never `.success` when interrupted.
struct PINCheck: Equatable, Sendable {
    let result: PINResult
    let interrupted: Bool
}

/// Wall clock plus a monotonic clock that keeps running while the phone sleeps (and restarts at boot).
/// Lockouts only count time that both clocks agree has passed, so changing Settings › Date & Time never shortens one.
struct LockClock: Sendable {
    var now: @Sendable () -> Date
    var monotonic: @Sendable () -> TimeInterval

    static let system = LockClock(
        now: { Date() },
        monotonic: { TimeInterval(clock_gettime_nsec_np(CLOCK_MONOTONIC)) / 1_000_000_000 }
    )
}

@MainActor
@Observable
final class LockManager {
    /// Root folder that holds one sub-folder per slot. Defaults to Application Support/Vaults.
    convenience init(rootDirectory: URL? = nil) {
        self.init(rootDirectory: rootDirectory, secretStore: KeychainSecretStore())
    }

    /// Designated initialiser; tests inject an in-memory `SecretStore` for the PIN pepper.
    init(rootDirectory: URL?, secretStore: any SecretStore) {
        let root = rootDirectory ?? Self.defaultRootDirectory()
        let namespace = Self.namespace(for: root)
        self.root = root
        self.secretStore = secretStore
        // The default vault uses the documented account names; any other root (demo, tests) gets its own
        // namespace so it can never overwrite the real vault's Keychain items.
        self.keychainPrefix = rootDirectory == nil ? "" : namespace + "."
        self.defaultsPrefix = "sanctum.lock." + namespace + "."
        Self.prepareDirectory(root)
        reloadState()
        biometricEnrolmentNoticePending = UserDefaults.standard.bool(forKey: defaultsPrefix + "biometryNotice")
        // keys.json is NSFileProtectionComplete (CK-4): a launch while the phone is locked (prewarming) can't read it.
        _ = NotificationCenter.default.addObserver(forName: UIApplication.protectedDataDidBecomeAvailableNotification,
                                                   object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.reloadKeyFilesIfNeeded() }
        }
    }

    private(set) var state: LockState = .locked
    private(set) var session: VaultSession? = nil
    private(set) var failedAttempts: Int = 0
    private(set) var lockedOutUntil: Date? = nil
    /// Set after a recovery-key or passcode unlock; the UI must then collect a new PIN.
    private(set) var mustChooseNewPIN: Bool = false
    /// Face ID / Touch ID was switched off because the enrolled faces or fingers changed (CK-2). The app shows a
    /// one-time notice after the next primary unlock; only turning it on again in Settings restores it.
    private(set) var biometricEnrolmentNoticePending: Bool = false
    /// Decided at each primary unlock, nil in the decoy and while locked.
    private(set) var recoveryKeyNotice: RecoveryKeyNotice? = nil

    var biometryType: LABiometryType {
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error) else { return .none }
        return context.biometryType
    }
    var isBiometricUnlockEnabled: Bool { biometricEnabled }
    var isPasscodeFallbackEnabled: Bool { passcodeEnabled }
    var hasDecoy: Bool { decoyKeys != nil }
    var pinLength: Int { primaryKeys?.pinLength ?? 6 }
    /// The length of the PIN that opens the vault that is open now.
    var openVaultPINLength: Int { session.flatMap { keyFile(for: $0.slot)?.pinLength } ?? pinLength }

    /// The lengths of the PINs that exist (the primary's and, when set up, the decoy's). The calculator cover
    /// tries only digit runs of these lengths, so ordinary sums never count as wrong PINs.
    func acceptedPINLengths() -> Set<Int> {
        reloadKeyFilesIfNeeded()
        return Set([primaryKeys?.pinLength, decoyKeys?.pinLength].compactMap { $0 })
    }
    var rootDirectory: URL { root }

    // MARK: Break-in photo settings (mirrored from VaultSettings by the app after unlock; readable while locked)

    var intruderCaptureEnabled: Bool {
        get { UserDefaults.standard.object(forKey: defaultsPrefix + "intruderEnabled") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: defaultsPrefix + "intruderEnabled") }
    }
    var intruderAttemptThreshold: Int {
        get {
            let stored = UserDefaults.standard.integer(forKey: defaultsPrefix + "intruderThreshold")
            return stored > 0 ? stored : 2
        }
        set { UserDefaults.standard.set(max(1, newValue), forKey: defaultsPrefix + "intruderThreshold") }
    }
    /// The primary vault's "Lock when screen recording" choice, mirrored so it applies before the index is open
    /// (LOCK-12: an unlock that completes during a recording). Defaults to on.
    var lockOnScreenRecording: Bool {
        get { UserDefaults.standard.object(forKey: defaultsPrefix + "lockOnCapture") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: defaultsPrefix + "lockOnCapture") }
    }

    /// Testing hook: fixed PBKDF2 iterations instead of device calibration.
    @ObservationIgnored var iterationsOverride: Int? = nil
    /// Testing hook: the clocks the lockout is measured with.
    @ObservationIgnored var clock: LockClock = .system

    // MARK: Private state

    private let root: URL
    private let secretStore: any SecretStore
    private let keychainPrefix: String
    private let defaultsPrefix: String
    private var primaryKeys: VaultKeyFile? = nil
    private var decoyKeys: VaultKeyFile? = nil
    private var biometricEnabled = false
    private var passcodeEnabled = false
    /// Bumped by every lock: an unlock whose slow work straddles a lock is discarded (LOCK-12).
    @ObservationIgnored private var lockEpoch = 0
    /// The running lockout: seconds still to serve, measured from (wall, monotonic). Nil when not locked out.
    @ObservationIgnored private var lockoutAnchor: LockoutAnchor? = nil
    /// The last right PIN given to `confirmOwner(pin:for:)`, until it is used, expires or the vault locks.
    @ObservationIgnored private var ownerProof: OwnerProof? = nil

    private struct LockoutAnchor {
        var remaining: TimeInterval
        var wall: Date
        var monotonic: TimeInterval
    }

    private struct OwnerProof {
        let purpose: OwnerCheckPurpose
        let epoch: Int
        let monotonic: TimeInterval
    }

    /// Long enough to write a Recovery Key down and type its last group.
    static let ownerProofLifetime: TimeInterval = 10 * 60

    private static let attemptsBeforeLockout = 5
    /// Version of the biometric Keychain copy's access control (2 = .biometryCurrentSet).
    private static let biometryPolicyVersion = 2

    // MARK: - Setup

    /// Creates the primary vault. Returns the Recovery Key to show exactly once. Leaves the vault unlocked.
    func setUp(pin: String, enableBiometrics: Bool, enablePasscodeFallback: Bool) async throws -> RecoveryKey {
        guard !FileManager.default.fileExists(atPath: keyFileURL(.primary).path) else {
            throw LockManagerError.alreadySetUp
        }
        try Self.validate(pin)

        // Keychain items survive app deletion; never let a previous install's copies (or a stray decoy) linger.
        for slot in VaultSlot.allCases { deleteKeychainItems(for: slot) }
        try? FileManager.default.removeItem(at: slotDirectory(.decoy))
        try? FileManager.default.removeItem(at: decoyEscrowURL)
        decoyKeys = nil

        let masterKey = MasterKey.generate()
        let recoveryKey = RecoveryKey.generate()
        let pepper = try pepperForWriting(.primary)
        let iterations = iterationsOverride
        let file = try await Self.detached {
            try VaultKeyOps.makeKeyFile(slot: .primary, masterKey: masterKey, pin: pin, pepper: pepper,
                                        iterations: iterations ?? KeyDerivation.calibratedIterations(),
                                        recoveryKey: recoveryKey)
        }
        try FileManager.default.createDirectory(at: slotDirectory(.primary), withIntermediateDirectories: true)
        // Written before the vault exists: if the app dies before the owner has confirmed the Recovery Key, the next
        // unlock knows. A vault without this mark (every older one) counts as confirmed.
        UserDefaults.standard.removeObject(forKey: defaultsPrefix + Self.candidateShownSuffix)
        UserDefaults.standard.set(true, forKey: defaultsPrefix + Self.unconfirmedKeySuffix)
        try file.write(to: keyFileURL(.primary))
        primaryKeys = file

        biometricWanted = false
        if enableBiometrics {
            do { try storeBiometricCopy(of: masterKey) } catch {
                lockLogger.notice("Biometric unlock not enabled during setup")
            }
        }
        if enablePasscodeFallback {
            do { try storePasscodeCopy(of: masterKey) } catch {
                lockLogger.notice("Passcode fallback not enabled during setup")
            }
        }
        establishSession(.primary, masterKey: masterKey, requiresNewPIN: false)
        return recoveryKey
    }

    /// Re-reads keys.json and Keychain flags, e.g. after BackupService restored a vault into `rootDirectory`.
    func reloadState() {
        loadKeyFiles()
        loadLockout()
        if session == nil { state = primaryExists ? .locked : .needsSetup }
    }

    private func loadKeyFiles() {
        primaryKeys = Self.loadKeyFile(at: keyFileURL(.primary))
        decoyKeys = Self.loadKeyFile(at: keyFileURL(.decoy))
        biometricEnabled = KeychainStore.exists(account: account(.primary, "mk.biometry"))
        passcodeEnabled = KeychainStore.exists(account: account(.primary, "mk.passcode"))
        // Installs from before the "wanted" flag: an existing biometric item means the user turned it on.
        if UserDefaults.standard.object(forKey: defaultsPrefix + "biometricWanted") == nil, biometricEnabled {
            biometricWanted = true
        }
    }

    /// Picks up key files that couldn't be read earlier (launch while the phone was locked, or a restore).
    private func reloadKeyFilesIfNeeded() {
        let primaryMissing = primaryKeys == nil && primaryExists
        let decoyMissing = decoyKeys == nil && FileManager.default.fileExists(atPath: keyFileURL(.decoy).path)
        guard primaryMissing || decoyMissing else { return }
        loadKeyFiles()
        if session == nil { state = primaryExists ? .locked : .needsSetup }
    }

    /// Loads a key file and upgrades files written by older builds to NSFileProtectionComplete.
    private static func loadKeyFile(at url: URL) -> VaultKeyFile? {
        guard let file = try? VaultKeyFile.load(from: url) else { return nil }
        SecureFile.applyProtection(.complete, to: url)
        return file
    }

    // MARK: - Unlock ladder

    func unlockWithBiometrics() async -> Bool {
        reloadKeyFilesIfNeeded()
        guard primaryKeys != nil, biometricEnabled else { return false }
        let itemAccount = account(.primary, "mk.biometry")
        let prompt = String(localized: "Unlock your vault")
        let epoch = lockEpoch
        do {
            let raw = try await Self.detached { try KeychainStore.get(account: itemAccount, prompt: prompt) }
            guard epoch == lockEpoch else { return false }
            return finishKeychainUnlock(raw, requiresNewPIN: false)
        } catch KeychainError.notFound {
            // .biometryCurrentSet items disappear when a face or finger is added or removed. Never re-create it
            // silently: the new face may be someone else's (CK-2). The owner sees a notice and turns it on again.
            turnOffBiometricsAfterEnrolmentChange()
            return false
        } catch {
            return false
        }
    }

    func unlock(pin: String) async -> PINResult {
        await checkPIN(pin).result
    }

    /// `unlock(pin:)`, also saying whether the check was interrupted (see `PINCheck`). The lock screen uses it to
    /// tell the owner that an interrupted check still used up a try.
    func checkPIN(_ pin: String) async -> PINCheck {
        reloadKeyFilesIfNeeded()
        if evaluateLockout() != nil, let until = lockedOutUntil {
            return PINCheck(result: .lockedOut(until: until), interrupted: false)
        }
        guard let primary = primaryKeys else {
            return PINCheck(result: .wrong(attemptsBeforeLockout: max(0, Self.attemptsBeforeLockout - failedAttempts)),
                            interrupted: false)
        }
        let decoy = decoyKeys
        let store = secretStore
        let primaryPepper = account(.primary, "pepper")
        let decoyPepper = account(.decoy, "pepper")
        let epoch = lockEpoch

        // Charge the attempt (counter and, at the threshold, the lockout) and persist it BEFORE the slow derivation,
        // with no suspension point between the lockout check above and this. Backgrounding the app, starting a
        // recording or killing the process mid-check therefore can't discard a guess; only a primary unlock
        // refunds it (by resetting the counter), and a decoy unlock refunds exactly this one charge (LOCK-14).
        let charge = chargeAttempt()

        // Always two full PIN derivations, whether or not a decoy exists and whether or not a pepper can be read,
        // so timing reveals neither which slot opened nor that a decoy exists (LOCK-08).
        let outcome = await Self.detachedValue { () -> PINOutcome in
            let primaryKey = VaultKeyOps.openPIN(primary, pin: pin, pepperAccount: primaryPepper, store: store)
            let decoyKey: MasterKey?
            if let decoy {
                decoyKey = VaultKeyOps.openPIN(decoy, pin: pin, pepperAccount: decoyPepper, store: store)
            } else {
                VaultKeyOps.burnPINAttempt(pin: pin, iterations: primary.pin.iterations)
                decoyKey = nil
            }
            if let primaryKey { return .primary(primaryKey) }
            if let decoyKey { return .decoy(decoyKey) }
            return .noMatch
        }

        // The vault was locked (backgrounded, screen recording) while the PIN was being checked: don't open it.
        // The attempt stays charged whatever the outcome, even a right PIN: otherwise backgrounding right after
        // submitting would be a free guess (LOCK-14).
        guard epoch == lockEpoch else {
            let result = chargedAttemptResult()
            if case .noMatch = outcome { captureIntruderIfNeeded() }
            return PINCheck(result: result, interrupted: true)
        }

        switch outcome {
        case .primary(let masterKey):
            // Resets the counter and any lockout, including this attempt's charge.
            establishSession(.primary, masterKey: masterKey, requiresNewPIN: false)
            return PINCheck(result: .success, interrupted: false)
        case .decoy(let masterKey):
            // Undoes only this attempt's charge and deliberately keeps every earlier failure and lockout: the decoy
            // PIN must not reset the brute-force limit on the primary PIN (CK-1 / LOCK-03).
            refundDecoyCharge(charge)
            establishSession(.decoy, masterKey: masterKey, requiresNewPIN: false)
            return PINCheck(result: .success, interrupted: false)
        case .noMatch:
            let result = chargedAttemptResult()
            captureIntruderIfNeeded()
            return PINCheck(result: result, interrupted: false)
        }
    }

    func unlockWithDevicePasscode() async -> Bool {
        reloadKeyFilesIfNeeded()
        guard primaryKeys != nil, passcodeEnabled else { return false }
        let itemAccount = account(.primary, "mk.passcode")
        let prompt = String(localized: "Unlock your vault with your iPhone passcode")
        let epoch = lockEpoch
        do {
            let raw = try await Self.detached { try KeychainStore.get(account: itemAccount, prompt: prompt) }
            guard epoch == lockEpoch else { return false }
            return finishKeychainUnlock(raw, requiresNewPIN: true)
        } catch KeychainError.notFound {
            passcodeEnabled = false
            return false
        } catch {
            return false
        }
    }

    func unlock(recoveryKey: RecoveryKey) async -> Bool {
        reloadKeyFilesIfNeeded()
        guard let masterKey = primaryKeys?.openRecovery(with: recoveryKey) else { return false }
        confirmRecoveryKeySaved()   // whoever typed it has it
        establishSession(.primary, masterKey: masterKey, requiresNewPIN: true)
        return true
    }

    func lock() {
        lockEpoch &+= 1
        session = nil
        ownerProof = nil
        recoveryKeyNotice = nil
        mustChooseNewPIN = false
        state = primaryExists ? .locked : .needsSetup
    }

    /// Discards every PIN, Face ID or passcode check still running, without touching an open session: the app
    /// calls it when it goes to the background, the screen starts being recorded or the phone locks while the
    /// vault is locked, so a check that finishes afterwards doesn't open the vault (LOCK-12). A cancelled PIN check
    /// still counts as an attempt: it was charged before its derivation started (LOCK-14).
    func cancelPendingUnlocks() {
        lockEpoch &+= 1
    }

    /// The owner has seen the "Face ID was turned off" notice (CK-2).
    func acknowledgeBiometricEnrolmentNotice() {
        setBiometricEnrolmentNotice(false)
    }

    // MARK: - Owner check (an open vault is not proof of being its owner)

    /// Checks `pin` against the vault that is open, without opening, switching or locking anything. A right PIN allows
    /// one change of the given kind, for a few minutes and only until the next lock. Counted like a PIN typed on the
    /// lock screen: charged before the derivation, with the same pauses and break-in photo (LOCK-14). The other
    /// vault's PIN is simply a wrong PIN here.
    func confirmOwner(pin: String, for purpose: OwnerCheckPurpose) async -> PINCheck {
        ownerProof = nil
        if evaluateLockout() != nil, let until = lockedOutUntil {
            return PINCheck(result: .lockedOut(until: until), interrupted: false)
        }
        guard let slot = session?.slot, let file = keyFile(for: slot) else {
            return PINCheck(result: .wrong(attemptsBeforeLockout: max(0, Self.attemptsBeforeLockout - failedAttempts)),
                            interrupted: true)
        }
        let store = secretStore
        let pepper = account(slot, "pepper")
        let epoch = lockEpoch
        let charge = chargeAttempt()
        let isRight = await Self.detachedValue {
            VaultKeyOps.openPIN(file, pin: pin, pepperAccount: pepper, store: store) != nil
        }
        guard epoch == lockEpoch, session?.slot == slot else {
            let result = chargedAttemptResult()
            if !isRight { captureIntruderIfNeeded() }
            return PINCheck(result: result, interrupted: true)
        }
        guard isRight else {
            let result = chargedAttemptResult()
            captureIntruderIfNeeded()
            return PINCheck(result: result, interrupted: false)
        }
        // As on the lock screen: only the real vault's PIN clears earlier failures (CK-1).
        if slot == .primary { clearFailedAttempts() } else { refundDecoyCharge(charge) }
        ownerProof = OwnerProof(purpose: purpose, epoch: epoch, monotonic: clock.monotonic())
        return PINCheck(result: .success, interrupted: false)
    }

    /// Uses up the proof from `confirmOwner(pin:for:)`. Not needed right after a Recovery Key or passcode unlock:
    /// the PIN is presumed forgotten and the app is asking for a new one.
    private func requireOwner(for purpose: OwnerCheckPurpose) throws {
        if mustChooseNewPIN { return }
        guard let proof = ownerProof, proof.purpose == purpose, proof.epoch == lockEpoch else {
            throw LockManagerError.ownerCheckRequired
        }
        ownerProof = nil
        let age = clock.monotonic() - proof.monotonic
        guard age >= 0, age <= Self.ownerProofLifetime else { throw LockManagerError.ownerCheckRequired }
    }

    // MARK: - Changes while unlocked

    /// Needs `confirmOwner(pin:for: .changePIN)` first, except while `mustChooseNewPIN`.
    func changePIN(to newPIN: String) async throws {
        guard let current = session else { throw LockManagerError.notUnlocked }
        try Self.validate(newPIN)
        let slot = current.slot
        guard var file = keyFile(for: slot) else { throw LockManagerError.keyFileMissing }
        try requireOwner(for: .changePIN)
        if slot == .decoy {
            // The lock screen tries every PIN on the real vault first, so a new decoy PIN is also a guess at the real
            // one. It is charged as such, and no decoy unlock takes the charge back.
            guard evaluateLockout() == nil else { throw LockManagerError.tooManyAttempts }
            _ = chargeAttempt()
        }

        // From the primary, refuse a PIN that already opens the decoy (one of them would become unreachable).
        let conflicting = slot == .primary ? decoyKeys : nil
        let conflictPepper = account(.decoy, "pepper")
        let store = secretStore
        let pepper = try pepperForWriting(slot)
        let iterations = iterationsOverride
        let masterKey = current.masterKey
        let envelope = try await Self.detached { () throws -> KeyEnvelope in
            if let conflicting,
               VaultKeyOps.openPIN(conflicting, pin: newPIN, pepperAccount: conflictPepper, store: store) != nil {
                throw LockManagerError.pinInUse
            }
            return try VaultKeyOps.makePINEnvelope(masterKey: masterKey, pin: newPIN, pepper: pepper,
                                                   iterations: iterations ?? KeyDerivation.calibratedIterations(),
                                                   slot: slot)
        }
        file.pin = envelope
        file.pinLength = newPIN.count
        try file.write(to: keyFileURL(slot))
        setKeyFile(file, for: slot)
        mustChooseNewPIN = false
    }

    func setBiometricUnlock(_ enabled: Bool) async throws {
        guard let current = session else { throw LockManagerError.notUnlocked }
        guard current.slot == .primary else { return }   // the decoy silently ignores ladder changes
        if enabled {
            try requireOwner(for: .biometricUnlock)
            try storeBiometricCopy(of: current.masterKey)
        } else {
            KeychainStore.delete(account: account(.primary, "mk.biometry"))
            biometricEnabled = false
            biometricWanted = false
            setBiometricEnrolmentNotice(false)
        }
    }

    func setPasscodeFallback(_ enabled: Bool) async throws {
        guard let current = session else { throw LockManagerError.notUnlocked }
        guard current.slot == .primary else { return }
        if enabled {
            try requireOwner(for: .passcodeBackup)
            try storePasscodeCopy(of: current.masterKey)
        } else {
            KeychainStore.delete(account: account(.primary, "mk.passcode"))
            passcodeEnabled = false
        }
    }

    /// Step 1 of replacing the Recovery Key: a fresh key to show the user. The vault isn't touched, so the current
    /// key keeps opening it until `commitRecoveryKey(_:)` (DL-6). Only the fact that a key was shown is remembered
    /// (never the key), so a lock before the last step can be explained after the next unlock. Primary vault only.
    func makeRecoveryKeyCandidate() throws -> RecoveryKey {
        guard let current = session else { throw LockManagerError.notUnlocked }
        guard current.slot == .primary else { throw LockManagerError.unavailableInThisVault }
        guard primaryKeys != nil else { throw LockManagerError.keyFileMissing }
        UserDefaults.standard.set(true, forKey: defaultsPrefix + Self.candidateShownSuffix)
        recoveryKeyNotice = nil
        return RecoveryKey.generate()
    }

    /// The owner chose to keep the current key: the one that was shown is forgotten, with nothing left to explain.
    func discardRecoveryKeyCandidate() {
        guard session?.slot == .primary else { return }
        UserDefaults.standard.removeObject(forKey: defaultsPrefix + Self.candidateShownSuffix)
    }

    /// The owner has proven that the current Recovery Key is saved (end of setup, or it was just typed in).
    func confirmRecoveryKeySaved() {
        UserDefaults.standard.removeObject(forKey: defaultsPrefix + Self.unconfirmedKeySuffix)
        UserDefaults.standard.removeObject(forKey: defaultsPrefix + Self.candidateShownSuffix)
        recoveryKeyNotice = nil
    }

    /// The owner has seen the notice. A key that was never confirmed is asked about again after the next unlock.
    func acknowledgeRecoveryKeyNotice() {
        recoveryKeyNotice = nil
        UserDefaults.standard.removeObject(forKey: defaultsPrefix + Self.candidateShownSuffix)
    }

    private static let unconfirmedKeySuffix = "recoveryUnconfirmed"
    private static let candidateShownSuffix = "recoveryCandidate"

    private func pendingRecoveryKeyNotice() -> RecoveryKeyNotice? {
        let defaults = UserDefaults.standard
        if defaults.bool(forKey: defaultsPrefix + Self.unconfirmedKeySuffix) { return .neverConfirmed }
        if defaults.bool(forKey: defaultsPrefix + Self.candidateShownSuffix) { return .replacementNotActivated }
        return nil
    }

    /// Step 2, after the user has saved and confirmed `recoveryKey`: re-wraps this vault's MasterKey under it.
    /// From then on the old key no longer opens this iPhone's vault, but backups exported earlier carry their own
    /// keys.json and still open with the OLD key (the MasterKey is not rotated — see docs/SECURITY.md).
    func commitRecoveryKey(_ recoveryKey: RecoveryKey) async throws {
        guard let current = session else { throw LockManagerError.notUnlocked }
        guard current.slot == .primary else { throw LockManagerError.unavailableInThisVault }
        guard var file = primaryKeys else { throw LockManagerError.keyFileMissing }
        try requireOwner(for: .replaceRecoveryKey)
        file.recovery = try VaultKeyOps.makeRecoveryEnvelope(masterKey: current.masterKey, recoveryKey: recoveryKey)
        try file.write(to: keyFileURL(.primary))
        primaryKeys = file
        confirmRecoveryKeySaved()
    }

    /// Creates, re-keys (same decoy contents) or, with nil, deletes the decoy vault and everything in it.
    func setDecoyPIN(_ pin: String?) async throws {
        guard let current = session else { throw LockManagerError.notUnlocked }
        guard current.slot == .primary else { throw LockManagerError.unavailableInThisVault }
        let fileManager = FileManager.default

        guard let pin else {
            try? fileManager.removeItem(at: slotDirectory(.decoy))
            try? fileManager.removeItem(at: decoyEscrowURL)
            secretStore.delete(account: account(.decoy, "pepper"))
            // The panic copy of the decoy key goes with the decoy (disguise-fun).
            secretStore.delete(account: account(.decoy, "mk.panic"))
            decoyKeys = nil
            return
        }
        try Self.validate(pin)
        guard let primary = primaryKeys else { throw LockManagerError.keyFileMissing }

        // Keep the existing decoy (and its contents) via its escrowed MasterKey. Without a readable escrow, refuse
        // rather than silently replace it with an empty decoy (CK-10); the user can remove the decoy explicitly.
        let escrowed = decoyKeys == nil ? nil : readDecoyEscrow(primaryKey: current.masterKey)
        if decoyKeys != nil, escrowed == nil { throw LockManagerError.decoyEscrowUnreadable }
        let existing = decoyKeys
        let decoyMasterKey = escrowed ?? MasterKey.generate()
        let pepper = try pepperForWriting(.decoy)
        let store = secretStore
        let primaryPepper = account(.primary, "pepper")
        let iterations = iterationsOverride
        let file = try await Self.detached { () throws -> VaultKeyFile in
            if VaultKeyOps.openPIN(primary, pin: pin, pepperAccount: primaryPepper, store: store) != nil {
                throw LockManagerError.pinInUse
            }
            let rounds = iterations ?? KeyDerivation.calibratedIterations()
            if var updated = existing {
                updated.recovery = updated.recovery ?? VaultKeyOps.standInRecoveryEnvelope()
                updated.pin = try VaultKeyOps.makePINEnvelope(masterKey: decoyMasterKey, pin: pin, pepper: pepper,
                                                              iterations: rounds, slot: .decoy)
                updated.pinLength = pin.count
                return updated
            }
            var created = try VaultKeyOps.makeKeyFile(slot: .decoy, masterKey: decoyMasterKey, pin: pin,
                                                      pepper: pepper, iterations: rounds, recoveryKey: nil)
            created.recovery = VaultKeyOps.standInRecoveryEnvelope()
            return created
        }

        // Escrow first: a decoy key file is never on disk without a matching escrow (CK-10).
        let escrow = try VaultKeyOps.seal(decoyMasterKey.rawRepresentation,
                                          key: VaultKeyOps.decoyEscrowKey(current.masterKey))
        try SecureFile.write(escrow, to: decoyEscrowURL)
        if existing == nil { try? fileManager.removeItem(at: slotDirectory(.decoy)) }
        try fileManager.createDirectory(at: slotDirectory(.decoy), withIntermediateDirectories: true)
        try file.write(to: keyFileURL(.decoy))
        decoyKeys = file
        // A fresh decoy has a new key (a re-keyed one keeps it): keep an enabled panic copy in step.
        let panicAccount = account(.decoy, "mk.panic")
        if (try? secretStore.get(account: panicAccount)) != nil {
            try? secretStore.set(decoyMasterKey.rawRepresentation, account: panicAccount)
        }
    }

    /// Decoys set up by older builds have no recovery envelope: add the stand-in (`VaultKeyOps`), once.
    private func addStandInRecoveryEnvelopeIfNeeded() {
        guard var file = decoyKeys, file.recovery == nil else { return }
        file.recovery = VaultKeyOps.standInRecoveryEnvelope()
        do {
            try file.write(to: keyFileURL(.decoy))
            decoyKeys = file
        } catch {
            lockLogger.notice("Key file not updated")
        }
    }

    /// The decoy's half of "New Recovery Key": its key file changes as the real one's does. Never the primary's.
    func renewStandInRecoveryEnvelope() throws {
        guard let current = session else { throw LockManagerError.notUnlocked }
        guard current.slot == .decoy, var file = decoyKeys else { throw LockManagerError.unavailableInThisVault }
        try requireOwner(for: .replaceRecoveryKey)
        file.recovery = VaultKeyOps.standInRecoveryEnvelope()
        try file.write(to: keyFileURL(.decoy))
        decoyKeys = file
    }

    /// Opens the sealed break-in photos for the unlocked slot, oldest first. Nothing is deleted here: once a photo
    /// is safely in the vault, pass it to `confirmIntruderPhotosImported(_:)`. Files that can't be opened stay on
    /// disk for a later unlock (LOCK-06 / CK-11).
    func takeIntruderPhotos() -> [IntruderPhoto] {
        guard let current = session,
              let privateKey = keyFile(for: current.slot)?.intruderPrivateKey(using: current.masterKey) else { return [] }
        guard let urls = try? FileManager.default.contentsOfDirectory(at: intruderDirectory(current.slot),
                                                                      includingPropertiesForKeys: nil) else { return [] }
        var photos: [IntruderPhoto] = []
        for url in urls where url.pathExtension == IntruderSeal.fileExtension {
            guard let sealed = try? Data(contentsOf: url),
                  let photo = try? IntruderSeal.open(sealed, privateKey: privateKey) else { continue }
            photos.append(IntruderPhoto(date: photo.date, jpeg: photo.jpeg, fileURL: url))
        }
        return photos.sorted { $0.date < $1.date }
    }

    /// Deletes the sealed originals of break-in photos the caller has added to the vault and saved.
    func confirmIntruderPhotosImported(_ photos: [IntruderPhoto]) {
        guard let current = session else { return }
        let directory = intruderDirectory(current.slot).resolvingSymlinksInPath().standardizedFileURL.path
        for photo in photos
        where photo.fileURL.deletingLastPathComponent().resolvingSymlinksInPath().standardizedFileURL.path == directory {
            try? FileManager.default.removeItem(at: photo.fileURL)
        }
    }

    /// Destroys every slot, key and Keychain item. Irreversible.
    func eraseEverything() throws {
        let fileManager = FileManager.default
        if fileManager.fileExists(atPath: root.path) { try fileManager.removeItem(at: root) }
        for slot in VaultSlot.allCases { deleteKeychainItems(for: slot) }
        for suffix in ["failed", "until", "lockRemaining", "lockWall", "lockMono", "intruderEnabled",
                       "intruderThreshold", "biometricWanted", "biometryPolicy", "biometryState", "biometryStateHash",
                       "biometryNotice", "lockOnCapture", "pepperAccessV2",
                       Self.unconfirmedKeySuffix, Self.candidateShownSuffix] {
            UserDefaults.standard.removeObject(forKey: defaultsPrefix + suffix)
        }
        Self.prepareDirectory(root)
        lockEpoch &+= 1
        session = nil
        ownerProof = nil
        recoveryKeyNotice = nil
        primaryKeys = nil
        decoyKeys = nil
        biometricEnabled = false
        passcodeEnabled = false
        failedAttempts = 0
        lockedOutUntil = nil
        lockoutAnchor = nil
        mustChooseNewPIN = false
        biometricEnrolmentNoticePending = false
        state = .needsSetup
    }

    // MARK: - Session & lockout

    private enum PINOutcome: Sendable {
        case primary(MasterKey)
        case decoy(MasterKey)
        case noMatch
    }

    private func establishSession(_ slot: VaultSlot, masterKey: MasterKey, requiresNewPIN: Bool) {
        let directory = slotDirectory(slot)
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        session = VaultSession(slot: slot, masterKey: masterKey, directory: directory)
        state = .unlocked(slot)
        mustChooseNewPIN = requiresNewPIN
        ownerProof = nil
        recoveryKeyNotice = slot == .primary ? pendingRecoveryKeyNotice() : nil
        tightenPepperAccessIfNeeded()
        if slot == .decoy { addStandInRecoveryEnvelopeIfNeeded() }
        // Only the real vault clears the wrong-PIN counter and lockout. A decoy unlock leaves them exactly as they
        // were, so knowing the decoy PIN gives no extra guesses at the primary one (CK-1 / LOCK-03).
        guard slot == .primary else { return }
        clearFailedAttempts()
        renewBiometricCopyIfNeeded(masterKey)
    }

    private func clearFailedAttempts() {
        failedAttempts = 0
        lockedOutUntil = nil
        lockoutAnchor = nil
        saveLockout()
    }

    private func finishKeychainUnlock(_ raw: Data, requiresNewPIN: Bool) -> Bool {
        guard let masterKey = try? MasterKey(rawRepresentation: raw),
              primaryKeys?.isOpened(by: masterKey) == true else { return false }
        establishSession(.primary, masterKey: masterKey, requiresNewPIN: requiresNewPIN)
        return true
    }

    /// One PIN attempt charged before its derivation (LOCK-14).
    private struct AttemptCharge {
        /// `failedAttempts` right after this charge.
        let countAfter: Int
        /// This charge reached the threshold and anchored a lockout.
        let startedLockout: Bool
    }

    /// Counts a PIN attempt as failed, and at the threshold anchors the lockout, then persists both. Only called
    /// while no lockout is running (checked just before, with no suspension point in between). `lockedOutUntil` is
    /// published once the outcome is known (`chargedAttemptResult()`), so a right PIN entered at the threshold
    /// doesn't flash the lockout message while it is being checked; the anchor is on disk either way.
    private func chargeAttempt() -> AttemptCharge {
        failedAttempts += 1
        var startedLockout = false
        if let duration = Self.lockoutDuration(afterFailures: failedAttempts) {
            lockoutAnchor = LockoutAnchor(remaining: duration, wall: clock.now(), monotonic: clock.monotonic())
            startedLockout = true
        }
        saveLockout()
        return AttemptCharge(countAfter: failedAttempts, startedLockout: startedLockout)
    }

    /// The charged state as a result: `.lockedOut` while a lockout runs, otherwise `.wrong` with the tries left.
    private func chargedAttemptResult() -> PINResult {
        if evaluateLockout() != nil, let until = lockedOutUntil { return .lockedOut(until: until) }
        return .wrong(attemptsBeforeLockout: max(0, Self.attemptsBeforeLockout - failedAttempts))
    }

    /// A decoy PIN opened the decoy: undo exactly this attempt's charge, so the counter and lockout are what they
    /// were before it (CK-1: never fewer). The lockout this charge started goes too, unless another charge came after
    /// it, in which case it is kept (it can only err on the side of a longer lockout).
    private func refundDecoyCharge(_ charge: AttemptCharge) {
        if charge.startedLockout, failedAttempts == charge.countAfter {
            lockoutAnchor = nil
            lockedOutUntil = nil
        }
        failedAttempts = max(0, failedAttempts - 1)
        saveLockout()
    }

    /// 5 → 1 min, 6 → 5 min, 7 → 15 min, 8+ → 1 h.
    private static func lockoutDuration(afterFailures failures: Int) -> TimeInterval? {
        if failures < attemptsBeforeLockout { return nil }
        if failures == 5 { return 60 }
        if failures == 6 { return 5 * 60 }
        if failures == 7 { return 15 * 60 }
        return 60 * 60
    }

    /// Seconds of lockout still to serve, or nil. Time only counts when the wall clock AND the monotonic clock
    /// agree it has passed: moving the date forward, moving it back, or rebooting (the monotonic clock restarts)
    /// can only lengthen a lockout, never shorten it (LOCK-07 / CK-5). Re-anchors so served time is kept.
    @discardableResult
    private func evaluateLockout() -> TimeInterval? {
        guard let anchor = lockoutAnchor else {
            lockedOutUntil = nil
            return nil
        }
        let now = clock.now()
        let monotonic = clock.monotonic()
        let elapsed = max(0, min(now.timeIntervalSince(anchor.wall), monotonic - anchor.monotonic))
        let remaining = anchor.remaining - elapsed
        if remaining <= 0 {
            lockoutAnchor = nil
            lockedOutUntil = nil
        } else {
            lockoutAnchor = LockoutAnchor(remaining: remaining, wall: now, monotonic: monotonic)
            // Keep the shown deadline stable against sub-second clock jitter; move it when the clocks really diverge.
            let deadline = now.addingTimeInterval(remaining)
            if lockedOutUntil.map({ abs($0.timeIntervalSince(deadline)) >= 1 }) ?? true {
                lockedOutUntil = deadline
            }
        }
        saveLockout()
        return remaining > 0 ? remaining : nil
    }

    /// One photo when the threshold is reached, then one per lockout. Always sealed to the primary vault.
    private func captureIntruderIfNeeded() {
        guard intruderCaptureEnabled, let publicKey = primaryKeys?.intruderPublicKey else { return }
        let threshold = intruderAttemptThreshold
        guard failedAttempts == threshold || (failedAttempts > threshold && lockedOutUntil != nil) else { return }
        let directory = intruderDirectory(.primary)
        Task.detached(priority: .utility) {
            await IntruderCapture.captureIfAllowed(publicKey: publicKey, into: directory)
        }
    }

    private func loadLockout() {
        let defaults = UserDefaults.standard
        failedAttempts = defaults.integer(forKey: defaultsPrefix + "failed")
        if defaults.object(forKey: defaultsPrefix + "lockRemaining") != nil {
            lockoutAnchor = LockoutAnchor(
                remaining: defaults.double(forKey: defaultsPrefix + "lockRemaining"),
                wall: Date(timeIntervalSince1970: defaults.double(forKey: defaultsPrefix + "lockWall")),
                monotonic: defaults.double(forKey: defaultsPrefix + "lockMono"))
        } else if defaults.object(forKey: defaultsPrefix + "until") != nil {
            // Older builds stored a wall-clock deadline. Serve whatever is left of it from now on.
            let until = defaults.double(forKey: defaultsPrefix + "until")
            let remaining = until - clock.now().timeIntervalSince1970
            lockoutAnchor = remaining > 0
                ? LockoutAnchor(remaining: remaining, wall: clock.now(), monotonic: clock.monotonic())
                : nil
        } else {
            lockoutAnchor = nil
        }
        evaluateLockout()
    }

    private func saveLockout() {
        let defaults = UserDefaults.standard
        defaults.set(failedAttempts, forKey: defaultsPrefix + "failed")
        defaults.removeObject(forKey: defaultsPrefix + "until")
        if let lockoutAnchor {
            defaults.set(lockoutAnchor.remaining, forKey: defaultsPrefix + "lockRemaining")
            defaults.set(lockoutAnchor.wall.timeIntervalSince1970, forKey: defaultsPrefix + "lockWall")
            defaults.set(lockoutAnchor.monotonic, forKey: defaultsPrefix + "lockMono")
        } else {
            for suffix in ["lockRemaining", "lockWall", "lockMono"] {
                defaults.removeObject(forKey: defaultsPrefix + suffix)
            }
        }
    }

    // MARK: - Keychain

    private func account(_ slot: VaultSlot, _ name: String) -> String {
        keychainPrefix + slot.rawValue + "." + name
    }

    private func deleteKeychainItems(for slot: VaultSlot) {
        secretStore.delete(account: account(slot, "pepper"))
        secretStore.delete(account: account(slot, "mk.panic"))
        KeychainStore.delete(account: account(slot, "mk.biometry"))
        KeychainStore.delete(account: account(slot, "mk.passcode"))
    }

    /// The slot's existing pepper, or a new one stored in the Keychain — but only when there is none
    /// (errSecItemNotFound). Any other Keychain error is rethrown: replacing a pepper that merely failed to read
    /// would orphan the PIN envelope sealed with it (DL-10). Without a pepper that envelope can't be opened
    /// anyway, so storing a new one first loses nothing.
    private func pepperForWriting(_ slot: VaultSlot) throws -> Data {
        let pepperAccount = account(slot, "pepper")
        do {
            let existing = try secretStore.get(account: pepperAccount)
            if existing.count == 32 { return existing }
            // A malformed pepper can't open any envelope; replacing it loses nothing.
        } catch KeychainError.notFound {
            // No pepper yet: create one below.
        }
        let pepper = KeyDerivation.randomBytes(32)
        try secretStore.set(pepper, account: pepperAccount)
        return pepper
    }

    /// Peppers written by older builds were AfterFirstUnlock; move them to WhenUnlocked (CK-4). Runs once,
    /// while unlocked (the phone is unlocked, so the items are readable and updatable).
    private func tightenPepperAccessIfNeeded() {
        let key = defaultsPrefix + "pepperAccessV2"
        guard !UserDefaults.standard.bool(forKey: key) else { return }
        let done = VaultSlot.allCases.allSatisfy { secretStore.tightenAccess(account: account($0, "pepper")) }
        if done { UserDefaults.standard.set(true, forKey: key) }
    }

    /// The user's choice, independent of whether the Keychain item still exists (it vanishes when the enrolled
    /// faces or fingers change).
    private var biometricWanted: Bool {
        get { UserDefaults.standard.bool(forKey: defaultsPrefix + "biometricWanted") }
        set { UserDefaults.standard.set(newValue, forKey: defaultsPrefix + "biometricWanted") }
    }

    private var storedBiometryPolicy: Int {
        get { UserDefaults.standard.integer(forKey: defaultsPrefix + "biometryPolicy") }
        set { UserDefaults.standard.set(newValue, forKey: defaultsPrefix + "biometryPolicy") }
    }

    private func storeBiometricCopy(of masterKey: MasterKey) throws {
        guard biometryType != .none else { throw LockManagerError.biometryUnavailable }
        try KeychainStore.set(masterKey.rawRepresentation, account: account(.primary, "mk.biometry"), access: .biometry)
        biometricEnabled = true
        biometricWanted = true
        storedBiometryPolicy = Self.biometryPolicyVersion
        recordBiometryState()
        setBiometricEnrolmentNotice(false)
    }

    /// Face ID / Touch ID goes off and stays off until the owner turns it on again in Settings (CK-2).
    private func turnOffBiometricsAfterEnrolmentChange() {
        KeychainStore.delete(account: account(.primary, "mk.biometry"))
        biometricEnabled = false
        biometricWanted = false
        setBiometricEnrolmentNotice(true)
        lockLogger.notice("Biometric unlock turned off after an enrolment change")
    }

    private func setBiometricEnrolmentNotice(_ pending: Bool) {
        biometricEnrolmentNoticePending = pending
        if pending {
            UserDefaults.standard.set(true, forKey: defaultsPrefix + "biometryNotice")
        } else {
            UserDefaults.standard.removeObject(forKey: defaultsPrefix + "biometryNotice")
        }
    }

    /// Opaque fingerprint of the enrolled faces / fingers (not a secret; it changes whenever enrolment changes).
    /// iOS 18's `LADomainState` hash; nil when biometry can't be evaluated right now.
    private static func currentBiometryStateHash() -> Data? {
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error) else { return nil }
        return context.domainState.biometry.stateHash
    }

    /// The fingerprint earlier builds stored (`evaluatedPolicyDomainState`), only to compare against it once.
    private static func legacyBiometryState() -> Data? {
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error) else { return nil }
        return context.evaluatedPolicyDomainState
    }

    /// The stored enrolment fingerprint and the current one, in the same format.
    private func biometryFingerprints() -> (stored: Data?, current: Data?, isCurrentFormat: Bool) {
        let defaults = UserDefaults.standard
        if let stored = defaults.data(forKey: defaultsPrefix + "biometryStateHash") {
            return (stored, Self.currentBiometryStateHash(), true)
        }
        if let legacy = defaults.data(forKey: defaultsPrefix + "biometryState") {
            return (legacy, Self.legacyBiometryState(), false)
        }
        return (nil, Self.currentBiometryStateHash(), true)
    }

    /// Remembers the enrolment the Face ID copy was stored under.
    private func recordBiometryState() {
        let defaults = UserDefaults.standard
        if let hash = Self.currentBiometryStateHash() {
            defaults.set(hash, forKey: defaultsPrefix + "biometryStateHash")
        } else {
            defaults.removeObject(forKey: defaultsPrefix + "biometryStateHash")
        }
        defaults.removeObject(forKey: defaultsPrefix + "biometryState")
    }

    /// After a primary unlock (CK-2). A copy stored under an older policy is moved to .biometryCurrentSet when the
    /// enrolment is unchanged (or, for installs from before fingerprints were kept, unknown). If the enrolled faces
    /// or fingers changed since Face ID was turned on, nothing is re-created: Face ID goes off and the owner is told,
    /// because the new face may be someone else's.
    private func renewBiometricCopyIfNeeded(_ masterKey: MasterKey) {
        let itemAccount = account(.primary, "mk.biometry")
        let present = KeychainStore.exists(account: itemAccount)
        let fingerprints = biometryFingerprints()
        let decision = BiometricRenewalPolicy.decide(
            wanted: biometricWanted, itemPresent: present,
            storedState: fingerprints.stored, currentState: fingerprints.current,
            policyIsCurrent: storedBiometryPolicy >= Self.biometryPolicyVersion)
        switch decision {
        case .nothing:
            return
        case .keep:
            biometricEnabled = true
            // Same enrolment (or none recorded yet): store the fingerprint in the current format.
            if !fingerprints.isCurrentFormat || fingerprints.stored == nil, fingerprints.current != nil {
                recordBiometryState()
            }
        case .restore:
            do {
                try storeBiometricCopy(of: masterKey)
                lockLogger.notice("Biometric unlock moved to the current-enrolment policy")
            } catch {
                biometricEnabled = KeychainStore.exists(account: itemAccount)
            }
        case .turnOffAndNotify:
            turnOffBiometricsAfterEnrolmentChange()
        }
    }

    private func storePasscodeCopy(of masterKey: MasterKey) throws {
        var error: NSError?
        guard LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
            throw LockManagerError.passcodeUnavailable
        }
        try KeychainStore.set(masterKey.rawRepresentation, account: account(.primary, "mk.passcode"),
                              access: .devicePasscode)
        passcodeEnabled = true
    }

    // MARK: - Files

    private var primaryExists: Bool {
        FileManager.default.fileExists(atPath: keyFileURL(.primary).path)
    }

    private func slotDirectory(_ slot: VaultSlot) -> URL {
        root.appendingPathComponent(slot.rawValue, isDirectory: true)
    }

    private func keyFileURL(_ slot: VaultSlot) -> URL {
        slotDirectory(slot).appendingPathComponent(VaultKeyFile.fileName)
    }

    private func intruderDirectory(_ slot: VaultSlot) -> URL {
        slotDirectory(slot).appendingPathComponent("intruders", isDirectory: true)
    }

    private var decoyEscrowURL: URL {
        slotDirectory(.primary).appendingPathComponent("decoy.escrow")
    }

    private func keyFile(for slot: VaultSlot) -> VaultKeyFile? {
        slot == .primary ? primaryKeys : decoyKeys
    }

    private func setKeyFile(_ file: VaultKeyFile, for slot: VaultSlot) {
        switch slot {
        case .primary: primaryKeys = file
        case .decoy: decoyKeys = file
        }
    }

    private func readDecoyEscrow(primaryKey: MasterKey) -> MasterKey? {
        guard let sealed = try? Data(contentsOf: decoyEscrowURL),
              let raw = try? VaultKeyOps.open(sealed, key: VaultKeyOps.decoyEscrowKey(primaryKey)),
              let key = try? MasterKey(rawRepresentation: raw),
              decoyKeys?.isOpened(by: key) == true else { return nil }
        return key
    }

    // MARK: - Helpers

    private static func validate(_ pin: String) throws {
        guard (4...64).contains(pin.count) else { throw LockManagerError.invalidPIN }
    }

    private static func defaultRootDirectory() -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        return base.appendingPathComponent("Vaults", isDirectory: true)
    }

    private static func namespace(for url: URL) -> String {
        let digest = SHA256.hash(data: Data(url.standardizedFileURL.path.utf8))
        return Array(digest).prefix(6).map { String(format: "%02x", $0) }.joined()
    }

    private static func prepareDirectory(_ url: URL) {
        var directory = url
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? directory.setResourceValues(values)
    }

    /// Runs Keychain prompts and PBKDF2 off the main actor.
    private static func detached<T: Sendable>(_ work: @escaping @Sendable () throws -> T) async throws -> T {
        try await Task.detached(priority: .userInitiated) { try work() }.value
    }

    private static func detachedValue<T: Sendable>(_ work: @escaping @Sendable () -> T) async -> T {
        await Task.detached(priority: .userInitiated) { work() }.value
    }
}

// MARK: - Panic decoy (disguise-fun)

/// The decoy panic needs the decoy master key without a PIN. A copy lives in the Keychain as
/// `<prefix>decoy.mk.panic` (device-only, never synced), created only when the owner picks "Switch to the decoy
/// vault" in Panic settings from the primary vault. It opens only the decoy, never the real vault.
extension LockManager: PanicLockHandling {
    private var panicDecoyAccount: String { account(.decoy, "mk.panic") }

    /// A panic copy of the decoy key exists (never prompts).
    var isPanicDecoyEnabled: Bool {
        hasDecoy && (try? secretStore.get(account: panicDecoyAccount)) != nil
    }

    /// Stores the decoy master key (from the primary-held escrow) for PIN-less panic unlocks. Primary vault only.
    func enablePanicDecoy() throws {
        guard let current = session else { throw LockManagerError.notUnlocked }
        guard current.slot == .primary else { throw LockManagerError.unavailableInThisVault }
        guard let decoyMasterKey = readDecoyEscrow(primaryKey: current.masterKey) else {
            throw LockManagerError.keyFileMissing
        }
        try secretStore.set(decoyMasterKey.rawRepresentation, account: panicDecoyAccount)
    }

    func disablePanicDecoy() {
        secretStore.delete(account: panicDecoyAccount)
    }

    /// Opens the decoy from the panic copy, right after PanicController's `lockNow()`. Only from a freshly locked
    /// state (never over an open session, never from setup), and synchronous inside (no await before
    /// `establishSession`), so the lock screen that panic just showed is never rendered. A decoy session leaves
    /// the wrong-PIN counter and lockout untouched (establishSession), as a decoy PIN unlock does.
    func unlockDecoyForPanic() async -> Bool {
        guard session == nil, case .locked = state else { return false }
        guard let decoy = decoyKeys,
              let raw = try? secretStore.get(account: panicDecoyAccount),
              let masterKey = try? MasterKey(rawRepresentation: raw),
              decoy.isOpened(by: masterKey) else { return false }
        establishSession(.decoy, masterKey: masterKey, requiresNewPIN: false)
        return true
    }
}
