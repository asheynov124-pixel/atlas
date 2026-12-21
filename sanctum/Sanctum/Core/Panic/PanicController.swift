import Foundation
import SwiftUI
import UIKit
import CoreMotion
import Observation

extension Notification.Name {
    /// Posted by `PanicDetectingWindow` when the phone is shaken. Anything else may post it to trigger
    /// the shake panic (it is honoured only while the shake trigger is on).
    static let sanctumPanic = Notification.Name("sanctum.panic")
}

/// What a panic does.
enum PanicAction: String, CaseIterable, Identifiable, Sendable {
    /// Locks Sanctum at once.
    case lock
    /// Locks, then opens the decoy vault straight away, so the screen shows something harmless.
    case decoy

    var id: String { rawValue }

    var title: String {
        switch self {
        case .lock: return "Lock Sanctum"
        case .decoy: return "Switch to the decoy vault"
        }
    }

    var detail: String {
        switch self {
        case .lock: return "The lock screen appears, as if you had locked it yourself."
        case .decoy: return "Your real vault locks and the decoy opens in its place, already unlocked."
        }
    }
}

/// What set a panic off.
enum PanicTrigger: String, Sendable {
    case faceDown
    case shake
    case manual
}

/// Panic preferences (UserDefaults; they must work before the vault's encrypted settings are loaded).
enum PanicSettings {
    static let faceDownKey = "panic.faceDown"
    static let shakeKey = "panic.shake"
    static let actionKey = "panic.action"

    static var isFaceDownEnabled: Bool {
        get { UserDefaults.standard.bool(forKey: faceDownKey) }
        set { UserDefaults.standard.set(newValue, forKey: faceDownKey) }
    }

    static var isShakeEnabled: Bool {
        get { UserDefaults.standard.bool(forKey: shakeKey) }
        set { UserDefaults.standard.set(newValue, forKey: shakeKey) }
    }

    static var action: PanicAction {
        get { PanicAction(rawValue: UserDefaults.standard.string(forKey: actionKey) ?? "") ?? .lock }
        set { UserDefaults.standard.set(newValue.rawValue, forKey: actionKey) }
    }

    /// Erase everything: back to the defaults (no gesture, action "lock").
    static func resetToDefaults() {
        for key in [faceDownKey, shakeKey, actionKey] { UserDefaults.standard.removeObject(forKey: key) }
    }
}

/// The lock-manager side of the decoy panic. `LockManager` adopts it once the additions in
/// INTEGRATION-disguise-fun.md are in; until then `PanicController` finds no handler and falls back to `.lock`.
@MainActor
protocol PanicLockHandling: AnyObject {
    /// A panic copy of the decoy master key is in the Keychain (this device only).
    var isPanicDecoyEnabled: Bool { get }
    /// Stores the panic copy. Needs the primary vault unlocked and a decoy set up.
    func enablePanicDecoy() throws
    /// Deletes the panic copy.
    func disablePanicDecoy()
    /// Opens the decoy slot from the panic copy without a PIN. Must not suspend before the session is set, so
    /// the lock screen is never drawn in between.
    func unlockDecoyForPanic() async -> Bool
}

// MARK: - Motion detection (pure, testable)

/// Turns device-motion samples into panic triggers.
///
/// - Face down: gravity z above 0.9 (screen towards the floor) for 0.6 s. It fires once, then re-arms only after
///   the phone has been turned back up (z below 0.5). After `reset()` it starts disarmed, so a phone that is
///   already lying face down never fires on its own.
/// - Shake: three peaks of user acceleration above 2.2 g, at least 0.08 s apart, within 0.9 s.
struct PanicMotionDetector: Sendable {
    var faceDownThreshold: Double = 0.9
    var faceDownRearm: Double = 0.5
    var faceDownHold: TimeInterval = 0.6
    var shakePeak: Double = 2.2
    var shakePeaksNeeded: Int = 3
    var shakeWindow: TimeInterval = 0.9
    var shakeMinGap: TimeInterval = 0.08

    private var faceDownSince: TimeInterval? = nil
    private var faceDownArmed = false
    private var peakTimes: [TimeInterval] = []
    private var isAbovePeak = false

    init() {}

    mutating func reset() {
        faceDownSince = nil
        faceDownArmed = false
        peakTimes = []
        isAbovePeak = false
    }

    /// - Parameters:
    ///   - gravityZ: `CMDeviceMotion.gravity.z` (−1 lying face up, +1 face down).
    ///   - acceleration: magnitude of `CMDeviceMotion.userAcceleration`, in g.
    ///   - timestamp: sample time in seconds (monotonic).
    mutating func process(gravityZ: Double, acceleration: Double, timestamp: TimeInterval,
                          faceDownEnabled: Bool, shakeEnabled: Bool) -> PanicTrigger? {
        if shakeEnabled, processShake(acceleration: acceleration, timestamp: timestamp) {
            return .shake
        }
        if !shakeEnabled {
            peakTimes = []
            isAbovePeak = false
        }
        guard faceDownEnabled else {
            faceDownSince = nil
            return nil
        }
        if gravityZ > faceDownThreshold {
            guard faceDownArmed else { return nil }
            if let since = faceDownSince {
                if timestamp - since >= faceDownHold {
                    faceDownArmed = false
                    faceDownSince = nil
                    return .faceDown
                }
            } else {
                faceDownSince = timestamp
            }
        } else {
            faceDownSince = nil
            if gravityZ < faceDownRearm { faceDownArmed = true }
        }
        return nil
    }

    private mutating func processShake(acceleration: Double, timestamp: TimeInterval) -> Bool {
        if acceleration > shakePeak {
            if !isAbovePeak {
                isAbovePeak = true
                if let last = peakTimes.last, timestamp - last < shakeMinGap { return false }
                peakTimes.append(timestamp)
            }
        } else if acceleration < shakePeak * 0.6 {
            isAbovePeak = false
        }
        peakTimes.removeAll { timestamp - $0 > shakeWindow }
        if peakTimes.count >= shakePeaksNeeded {
            peakTimes = []
            return true
        }
        return false
    }
}

// MARK: - Controller

/// Watches for a panic while the vault is open and the app is in front, and acts on it: lock, or swap to the
/// decoy. A soft haptic is the only feedback; nothing flashes on screen.
@MainActor
@Observable
final class PanicController {
    static let shared = PanicController()

    /// Device-motion updates are running.
    private(set) var isMonitoring = false

    @ObservationIgnored private weak var app: AppModel?
    @ObservationIgnored private let motion = CMMotionManager()
    @ObservationIgnored private var detector = PanicMotionDetector()
    @ObservationIgnored private var isSceneActive = true
    @ObservationIgnored private var faceDownEnabled = false
    @ObservationIgnored private var shakeEnabled = false
    @ObservationIgnored private var lastFired: Date = .distantPast
    @ObservationIgnored private var isHandling = false
    @ObservationIgnored private var shakeObserver: NSObjectProtocol? = nil

    /// Triggers closer together than this are ignored (a shake and the UIKit shake event, a bouncing phone).
    private static let debounce: TimeInterval = 3

    init() {}

    /// Call once with the app model (the `sanctumPanicMonitor()` modifier does).
    func configure(app: AppModel) {
        self.app = app
        if shakeObserver == nil {
            shakeObserver = NotificationCenter.default.addObserver(forName: .sanctumPanic, object: nil,
                                                                   queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    guard let self, PanicSettings.isShakeEnabled else { return }
                    self.trigger(.shake)
                }
            }
        }
        refresh()
    }

    /// Re-reads the settings and starts or stops motion updates.
    func refresh() {
        let vaultFaceDown = app?.store?.settings.lockWhenFaceDown ?? false
        faceDownEnabled = PanicSettings.isFaceDownEnabled || vaultFaceDown
        shakeEnabled = PanicSettings.isShakeEnabled
        let unlocked = app?.isUnlocked ?? false
        let onboarding = app?.isCompletingOnboarding ?? false
        if unlocked && !onboarding && isSceneActive && (faceDownEnabled || shakeEnabled) {
            startMotion()
        } else {
            stopMotion()
        }
    }

    func scenePhaseChanged(_ phase: ScenePhase) {
        isSceneActive = phase == .active
        refresh()
    }

    /// Runs the panic now (also used by the face-down and shake detectors).
    func trigger(_ trigger: PanicTrigger) {
        guard let app, app.isUnlocked, !app.isCompletingOnboarding, !isHandling else { return }
        let now = Date()
        guard now.timeIntervalSince(lastFired) >= Self.debounce else { return }
        lastFired = now

        // The vault-settings "Lock when face down" switch always means lock, even with the decoy action chosen.
        let action: PanicAction
        if trigger == .faceDown && !PanicSettings.isFaceDownEnabled {
            action = .lock
        } else {
            action = PanicSettings.action
        }
        isHandling = true
        Task { @MainActor [weak self] in
            await self?.perform(action, app: app)
            self?.isHandling = false
        }
    }

    // MARK: Actions

    private func perform(_ action: PanicAction, app: AppModel) async {
        var transaction = Transaction()
        transaction.disablesAnimations = true

        switch action {
        case .lock:
            softHaptic()
            withTransaction(transaction) { app.lockNow() }
        case .decoy:
            // Already showing the decoy: that is the safe state, leave it alone.
            if app.lock.session?.slot == .decoy { return }
            softHaptic()
            guard app.lock.hasDecoy, let handler = Self.lockHandler(for: app), handler.isPanicDecoyEnabled else {
                withTransaction(transaction) { app.lockNow() }
                return
            }
            // No suspension between these two calls (see PanicLockHandling), so the lock screen never renders.
            withTransaction(transaction) { app.lockNow() }
            let opened = await handler.unlockDecoyForPanic()
            guard opened else { return }   // stays on the lock screen
            await app.didUnlock()
        }
    }

    /// The decoy handler, once LockManager adopts `PanicLockHandling`.
    static func lockHandler(for app: AppModel) -> (any PanicLockHandling)? {
        (app.lock as AnyObject) as? any PanicLockHandling
    }

    private func softHaptic() {
        let generator = UIImpactFeedbackGenerator(style: .soft)
        generator.impactOccurred(intensity: 0.5)
    }

    // MARK: Motion

    private func startMotion() {
        guard !motion.isDeviceMotionActive, motion.isDeviceMotionAvailable else { return }
        detector.reset()
        motion.deviceMotionUpdateInterval = 1.0 / 30.0
        motion.startDeviceMotionUpdates(to: OperationQueue.main) { [weak self] data, _ in
            guard let data else { return }
            let gravityZ = data.gravity.z
            let user = data.userAcceleration
            let magnitude = (user.x * user.x + user.y * user.y + user.z * user.z).squareRoot()
            let timestamp = data.timestamp
            MainActor.assumeIsolated {
                self?.handleSample(gravityZ: gravityZ, acceleration: magnitude, timestamp: timestamp)
            }
        }
        isMonitoring = true
    }

    private func stopMotion() {
        if motion.isDeviceMotionActive { motion.stopDeviceMotionUpdates() }
        detector.reset()
        isMonitoring = false
    }

    private func handleSample(gravityZ: Double, acceleration: Double, timestamp: TimeInterval) {
        guard let fired = detector.process(gravityZ: gravityZ, acceleration: acceleration, timestamp: timestamp,
                                           faceDownEnabled: faceDownEnabled, shakeEnabled: shakeEnabled) else { return }
        trigger(fired)
    }
}

// MARK: - Shake from UIKit

/// A window that turns the system shake gesture into `.sanctumPanic`.
///
/// SwiftUI's `WindowGroup` makes its own windows, so this is only used where the app supplies its windows
/// (a UIKit scene delegate). The CoreMotion detector in `PanicController` covers the SwiftUI app as it is.
/// Install: in `scene(_:willConnectTo:options:)`, `let window = PanicDetectingWindow(windowScene: scene)`,
/// set its `rootViewController`, then `makeKeyAndVisible()`.
final class PanicDetectingWindow: UIWindow {
    override func motionEnded(_ motion: UIEvent.EventSubtype, with event: UIEvent?) {
        if motion == .motionShake {
            NotificationCenter.default.post(name: .sanctumPanic, object: nil)
        }
        super.motionEnded(motion, with: event)
    }
}

// MARK: - SwiftUI hook

extension View {
    /// Starts and stops panic detection with the lock state, scene phase and settings. Apply once, on RootView.
    func sanctumPanicMonitor() -> some View {
        modifier(PanicMonitorModifier())
    }
}

private struct PanicMonitorModifier: ViewModifier {
    @Environment(AppModel.self) private var app
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage(PanicSettings.faceDownKey) private var faceDown = false
    @AppStorage(PanicSettings.shakeKey) private var shake = false

    func body(content: Content) -> some View {
        content
            .onAppear {
                PanicController.shared.configure(app: app)
                PanicController.shared.scenePhaseChanged(scenePhase)
            }
            .onChange(of: app.isUnlocked) { _, _ in PanicController.shared.refresh() }
            .onChange(of: app.store != nil) { _, _ in PanicController.shared.refresh() }
            .onChange(of: app.store?.settings.lockWhenFaceDown ?? false) { _, _ in PanicController.shared.refresh() }
            .onChange(of: scenePhase) { _, phase in PanicController.shared.scenePhaseChanged(phase) }
            .onChange(of: faceDown) { _, _ in PanicController.shared.refresh() }
            .onChange(of: shake) { _, _ in PanicController.shared.refresh() }
    }
}
