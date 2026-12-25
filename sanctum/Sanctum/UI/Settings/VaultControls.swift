import Foundation

/// The sections of Settings, top to bottom, in every vault.
enum SettingsSectionID: String, CaseIterable, Identifiable {
    case security, disguise, protection, library, storage, backup, macMirror, studio, about, dangerZone
    var id: String { rawValue }
}

/// The rows of the Security section, top to bottom.
enum SecurityRowID: String, CaseIterable, Identifiable {
    case biometrics, passcodeBackup, changePIN, recoveryKey, setUpDecoy, removeDecoy
    var id: String { rawValue }
}

/// What the Security, Disguise, Panic and Mac Mirror rows read and change.
///
/// In the primary vault they are the real switches: `LockManager`, the iPhone-wide disguise and panic settings, and
/// automatic mirroring. The decoy shows the same rows in the same order and words, but they read and change only its
/// own settings (`OwnSwitches`, encrypted in its own index). Nothing here lets the decoy read or change the real
/// vault's keys, unlock methods or settings, or learn that it is a decoy.
@MainActor
struct VaultControls {
    let lock: LockManager
    let store: VaultStore
    var defaults: UserDefaults = .standard
    var mirror: MirrorEngine = .shared

    var isPrimary: Bool { store.session.slot == .primary }

    private var own: OwnSwitches { store.settings.ownSwitches ?? OwnSwitches() }

    private func changeOwn(_ change: (inout OwnSwitches) -> Void) {
        var switches = own
        change(&switches)
        store.settings.ownSwitches = switches
    }

    // MARK: Security

    func securityRows(hasBiometry: Bool) -> [SecurityRowID] {
        var rows: [SecurityRowID] = hasBiometry ? [.biometrics] : []
        rows += [.passcodeBackup, .changePIN, .recoveryKey]
        rows.append(showsDecoy ? .removeDecoy : .setUpDecoy)
        return rows
    }

    /// Face ID opens the real vault and nothing else, so the decoy shows it off and can't turn it on.
    var canUseBiometrics: Bool { isPrimary }
    var isBiometricUnlockOn: Bool { isPrimary && lock.isBiometricUnlockEnabled }
    var isPasscodeBackupOn: Bool { isPrimary ? lock.isPasscodeFallbackEnabled : own.passcodeBackup }
    /// A decoy exists, as far as this vault knows.
    var showsDecoy: Bool { isPrimary ? lock.hasDecoy : own.hasSecondPIN }

    /// Turning it on needs `LockManager.confirmOwner(pin:for: .biometricUnlock)` first.
    func setBiometricUnlock(_ enabled: Bool) async throws {
        guard isPrimary else { throw LockManagerError.biometryUnavailable }
        try await lock.setBiometricUnlock(enabled)
    }

    /// Turning it on needs `LockManager.confirmOwner(pin:for: .passcodeBackup)` first.
    func setPasscodeBackup(_ enabled: Bool) async throws {
        if isPrimary {
            try await lock.setPasscodeFallback(enabled)
        } else {
            changeOwn { $0.passcodeBackup = enabled }
        }
    }

    func makeRecoveryKeyCandidate() throws -> RecoveryKey {
        guard isPrimary else { return RecoveryKey.generate() }
        return try lock.makeRecoveryKeyCandidate()
    }

    func discardRecoveryKeyCandidate() {
        lock.discardRecoveryKeyCandidate()
    }

    /// Needs `LockManager.confirmOwner(pin:for: .replaceRecoveryKey)` first.
    func commitRecoveryKey(_ key: RecoveryKey) async throws {
        if isPrimary {
            try await lock.commitRecoveryKey(key)
        } else {
            try lock.renewStandInRecoveryEnvelope()
        }
    }

    /// `ownPIN` is the PIN that was just confirmed for this vault.
    func setDecoyPIN(_ pin: String, ownPIN: String) async throws {
        guard pin != ownPIN else { throw LockManagerError.pinInUse }
        if isPrimary {
            try await lock.setDecoyPIN(pin)
        } else {
            changeOwn { $0.hasSecondPIN = true }
        }
    }

    func removeDecoy() async throws {
        if isPrimary {
            try await lock.setDecoyPIN(nil)
        } else {
            changeOwn { switches in
                switches.hasSecondPIN = false
                if switches.device?.panicAction == PanicAction.decoy.rawValue {
                    switches.device?.panicAction = PanicAction.lock.rawValue
                }
            }
        }
    }

    // MARK: Disguise and panic

    /// The primary's rows are the device's switches. The decoy's start from the same ones, because the lock screen has
    /// already shown them, except for a panic action that would name a decoy it doesn't know about.
    var deviceSwitches: DeviceSwitches {
        if isPrimary { return DeviceSwitchLoan.current(in: defaults) }
        var switches = own.device ?? DeviceSwitchLoan.current(in: defaults)
        if switches.panicAction == PanicAction.decoy.rawValue, !own.hasSecondPIN {
            switches.panicAction = PanicAction.lock.rawValue
        }
        return switches
    }

    func changeDeviceSwitches(_ change: (inout DeviceSwitches) -> Void) {
        var switches = deviceSwitches
        change(&switches)
        if isPrimary {
            defaults.set(switches.calculatorCover, forKey: DisguiseSettings.calculatorCoverKey)
            defaults.set(switches.faceDown, forKey: PanicSettings.faceDownKey)
            defaults.set(switches.shake, forKey: PanicSettings.shakeKey)
            defaults.set(switches.panicAction, forKey: PanicSettings.actionKey)
        } else {
            changeOwn { $0.device = switches }
            DeviceSwitchLoan.lend(switches, in: defaults)
        }
    }

    // MARK: Mac Mirror

    /// The night mirror only ever covers the real vault (`MirrorEngine`); the decoy's switch is its own.
    var mirrorsAtNight: Bool { isPrimary ? mirror.isAutomatic : own.mirrorsAtNight }

    func setMirrorsAtNight(_ enabled: Bool) {
        if isPrimary {
            mirror.isAutomatic = enabled
        } else {
            changeOwn { $0.mirrorsAtNight = enabled }
        }
    }
}
