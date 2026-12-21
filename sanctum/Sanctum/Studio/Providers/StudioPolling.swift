// Polling loop for asynchronous jobs (videos, ElevenLabs flows, ComfyUI history).
// Waits `interval` seconds between checks, reports progress, gives up with
// StudioError.timedOut after `timeout` (10 minutes by default), and stops promptly on cancellation.

import Foundation

enum StudioPollResult<Value> {
    /// Still running. `fraction` is 0...1, or -1 when unknown.
    case pending(fraction: Double, status: String)
    case finished(Value)
}

enum StudioPolling {
    static let defaultInterval: TimeInterval = 5
    static let defaultTimeout: TimeInterval = 600

    static func run<Value>(
        every interval: TimeInterval = defaultInterval,
        timeout: TimeInterval = defaultTimeout,
        progress: StudioProgress,
        check: () async throws -> StudioPollResult<Value>
    ) async throws -> Value {
        let deadline = Date().addingTimeInterval(timeout)
        let nanoseconds = UInt64(max(interval, 0.5) * 1_000_000_000)
        while true {
            do {
                try await Task.sleep(nanoseconds: nanoseconds)
            } catch {
                throw StudioError.cancelled
            }
            if Task.isCancelled { throw StudioError.cancelled }

            switch try await check() {
            case .finished(let value):
                return value
            case .pending(let fraction, let status):
                progress(fraction, status)
            }

            if Date().addingTimeInterval(interval) > deadline {
                throw StudioError.timedOut
            }
        }
    }
}
