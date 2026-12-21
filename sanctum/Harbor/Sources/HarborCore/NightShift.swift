import Foundation
import CryptoKit

// MARK: - Wire types

public struct NightShiftStyle: Codable, Equatable, Sendable {
    public var prompt: String
    public var negativePrompt: String
    public var strength: Double
    public var steps: Int
    public var guidance: Double
    public var seed: Int
    public var model: String

    public init(prompt: String, negativePrompt: String = "", strength: Double = 0.45, steps: Int = 24,
                guidance: Double = 5.5, seed: Int = -1, model: String = "") {
        self.prompt = prompt
        self.negativePrompt = negativePrompt
        self.strength = strength
        self.steps = steps
        self.guidance = guidance
        self.seed = seed
        self.model = model
    }

    enum CodingKeys: String, CodingKey { case prompt, negativePrompt, strength, steps, guidance, seed, model }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        prompt = try c.decodeIfPresent(String.self, forKey: .prompt) ?? ""
        negativePrompt = try c.decodeIfPresent(String.self, forKey: .negativePrompt) ?? ""
        strength = try c.decodeIfPresent(Double.self, forKey: .strength) ?? 0.45
        steps = try c.decodeIfPresent(Int.self, forKey: .steps) ?? 24
        guidance = try c.decodeIfPresent(Double.self, forKey: .guidance) ?? 5.5
        seed = try c.decodeIfPresent(Int.self, forKey: .seed) ?? -1
        model = try c.decodeIfPresent(String.self, forKey: .model) ?? ""
    }

    /// Keeps values inside ranges Draw Things accepts.
    public var clamped: NightShiftStyle {
        var style = self
        style.strength = strength.isFinite ? min(max(strength, 0), 1) : 0.45
        style.steps = min(max(steps, 1), 150)
        style.guidance = guidance.isFinite ? min(max(guidance, 0), 50) : 5.5
        style.seed = seed < -1 ? -1 : min(seed, Int(UInt32.max))
        return style
    }
}

public struct NightShiftItem: Codable, Equatable, Sendable {
    public var id: UUID
    public var jpegBase64: String

    public init(id: UUID, jpegBase64: String) {
        self.id = id
        self.jpegBase64 = jpegBase64
    }
}

public struct NightShiftRequest: Codable, Equatable, Sendable {
    /// Optional id chosen by the phone (a lowercase UUID). With it, submitting is idempotent: resending the
    /// same job (say, after a lost response) returns the existing job instead of queueing a second one.
    public var jobID: String?
    public var vault: String
    public var recipientPublicKey: String
    public var style: NightShiftStyle
    public var items: [NightShiftItem]

    public init(jobID: String? = nil, vault: String, recipientPublicKey: String, style: NightShiftStyle,
                items: [NightShiftItem]) {
        self.jobID = jobID
        self.vault = vault
        self.recipientPublicKey = recipientPublicKey
        self.style = style
        self.items = items
    }
}

public enum JobStatus: String, Codable, Sendable {
    case queued, running, done, failed, cancelled
    public var isFinished: Bool { self == .done || self == .failed || self == .cancelled }
}

public struct JobSnapshot: Codable, Equatable, Sendable {
    public var status: JobStatus
    public var done: Int
    public var total: Int
    public var message: String
}

public struct JobCreated: Codable, Equatable, Sendable {
    public var jobID: String
}

public struct NightShiftError: Error, Equatable {
    public var status: Int
    public var message: String
    public init(_ status: Int, _ message: String) {
        self.status = status
        self.message = message
    }
}

// MARK: - Queue

/// The night shift: one worker, jobs in memory only, items restyled one at a time through Draw Things,
/// every result sealed (SNX1) to the job's recipient key and written to the vault's inbox.
/// Plaintext inputs never touch disk and are dropped as soon as their job ends.
public actor NightShiftQueue {
    public static let maxItemsPerJob = 500
    public static let maxPendingJobs = 20
    public static let maxDecodedImageBytes = 32 * 1024 * 1024
    static let finishedJobLifetime: TimeInterval = 24 * 3600

    private final class Job {
        let id: UUID
        let vault: VaultID
        let recipientPublicKey: Data
        let style: NightShiftStyle
        var inputs: [(id: UUID, image: Data, size: PixelSize)]
        let total: Int
        var status: JobStatus = .queued
        var done = 0
        var failedItems = 0
        var message = "Waiting for the night shift"
        var cancelRequested = false
        var finishedAt: Date?

        init(id: UUID, vault: VaultID, recipientPublicKey: Data, style: NightShiftStyle,
             inputs: [(id: UUID, image: Data, size: PixelSize)]) {
            self.id = id
            self.vault = vault
            self.recipientPublicKey = recipientPublicKey
            self.style = style
            self.inputs = inputs
            self.total = inputs.count
        }

        var snapshot: JobSnapshot {
            JobSnapshot(status: status, done: done, total: total, message: message)
        }
    }

    private let inbox: InboxStore
    private let drawThingsURL: @Sendable () -> String
    private var jobs: [UUID: Job] = [:]
    private var queue: [UUID] = []
    private var worker: Task<Void, Never>?
    private var currentGeneration: Task<Data, Error>?
    private var shuttingDown = false

    public init(inbox: InboxStore, drawThingsURL: @escaping @Sendable () -> String) {
        self.inbox = inbox
        self.drawThingsURL = drawThingsURL
    }

    /// Validates and queues a job. Throws `NightShiftError` with an HTTP status for bad input.
    public func submit(_ request: NightShiftRequest) throws -> UUID {
        guard !shuttingDown else { throw NightShiftError(503, "Harbor is shutting down") }
        pruneFinished()
        var chosenID: UUID?
        if let given = request.jobID {
            guard let id = UUID(uuidString: given) else { throw NightShiftError(400, "Invalid job id") }
            // The same job sent again: hand back the one already queued, running or finished.
            if jobs[id] != nil { return id }
            chosenID = id
        }
        guard let vault = VaultID(request.vault) else { throw NightShiftError(400, "Invalid vault id") }
        guard let key = Data(base64Encoded: request.recipientPublicKey), key.count == 32,
              (try? Curve25519.KeyAgreement.PublicKey(rawRepresentation: key)) != nil else {
            throw NightShiftError(400, "recipientPublicKey must be a base64 raw X25519 key (32 bytes)")
        }
        guard !request.items.isEmpty else { throw NightShiftError(400, "The job has no items") }
        guard request.items.count <= NightShiftQueue.maxItemsPerJob else {
            throw NightShiftError(413, "A job can hold at most \(NightShiftQueue.maxItemsPerJob) items")
        }
        let pending = jobs.values.filter { !$0.status.isFinished }.count
        guard pending < NightShiftQueue.maxPendingJobs else {
            throw NightShiftError(429, "The night shift already has \(pending) jobs waiting")
        }

        var inputs: [(id: UUID, image: Data, size: PixelSize)] = []
        inputs.reserveCapacity(request.items.count)
        for item in request.items {
            guard let image = Data(base64Encoded: item.jpegBase64, options: .ignoreUnknownCharacters),
                  !image.isEmpty, image.count <= NightShiftQueue.maxDecodedImageBytes,
                  let size = ImageSize.of(image) else {
                throw NightShiftError(400, "Item \(item.id.lowercasedString) isn't a JPEG or PNG")
            }
            inputs.append((item.id, image, size))
        }

        let job = Job(id: chosenID ?? UUID(), vault: vault, recipientPublicKey: key, style: request.style.clamped, inputs: inputs)
        jobs[job.id] = job
        queue.append(job.id)
        startWorkerIfNeeded()
        return job.id
    }

    public func snapshot(_ id: UUID) -> JobSnapshot? {
        jobs[id]?.snapshot
    }

    /// Cancels a queued or running job. False if the id is unknown.
    public func cancel(_ id: UUID) -> Bool {
        guard let job = jobs[id] else { return false }
        guard !job.status.isFinished else { return true }
        job.cancelRequested = true
        if job.status == .queued {
            finish(job, status: .cancelled, message: "Cancelled")
            queue.removeAll { $0 == id }
        } else {
            job.message = "Cancelling"
            currentGeneration?.cancel()
        }
        return true
    }

    /// Stops the worker and drops every job's plaintext.
    public func shutdown() {
        shuttingDown = true
        for job in jobs.values where !job.status.isFinished {
            job.cancelRequested = true
            if job.status == .queued { finish(job, status: .cancelled, message: "Harbor stopped") }
        }
        queue.removeAll()
        currentGeneration?.cancel()
        worker?.cancel()
    }

    public var activeJobCount: Int {
        jobs.values.filter { !$0.status.isFinished }.count
    }

    // MARK: Worker

    private func startWorkerIfNeeded() {
        guard worker == nil else { return }
        worker = Task { [weak self] in
            await self?.runLoop()
        }
    }

    private func runLoop() async {
        while !shuttingDown, let id = nextQueued() {
            guard let job = jobs[id] else { continue }
            await run(job)
        }
        worker = nil
        // A job may have arrived while the last one was finishing.
        if !shuttingDown, !queue.isEmpty { startWorkerIfNeeded() }
    }

    private func nextQueued() -> UUID? {
        while !queue.isEmpty {
            let id = queue.removeFirst()
            if let job = jobs[id], job.status == .queued { return id }
        }
        return nil
    }

    private func run(_ job: Job) async {
        job.status = .running
        job.message = "Starting"
        guard let client = DrawThingsClient(string: drawThingsURL()) else {
            finish(job, status: .failed, message: "Harbor's Draw Things address isn't valid. Fix it with harbor config --drawthings URL.")
            return
        }

        let style = job.style
        let modelName: String
        if !style.model.isEmpty {
            modelName = style.model
        } else {
            modelName = await client.currentModel() ?? "Draw Things"
        }

        var index = 0
        while index < job.inputs.count {
            if job.cancelRequested || shuttingDown { break }
            let input = job.inputs[index]
            job.message = "Restyling \(index + 1) of \(job.total)"
            let size = input.size.roundedTo64
            let body = Img2ImgRequest(prompt: style.prompt, negativePrompt: style.negativePrompt,
                                      strength: style.strength, steps: style.steps, guidanceScale: style.guidance,
                                      seed: style.seed, width: size.width, height: size.height,
                                      initImages: [input.image.base64EncodedString()],
                                      model: style.model.isEmpty ? nil : style.model)
            do {
                let image = try await generate(body, client: client, job: job)
                let sealed = try seal(image, input: input.id, size: size, style: style, model: modelName, job: job)
                try inbox.write(sealed, vault: job.vault)
                job.done += 1
            } catch DrawThingsError.cancelled {
                break
            } catch DrawThingsError.unreachable {
                job.inputs.removeAll()
                finish(job, status: .failed, message: DrawThingsError.unreachable.message)
                return
            } catch let error as DrawThingsError {
                job.failedItems += 1
                job.message = error.message
            } catch {
                job.failedItems += 1
                job.message = "Couldn't save a result on the Mac. Is its disk full?"
            }
            // Drop this input's plaintext as soon as it's been used.
            job.inputs[index].image = Data()
            index += 1
        }

        job.inputs.removeAll()
        if job.cancelRequested || shuttingDown {
            finish(job, status: .cancelled, message: job.done > 0 ? "Cancelled after \(job.done) of \(job.total)" : "Cancelled")
        } else if job.done == 0 {
            finish(job, status: .failed, message: job.message)
        } else if job.failedItems > 0 {
            finish(job, status: .done, message: "Sealed \(job.done) of \(job.total) to the inbox; \(job.failedItems) failed")
        } else {
            finish(job, status: .done, message: "Sealed \(job.done) of \(job.total) to the inbox")
        }
    }

    /// One Draw Things call, retried twice (10 s apart) if Draw Things isn't answering.
    private func generate(_ body: Img2ImgRequest, client: DrawThingsClient, job: Job) async throws -> Data {
        var attempt = 0
        while true {
            if shuttingDown || job.cancelRequested { throw DrawThingsError.cancelled }
            let task = Task { try await client.img2img(body) }
            currentGeneration = task
            do {
                let data = try await task.value
                currentGeneration = nil
                return data
            } catch DrawThingsError.unreachable where attempt < 2 {
                currentGeneration = nil
                attempt += 1
                try? await Task.sleep(nanoseconds: 10_000_000_000)
            } catch {
                currentGeneration = nil
                if task.isCancelled { throw DrawThingsError.cancelled }
                throw error
            }
        }
    }

    private func seal(_ image: Data, input: UUID, size: PixelSize, style: NightShiftStyle,
                      model: String, job: Job) throws -> Data {
        let now = Date()
        let isPNG = ImageSize.format(image) == .png
        let parameters: [String: String] = [
            "strength": String(style.strength),
            "steps": String(style.steps),
            "guidance": String(style.guidance),
            "width": String(size.width),
            "height": String(size.height),
            "shift": "night",
        ]
        let generation = SNX1Generation(providerID: "drawthings-nightshift", model: model, prompt: style.prompt,
                                        negativePrompt: style.negativePrompt.isEmpty ? nil : style.negativePrompt,
                                        seed: style.seed >= 0 ? style.seed : nil, parameters: parameters,
                                        parentItemID: input, createdAt: now)
        let header = SNX1Header(kind: "photo", uti: isPNG ? "public.png" : "public.jpeg", source: "studio",
                                createdAt: now, filename: "Night shift \(input.lowercasedString.prefix(8)).\(isPNG ? "png" : "jpg")",
                                parentItemID: input, generation: generation)
        return try SNX1.seal(payload: image, header: header, recipientPublicKey: job.recipientPublicKey)
    }

    private func finish(_ job: Job, status: JobStatus, message: String) {
        job.status = status
        job.message = message
        job.inputs.removeAll()
        job.finishedAt = Date()
    }

    private func pruneFinished() {
        let cutoff = Date().addingTimeInterval(-NightShiftQueue.finishedJobLifetime)
        for (id, job) in jobs where job.status.isFinished && (job.finishedAt ?? .distantFuture) < cutoff {
            jobs[id] = nil
        }
    }
}
