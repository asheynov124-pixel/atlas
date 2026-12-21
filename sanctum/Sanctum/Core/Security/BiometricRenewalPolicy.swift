import Foundation

/// What to do with the Face ID / Touch ID copy of the MasterKey after a primary unlock (CK-2).
/// Pure, so the decision is covered by unit tests without a device; `LockManager.renewBiometricCopyIfNeeded`
/// applies it.
enum BiometricRenewalPolicy {
    enum Decision: Equatable {
        /// The user doesn't want biometric unlock: leave everything as it is.
        case nothing
        /// The copy is present, uses the current policy and the enrolment hasn't changed.
        case keep
        /// Store a fresh `.biometryCurrentSet` copy without asking. Only when the enrolment is known to be unchanged,
        /// or when an existing copy from an older build (`.biometryAny`) is being tightened.
        case restore
        /// The enrolled faces or fingers changed, or a missing copy can't be shown to be safe to re-create:
        /// turn biometric unlock off and tell the owner, who turns it on again explicitly.
        case turnOffAndNotify
    }

    /// - Parameters:
    ///   - wanted: the user turned biometric unlock on and hasn't turned it off.
    ///   - itemPresent: the Keychain copy still exists.
    ///   - storedState: the enrolment fingerprint recorded when the copy was stored (nil for older installs).
    ///   - currentState: today's fingerprint in the same format (nil when biometry can't be evaluated right now).
    ///   - policyIsCurrent: the copy was stored with `.biometryCurrentSet`.
    static func decide(wanted: Bool, itemPresent: Bool, storedState: Data?, currentState: Data?,
                       policyIsCurrent: Bool) -> Decision {
        guard wanted else { return .nothing }
        // A changed enrolment never gets a new copy, whether or not the old one is still there: a face added by
        // someone who knows the iPhone passcode must not inherit the vault (CK-2).
        if let storedState, let currentState, storedState != currentState { return .turnOffAndNotify }
        if itemPresent {
            // Tightening an older .biometryAny copy is strictly safer than leaving it readable by any future face.
            return policyIsCurrent ? .keep : .restore
        }
        // The copy is gone (iOS removes .biometryCurrentSet items when enrolment changes). Re-create it only when
        // the enrolment is provably the one it was stored under.
        let verifiedUnchanged = storedState != nil && storedState == currentState
        return verifiedUnchanged ? .restore : .turnOffAndNotify
    }
}
