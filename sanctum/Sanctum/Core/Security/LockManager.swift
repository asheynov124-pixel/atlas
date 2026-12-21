import Foundation
import CryptoKit
import LocalAuthentication
import Observation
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
    }

    private(set) var state: LockState = .locked
    private(set) var session: VaultSession? = nil
    private(set) var failedAttempts: Int = 0
    private(set) var lockedOutUntil: Date? = nil
    /// Set after a recovery-key or passcode unlock; the UI must then collect a new PIN.
    private(set) var mustChooseNewPIN: Bool = false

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

    /// Testing hook: fixed PBKDF2 iterations instead of device calibration.
    @ObservationIgnored var iterationsOverride: Int? = nil

    // MARK: Private state

    private let root: URL
    private let secretStore: any SecretStore
    private let keychainPrefix: String
    private let defaultsPrefix: String
    private var primaryKeys: VaultKeyFile? = nil
    private var decoyKeys: VaultKeyFile? = nil
    private var biometricEnabled = false
    private var passcodeEnabled = false

    private static let attemptsBeforeLockout = 5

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
        try file.write(to: keyFileURL(.primary))
        primaryKeys = file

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
        primaryKeys = try? VaultKeyFile.load(from: keyFileURL(.primary))
        decoyKeys = try? VaultKeyFile.load(from: keyFileURL(.decoy))
        biometricEnabled = KeychainStore.exists(account: account(.primary, "mk.biometry"))
        passcodeEnabled = KeychainStore.exists(account: account(.primary, "mk.passcode"))
        loadLockout()
        if session == nil { state = primaryExists ? .locked : .needsSetup }
    }

    // MARK: - Unlock ladder

    func unlockWithBiometrics() async -> Bool {
        guard primaryKeys != nil, biometricEnabled else { return false }
        let itemAccount = account(.primary, "mk.biometry")
        let prompt = String(localized: "Unlock your vault")
        do {
            let raw = try await Self.detached { try KeychainStore.get(account: itemAccount, prompt: prompt) }
            return finishKeychainUnlock(raw, requiresNewPIN: false)
        } catch KeychainError.notFound {
            biometricEnabled = false
            return false
        } catch {
            return false
        }
    }

    func unlock(pin: String) async -> PINResult {
        if let until = lockedOutUntil {
            if until > Date() { return .lockedOut(until: until) }
            lockedOutUntil = nil
            saveLockout()
        }
        guard let primary = primaryKeys else {
            return .wrong(attemptsBeforeLockout: max(0, Self.attemptsBeforeLockout - failedAttempts))
        }
        let decoy = decoyKeys
        let store = secretStore
        let primaryPepper = account(.primary, "pepper")
        let decoyPepper = account(.decoy, "pepper")

        // Both envelopes are always tried when a decoy exists, so timing does not reveal which one opened.
        let outcome = await Self.detachedValue { () -> PINOutcome in
            let primaryKey = VaultKeyOps.openPIN(primary, pin: pin, pepperAccount: primaryPepper, store: store)
            let decoyKey = decoy.flatMap { VaultKeyOps.openPIN($0, pin: pin, pepperAccount: decoyPepper, store: store) }
            if let primaryKey { return .primary(primaryKey) }
            if let decoyKey { return .decoy(decoyKey) }
            return .noMatch
        }

        switch outcome {
        case .primary(let masterKey):
            establishSession(.primary, masterKey: masterKey, requiresNewPIN: false)
            return .success
        case .decoy(let masterKey):
            establishSession(.decoy, masterKey: masterKey, requiresNewPIN: false)
            return .success
        case .noMatch:
            return registerFailedAttempt()
        }
    }

    func unlockWithDevicePasscode() async -> Bool {
        guard primaryKeys != nil, passcodeEnabled else { return false }
        let itemAccount = account(.primary, "mk.passcode")
        let prompt = String(localized: "Unlock your vault with your iPhone passcode")
        do {
            let raw = try await Self.detached { try KeychainStore.get(account: itemAccount, prompt: prompt) }
            return finishKeychainUnlock(raw, requiresNewPIN: true)
        } catch KeychainError.notFound {
            passcodeEnabled = false
            return false
        } catch {
            return false
        }
    }

    func unlock(recoveryKey: RecoveryKey) async -> Bool {
        guard let masterKey = primaryKeys?.openRecovery(with: recoveryKey) else { return false }
        establishSession(.primary, masterKey: masterKey, requiresNewPIN: true)
        return true
    }

    func lock() {
        session = nil
        mustChooseNewPIN = false
        state = primaryExists ? .locked : .needsSetup
    }

    // MARK: - Changes while unlocked (primary slot)

    func changePIN(to newPIN: String) async throws {
        guard let current = session else { throw LockManagerError.notUnlocked }
        try Self.validate(newPIN)
        let slot = current.slot
        guard var file = keyFile(for: slot) else { throw LockManagerError.keyFileMissing }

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
            try storeBiometricCopy(of: current.masterKey)
        } else {
            KeychainStore.delete(account: account(.primary, "mk.biometry"))
            biometricEnabled = false
        }
    }

    func setPasscodeFallback(_ enabled: Bool) async throws {
        guard let current = session else { throw LockManagerError.notUnlocked }
        guard current.slot == .primary else { return }
        if enabled {
            try storePasscodeCopy(of: current.masterKey)
        } else {
            KeychainStore.delete(account: account(.primary, "mk.passcode"))
            passcodeEnabled = false
        }
    }

    func regenerateRecoveryKey() async throws -> RecoveryKey {
        guard let current = session else { throw LockManagerError.notUnlocked }
        guard current.slot == .primary else { throw LockManagerError.unavailableInThisVault }
        guard var file = primaryKeys else { throw LockManagerError.keyFileMissing }
        let recoveryKey = RecoveryKey.generate()
        file.recovery = try VaultKeyOps.makeRecoveryEnvelope(masterKey: current.masterKey, recoveryKey: recoveryKey)
        try file.write(to: keyFileURL(.primary))
        primaryKeys = file
        return recoveryKey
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
            decoyKeys = nil
            return
        }
        try Self.validate(pin)
        guard let primary = primaryKeys else { throw LockManagerError.keyFileMissing }

        // Keep the existing decoy (and its contents) when its MasterKey is escrowed; otherwise start a fresh one.
        let escrowed = decoyKeys == nil ? nil : readDecoyEscrow(primaryKey: current.masterKey)
        let existing = escrowed == nil ? nil : decoyKeys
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
                updated.pin = try VaultKeyOps.makePINEnvelope(masterKey: decoyMasterKey, pin: pin, pepper: pepper,
                                                              iterations: rounds, slot: .decoy)
                updated.pinLength = pin.count
                return updated
            }
            return try VaultKeyOps.makeKeyFile(slot: .decoy, masterKey: decoyMasterKey, pin: pin, pepper: pepper,
                                               iterations: rounds, recoveryKey: nil)
        }

        if existing == nil { try? fileManager.removeItem(at: slotDirectory(.decoy)) }
        try fileManager.createDirectory(at: slotDirectory(.decoy), withIntermediateDirectories: true)
        try file.write(to: keyFileURL(.decoy))
        let escrow = try VaultKeyOps.seal(decoyMasterKey.rawRepresentation,
                                          key: VaultKeyOps.decoyEscrowKey(current.masterKey))
        try SecureFile.write(escrow, to: decoyEscrowURL)
        decoyKeys = file
    }

    /// Opens sealed break-in photos for the unlocked slot and deletes the sealed copies.
    func takeIntruderPhotos() -> [(date: Date, jpeg: Data)] {
        guard let current = session,
              let privateKey = keyFile(for: current.slot)?.intruderPrivateKey(using: current.masterKey) else { return [] }
        let fileManager = FileManager.default
        guard let urls = try? fileManager.contentsOfDirectory(at: intruderDirectory(current.slot),
                                                              includingPropertiesForKeys: nil) else { return [] }
        var photos: [(date: Date, jpeg: Data)] = []
        for url in urls where url.pathExtension == IntruderSeal.fileExtension {
            guard let sealed = try? Data(contentsOf: url) else { continue }   // keep it for the next unlock
            if let photo = try? IntruderSeal.open(sealed, privateKey: privateKey) { photos.append(photo) }
            try? fileManager.removeItem(at: url)
        }
        return photos.sorted { $0.date < $1.date }
    }

    /// Destroys every slot, key and Keychain item. Irreversible.
    func eraseEverything() throws {
        let fileManager = FileManager.default
        if fileManager.fileExists(atPath: root.path) { try fileManager.removeItem(at: root) }
        for slot in VaultSlot.allCases { deleteKeychainItems(for: slot) }
        for suffix in ["failed", "until", "intruderEnabled", "intruderThreshold"] {
            UserDefaults.standard.removeObject(forKey: defaultsPrefix + suffix)
        }
        Self.prepareDirectory(root)
        session = nil
        primaryKeys = nil
        decoyKeys = nil
        biometricEnabled = false
        passcodeEnabled = false
        failedAttempts = 0
        lockedOutUntil = nil
        mustChooseNewPIN = false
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
        failedAttempts = 0
        lockedOutUntil = nil
        saveLockout()
    }

    private func finishKeychainUnlock(_ raw: Data, requiresNewPIN: Bool) -> Bool {
        guard let masterKey = try? MasterKey(rawRepresentation: raw),
              primaryKeys?.isOpened(by: masterKey) == true else { return false }
        establishSession(.primary, masterKey: masterKey, requiresNewPIN: requiresNewPIN)
        return true
    }

    private func registerFailedAttempt() -> PINResult {
        failedAttempts += 1
        let result: PINResult
        if let duration = Self.lockoutDuration(afterFailures: failedAttempts) {
            let until = Date().addingTimeInterval(duration)
            lockedOutUntil = until
            result = .lockedOut(until: until)
        } else {
            result = .wrong(attemptsBeforeLockout: Self.attemptsBeforeLockout - failedAttempts)
        }
        saveLockout()
        captureIntruderIfNeeded()
        return result
    }

    /// 5 → 1 min, 6 → 5 min, 7 → 15 min, 8+ → 1 h.
    private static func lockoutDuration(afterFailures failures: Int) -> TimeInterval? {
        if failures < attemptsBeforeLockout { return nil }
        if failures == 5 { return 60 }
        if failures == 6 { return 5 * 60 }
        if failures == 7 { return 15 * 60 }
        return 60 * 60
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
        let until = defaults.double(forKey: defaultsPrefix + "until")
        lockedOutUntil = until > Date().timeIntervalSince1970 ? Date(timeIntervalSince1970: until) : nil
    }

    private func saveLockout() {
        let defaults = UserDefaults.standard
        defaults.set(failedAttempts, forKey: defaultsPrefix + "failed")
        if let lockedOutUntil {
            defaults.set(lockedOutUntil.timeIntervalSince1970, forKey: defaultsPrefix + "until")
        } else {
            defaults.removeObject(forKey: defaultsPrefix + "until")
        }
    }

    // MARK: - Keychain

    private func account(_ slot: VaultSlot, _ name: String) -> String {
        keychainPrefix + slot.rawValue + "." + name
    }

    private func deleteKeychainItems(for slot: VaultSlot) {
        secretStore.delete(account: account(slot, "pepper"))
        KeychainStore.delete(account: account(slot, "mk.biometry"))
        KeychainStore.delete(account: account(slot, "mk.passcode"))
    }

    /// The slot's existing pepper, or a new one stored in the Keychain.
    private func pepperForWriting(_ slot: VaultSlot) throws -> Data {
        let pepperAccount = account(slot, "pepper")
        if let existing = try? secretStore.get(account: pepperAccount), existing.count == 32 { return existing }
        let pepper = KeyDerivation.randomBytes(32)
        try secretStore.set(pepper, account: pepperAccount)
        return pepper
    }

    private func storeBiometricCopy(of masterKey: MasterKey) throws {
        guard biometryType != .none else { throw LockManagerError.biometryUnavailable }
        try KeychainStore.set(masterKey.rawRepresentation, account: account(.primary, "mk.biometry"), access: .biometry)
        biometricEnabled = true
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
