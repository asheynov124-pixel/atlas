// Jobs a cloud service bills when they are created (Grok Imagine videos, ElevenLabs flows).
// The create call is sent once and never repeated. When the wait stops before the service answered (cancelled,
// Sanctum locked, timed out, connection lost), the job's id is remembered, and running the same request again in the
// same vault picks that job up instead of paying for a new one.

import CryptoKit
import Foundation

/// A job that was created and not collected yet.
struct StudioWaitingJob: Equatable, Sendable {
    let id: String
    let createdAt: Date
    /// Waits that ended without the result, cancellations not counted.
    var failures = 0
}

/// Uncollected jobs, in memory only: gone when Sanctum quits, never written to disk, never listed anywhere.
/// It holds the service's own job id and a one-way digest of the request, no prompt, photo or key. Kept per vault
/// slot, so one vault never collects what another one started.
final class StudioJobMemory: @unchecked Sendable {
    struct Key: Hashable, Sendable {
        let slot: VaultSlot
        let digest: String
    }

    static let shared = StudioJobMemory()
    /// Services keep finished files for a limited time only.
    static let lifetime: TimeInterval = 2 * 60 * 60
    /// A job that couldn't be collected this many times is given up, so the next try starts a new one.
    static let maxFailures = 3

    private let lock = NSLock()
    private var waiting: [Key: [StudioWaitingJob]] = [:]

    /// The same request, to the same service, on the same account. `count` is left out: every image is its own job.
    static func key(providerID: String, slot: VaultSlot, apiKey: String, request: StudioRequest) -> Key {
        var hash = SHA256()
        func add(_ data: Data) {
            // Length first, so neighbouring fields can't run into each other.
            hash.update(data: Data("\(data.count):".utf8))
            hash.update(data: data)
        }
        func add(_ text: String?) { add(Data((text ?? "").utf8)) }
        add(providerID)
        add(apiKey)
        add(request.capability.rawValue)
        add(request.modelID)
        add(request.prompt)
        add(request.negativePrompt)
        add(request.aspect.rawValue)
        add(request.seed.map { String($0) })
        add(request.durationSeconds.map { String($0) })
        for image in request.inputImages { add(image) }
        let digest = hash.finalize().map { String(format: "%02x", $0) }.joined()
        return Key(slot: slot, digest: digest)
    }

    /// Takes the oldest job waiting for `key`, so two runs never collect the same one.
    func claim(_ key: Key, now: Date = Date()) -> StudioWaitingJob? {
        lock.lock()
        defer { lock.unlock() }
        var jobs = (waiting[key] ?? []).filter { now.timeIntervalSince($0.createdAt) < Self.lifetime }
        let job = jobs.isEmpty ? nil : jobs.removeFirst()
        waiting[key] = jobs.isEmpty ? nil : jobs
        return job
    }

    func keep(_ job: StudioWaitingJob, for key: Key) {
        guard job.failures < Self.maxFailures else { return }
        lock.lock()
        defer { lock.unlock() }
        waiting[key, default: []].append(job)
    }

    /// Forgets what one vault started.
    func clear(slot: VaultSlot) {
        lock.lock()
        defer { lock.unlock() }
        waiting = waiting.filter { $0.key.slot != slot }
    }
}

enum StudioJobs {
    /// Collects the job already waiting for `key`, or creates one. `collect` waits with `StudioPolling.wait` and
    /// downloads the result; the job is forgotten once it returned, or once the service ended it.
    static func run<Value>(
        key: StudioJobMemory.Key,
        memory: StudioJobMemory = .shared,
        create: () async throws -> String,
        collect: (String) async throws -> Value
    ) async throws -> Value {
        var job: StudioWaitingJob
        if let earlier = memory.claim(key) {
            job = earlier
        } else {
            job = StudioWaitingJob(id: try await create(), createdAt: Date())
        }
        do {
            return try await collect(job.id)
        } catch let ended as StudioJobEnded {
            throw ended.error
        } catch {
            if !StudioPolling.isCancellation(error) { job.failures += 1 }
            memory.keep(job, for: key)
            throw error
        }
    }
}
