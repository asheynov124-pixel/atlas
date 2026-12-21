import Foundation

/// Process-wide motion switches.
///
/// `-SanctumStillMotion` (used by the UI screenshot tour) freezes perpetual ambient animation. An app that never
/// stops animating never reports "idle" to XCUITest, which then waits on every query and can fail to terminate it.
enum MotionPolicy {
    static let isStill: Bool = ProcessInfo.processInfo.arguments.contains("-SanctumStillMotion")
}
