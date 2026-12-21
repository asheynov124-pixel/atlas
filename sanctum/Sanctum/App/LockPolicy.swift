import Foundation

// Pure decisions behind auto-lock, the privacy shield and the Face ID auto-prompt.
// AppModel drives them; SanctumTests/AppShellTests covers them without a device.

/// When an unlocked vault locks because the app left the foreground.
enum AutoLockPolicy {
    /// With no grace period the vault locks as soon as the app enters the background.
    static func locksImmediatelyOnBackground(graceSeconds: Int) -> Bool {
        graceSeconds <= 0
    }

    /// On return to `.active`: lock (before the privacy shield comes down) when the vault is open, onboarding
    /// is not showing its one-time Recovery Key (LOCK-09), and the grace period has run out. The timestamp is
    /// what enforces the delay: a suspended app runs no timers (PRIV-3).
    static func shouldLockOnReturn(backgroundedAt: Date?, now: Date, graceSeconds: Int,
                                   isUnlocked: Bool, isCompletingOnboarding: Bool) -> Bool {
        guard let backgroundedAt, isUnlocked, !isCompletingOnboarding else { return false }
        return now.timeIntervalSince(backgroundedAt) >= Double(max(0, graceSeconds))
    }
}

/// Face ID auto-prompt on the lock screen: at most once per lock event or foreground activation, only while
/// the app is active, and never again right after the vault failed to open (LOCK-10, LOCK-11).
/// Tapping the Face ID key on the keypad is not gated.
struct BiometricAutoPromptGate: Equatable {
    private(set) var isArmed = true

    /// A lock, or a new trip to the background: the next activation may prompt once.
    mutating func arm() { isArmed = true }

    /// The vault failed to open: do not prompt again until the user leaves and comes back.
    mutating func disarm() { isArmed = false }

    /// True once per arming, and only while the app is active (a prompt in the background just fails).
    mutating func consume(appIsActive: Bool) -> Bool {
        guard isArmed, appIsActive else { return false }
        isArmed = false
        return true
    }
}

/// Whether the privacy shield covers the app (PRIV-1, LOCK-01).
struct PrivacyShieldState: Equatable {
    /// Set when the scene leaves `.active` while something private is on screen; cleared only on return to
    /// `.active`. A lock in the background therefore keeps the shield up until the lock screen is in place.
    private(set) var isLatched = false

    mutating func update(sceneIsActive: Bool, showsPrivateContent: Bool) {
        if sceneIsActive {
            isLatched = false
        } else if showsPrivateContent {
            isLatched = true
        }
    }

    /// The lock screen, splash and early onboarding are never covered: the Face ID sheet makes the scene
    /// inactive, and covering them would only flash the shield behind the system prompt.
    func isVisible(sceneIsActive: Bool, showsPrivateContent: Bool, hidesForCapture: Bool) -> Bool {
        (!sceneIsActive && isLatched) || (hidesForCapture && showsPrivateContent)
    }
}
