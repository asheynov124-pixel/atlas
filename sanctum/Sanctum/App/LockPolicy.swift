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

    /// Locking this long before iOS's background allowance runs out leaves tearDown time to finish.
    static let backgroundSafetyMargin: TimeInterval = 5

    /// How long a grace period may keep the vault open in the background (PRIV-3, CK-6). A suspended process must
    /// never hold the MasterKey, so the vault locks a few seconds before the background time iOS granted runs out,
    /// even if the chosen grace period is longer. `backgroundTimeRemaining` is `UIApplication`'s value; an unknown
    /// (infinite or foreground-sized) value leaves the grace period alone and the expiration handler locks instead.
    static func lockDelayInBackground(graceSeconds: Int, backgroundTimeRemaining: TimeInterval) -> TimeInterval {
        let grace = TimeInterval(max(0, graceSeconds))
        guard backgroundTimeRemaining.isFinite, backgroundTimeRemaining < 1_000_000 else { return grace }
        return min(grace, max(0, backgroundTimeRemaining - backgroundSafetyMargin))
    }
}

/// Whether a vault that has just been unlocked may be opened now (LOCK-12). An unlock that finishes while the app is
/// in the background, or while the screen is recorded with "Lock when screen recording" on, must not open a session.
enum SessionOpenPolicy {
    enum Decision: Equatable {
        case open
        /// The scene is inactive (the Face ID or passcode sheet is still going away): open once it is active again.
        case waitUntilActive
        /// The app is in the background: lock again.
        case lockInBackground
        /// The screen is being recorded or mirrored and the owner asked Sanctum to lock then.
        case lockForScreenCapture
    }

    /// Onboarding is exempt: its one-time Recovery Key step must survive a trip out of the app (LOCK-09).
    static func decide(isCompletingOnboarding: Bool, sceneIsActive: Bool, sceneIsInBackground: Bool,
                       isScreenCaptured: Bool, locksOnScreenCapture: Bool) -> Decision {
        if isCompletingOnboarding { return .open }
        if sceneIsInBackground { return .lockInBackground }
        if isScreenCaptured && locksOnScreenCapture { return .lockForScreenCapture }
        if !sceneIsActive { return .waitUntilActive }
        return .open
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
