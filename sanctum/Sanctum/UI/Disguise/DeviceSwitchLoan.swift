import Foundation

/// The disguise and panic switches apply to the whole iPhone and belong to the real vault. When they are changed from
/// the decoy they take effect at once, as anyone would expect of a switch, but only on loan: the owner's choices are
/// put aside first and come back the next time the real vault opens.
enum DeviceSwitchLoan {
    static let ownerChoicesKey = "disguise.ownerChoices"

    private static let switchKeys = [DisguiseSettings.calculatorCoverKey, PanicSettings.faceDownKey,
                                     PanicSettings.shakeKey, PanicSettings.actionKey]

    static func current(in defaults: UserDefaults = .standard) -> DeviceSwitches {
        DeviceSwitches(calculatorCover: defaults.bool(forKey: DisguiseSettings.calculatorCoverKey),
                       faceDown: defaults.bool(forKey: PanicSettings.faceDownKey),
                       shake: defaults.bool(forKey: PanicSettings.shakeKey),
                       panicAction: defaults.string(forKey: PanicSettings.actionKey) ?? PanicAction.lock.rawValue)
    }

    /// Applies the decoy's switches, putting the owner's aside first (once: a second change keeps the first copy).
    static func lend(_ switches: DeviceSwitches, in defaults: UserDefaults = .standard) {
        if defaults.dictionary(forKey: ownerChoicesKey) == nil {
            var owner: [String: Any] = [:]
            for key in switchKeys {
                if let value = defaults.object(forKey: key) { owner[key] = value }
            }
            defaults.set(owner, forKey: ownerChoicesKey)
        }
        defaults.set(switches.calculatorCover, forKey: DisguiseSettings.calculatorCoverKey)
        defaults.set(switches.faceDown, forKey: PanicSettings.faceDownKey)
        defaults.set(switches.shake, forKey: PanicSettings.shakeKey)
        defaults.set(switches.panicAction, forKey: PanicSettings.actionKey)
    }

    /// The real vault is opening: the owner's choices again, including the ones never made.
    static func returnToOwner(in defaults: UserDefaults = .standard) {
        guard let owner = defaults.dictionary(forKey: ownerChoicesKey) else { return }
        for key in switchKeys {
            if let value = owner[key] {
                defaults.set(value, forKey: key)
            } else {
                defaults.removeObject(forKey: key)
            }
        }
        defaults.removeObject(forKey: ownerChoicesKey)
    }

    /// Erase everything: nothing is kept aside any more.
    static func forget(in defaults: UserDefaults = .standard) {
        defaults.removeObject(forKey: ownerChoicesKey)
    }
}
