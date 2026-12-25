// Polling loop for asynchronous jobs (videos, ElevenLabs flows, ComfyUI history).
// Waits `interval` seconds between checks, reports progress, gives up with
// StudioError.timedOut after `timeout` (10 minutes by default), and stops promptly on cancellation.
// A check that fails for a passing reason (connection dropped, 408, 429, 5xx: `StudioRequestFailure.isTransient`)
// is asked again with a growing pause; only the service's own answer, or the deadline, ends the wait.

import Foundation

enum StudioPollResult<Value> {
    /// Still running. `fraction` is 0...1, or -1 when unknown.
    case pending(fraction: Double, status: String)
    case finished(Value)
}

/// The service itself ended the job (it failed, was declined, or is gone), so there is nothing left to wait for.
struct StudioJobEnded: Error {
    let error: Error
}

enum StudioPolling {
    static let defaultInterval: TimeInterval = 5
    static let defaultTimeout: TimeInterval = 600
    /// The longest pause between checks while the connection is bad (a longer `Retry-After` is honoured).
    static let maxBackoff: TimeInterval = 30
    /// How long one status check may stay silent before it counts as dropped.
    static let requestTimeout: TimeInterval = 30

    /// Waits for the job and returns its result. Throws `StudioError.timedOut` at the deadline,
    /// `StudioError.cancelled` when cancelled, otherwise the error that ended the job.
    static func run<Value>(
        every interval: TimeInterval = defaultInterval,
        timeout: TimeInterval = defaultTimeout,
        progress: StudioProgress,
        check: () async throws -> StudioPollResult<Value>
    ) async throws -> Value {
        do {
            return try await wait(every: interval, timeout: timeout, progress: progress, check: check)
        } catch let ended as StudioJobEnded {
            throw ended.error
        }
    }

    /// Like `run`, but an error that ends the job for good arrives as `StudioJobEnded`. After any other error the
    /// job may still be running at the service.
    static func wait<Value>(
        every interval: TimeInterval = defaultInterval,
        timeout: TimeInterval = defaultTimeout,
        progress: StudioProgress,
        check: () async throws -> StudioPollResult<Value>
    ) async throws -> Value {
        let deadline = Date().addingTimeInterval(timeout)
        let pause = max(interval, 0.5)
        var delay = pause
        var failures = 0
        var lastFraction: Double = -1
        while true {
            try await sleep(delay)

            do {
                switch try await check() {
                case .finished(let value):
                    return value
                case .pending(let fraction, let status):
                    lastFraction = fraction
                    progress(fraction, status)
                }
                failures = 0
                delay = pause
            } catch {
                if isCancellation(error) { throw StudioError.cancelled }
                let failure = error as? StudioRequestFailure
                guard let failure, failure.isTransient else {
                    throw StudioJobEnded(error: failure?.error ?? error)
                }
                failures += 1
                delay = backoff(after: failures, interval: pause, retryAfter: failure.retryAfter)
                progress(lastFraction, "Connection problem. Still waiting…")
            }

            if Date().addingTimeInterval(delay) > deadline {
                throw StudioError.timedOut
            }
        }
    }

    /// Doubles from `interval` up to `maxBackoff`, and never asks before the service said to.
    static func backoff(after failures: Int, interval: TimeInterval, retryAfter: TimeInterval?) -> TimeInterval {
        let doublings = Double(min(max(failures - 1, 0), 10))
        let grown = min(interval * pow(2, doublings), max(maxBackoff, interval))
        return max(grown, retryAfter ?? 0)
    }

    static func sleep(_ seconds: TimeInterval) async throws {
        do {
            try await Task.sleep(nanoseconds: UInt64(max(seconds, 0) * 1_000_000_000))
        } catch {
            throw StudioError.cancelled
        }
        if Task.isCancelled { throw StudioError.cancelled }
    }

    static func isCancellation(_ error: Error) -> Bool {
        if Task.isCancelled || error is CancellationError { return true }
        let plain = (error as? StudioRequestFailure)?.error ?? (error as? StudioError)
        if let plain, case .cancelled = plain { return true }
        return false
    }
}
