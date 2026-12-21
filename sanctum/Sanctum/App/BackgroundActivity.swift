import UIKit

/// A short stretch of background execution (`beginBackgroundTask`), so a lock that starts as the app leaves
/// the foreground can finish wiping before iOS suspends the process (PRIV-3).
@MainActor
final class BackgroundActivity {
    private var identifier: UIBackgroundTaskIdentifier = .invalid

    /// - Parameter onExpiration: runs on the main thread just before iOS's background allowance runs out, before
    ///   the task is ended. Keep it short and synchronous: the process is suspended right afterwards.
    init(name: String, onExpiration: (@MainActor () -> Void)? = nil) {
        identifier = UIApplication.shared.beginBackgroundTask(withName: name) { [weak self] in
            MainActor.assumeIsolated {
                onExpiration?()
                self?.end()
                return
            }
        }
    }

    /// False when iOS granted no background time at all (or the task has ended).
    var isRunning: Bool { identifier != .invalid }

    /// Idempotent.
    func end() {
        guard identifier != .invalid else { return }
        let finished = identifier
        identifier = .invalid
        UIApplication.shared.endBackgroundTask(finished)
    }
}
