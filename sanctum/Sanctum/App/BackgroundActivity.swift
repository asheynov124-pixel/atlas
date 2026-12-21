import UIKit

/// A short stretch of background execution (`beginBackgroundTask`), so a lock that starts as the app leaves
/// the foreground can finish wiping before iOS suspends the process (PRIV-3).
@MainActor
final class BackgroundActivity {
    private var identifier: UIBackgroundTaskIdentifier = .invalid

    init(name: String) {
        identifier = UIApplication.shared.beginBackgroundTask(withName: name) { [weak self] in
            self?.end()
        }
    }

    /// Idempotent.
    func end() {
        guard identifier != .invalid else { return }
        let finished = identifier
        identifier = .invalid
        UIApplication.shared.endBackgroundTask(finished)
    }
}
