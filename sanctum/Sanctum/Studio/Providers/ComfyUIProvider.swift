// ComfyUI on the user's own computer, through its HTTP server.
// Follows docs/research/draw-things-local.md, section 3 and its Verification section:
// - Default port 8188, no auth. Run with --listen to reach it from the phone.
// - POST /prompt {prompt: <API-format graph>, client_id} → {prompt_id, number, node_errors};
//   validation failures are HTTP 400 {error, node_errors}. Any client-made UUID is lowercased.
// - GET /history/{prompt_id} → {} until done, then {id: {outputs: {node: {images: [{filename,
//   subfolder, type}]}}}}. GET /view?filename&subfolder&type → the image bytes.
// - GET /object_info/CheckpointLoaderSimple and GET /models/checkpoints list checkpoints.
// - When the wait ends early (cancelled, timed out), only this app's own job is stopped, best effort:
//   POST /queue {"delete": [id]} takes it out of the line; POST /interrupt {"prompt_id": id} is sent only while
//   GET /queue lists it as running. A bare /interrupt would stop whatever job is running, whoever queued it.
//   The id is made here and sent with /prompt, so a cancel during that call can clean up too.
// The graph is the stock text-to-image graph: CheckpointLoaderSimple → CLIPTextEncode ×2 →
// EmptyLatentImage → KSampler → VAEDecode → SaveImage.
// UNVERIFIED in the brief: the `status.status_str` field in /history (read defensively), and
// the two possible shapes of the checkpoint list in /object_info (both parsed). Comfy says its
// raw server API has no compatibility guarantee across releases.

import Foundation

struct ComfyUIProvider: StudioProvider {
    let id = "comfyui"
    let displayName = "ComfyUI"
    let symbol = "point.3.connected.trianglepath.dotted"
    let locality = Locality.yourComputer
    let requiresAPIKey = false
    /// The vault whose saved address and checkpoint this provider uses (`LocalBackendSettings` is per slot).
    let slot: VaultSlot
    /// Tests answer requests without a network; nil uses `StudioHTTP`'s own sessions.
    var customSession: URLSession? = nil

    static let defaultPort = 8188
    /// UserDefaults key for the primary vault's checkpoint file name; other slots use
    /// `LocalBackendSettings.comfyCheckpointKey(for:)`.
    static let checkpointKey = "studio.comfy.checkpoint"
    /// Model id meaning "use the checkpoint from settings, else the first one installed".
    static let defaultModelID = "default"

    let models: [StudioModel] = [
        StudioModel(id: ComfyUIProvider.defaultModelID, displayName: "Checkpoint from settings",
                    capabilities: [.textToImage]),
    ]

    private var http: StudioHTTP { StudioHTTP(serviceName: displayName, profile: .long, ownComputer: true, customSession: customSession) }

    func isReady() -> Bool { configuredBaseURL() != nil }

    private func configuredBaseURL() -> URL? {
        Self.baseURL(LocalBackendSettings.comfyBaseURL(for: slot))
    }

    /// The address as typed, if `StudioLocalURL` accepts it.
    static func baseURL(_ text: String) -> URL? {
        StudioLocalURL.parse(text, defaultPort: defaultPort)
    }

    func run(_ request: StudioRequest, progress: @escaping StudioProgress) async throws -> [StudioOutput] {
        guard request.capability == .textToImage else {
            throw StudioError.unsupported("ComfyUI here makes images from a description only.")
        }
        guard let base = configuredBaseURL() else {
            throw StudioError.notConfigured("Add your ComfyUI address in Studio settings, for example http://100.101.102.103:8188.")
        }
        let prompt = try StudioPrompt.requireText(StudioPrompt.trimmed(request.prompt))
        let seed = request.seed.map { Swift.max(0, $0) } ?? StudioLocalURL.randomSeed()

        progress(-1, "Connecting to ComfyUI…")
        let checkpoint = try await resolveCheckpoint(request, base: base)
        let size = request.aspect.size
        let graph = Self.graph(
            checkpoint: checkpoint,
            prompt: prompt,
            negative: StudioPrompt.trimmed(request.negativePrompt),
            width: size.width,
            height: size.height,
            batch: StudioRequestCheck.clamp(request.count, 1...4),
            seed: seed
        )

        let submittedID = UUID().uuidString.lowercased()
        let submit = try StudioHTTP.jsonRequest(
            try StudioLocalURL.endpoint(base, "prompt"),
            body: ["prompt": graph, "client_id": UUID().uuidString.lowercased(), "prompt_id": submittedID]
        )
        let queued: [String: Any]
        do {
            queued = try await http.jsonObject(for: submit)
        } catch {
            // Without an answer the job may have been queued all the same.
            if !Self.wasAnswered(error) { removeJob(submittedID, base: base) }
            throw error
        }
        if let errors = queued["node_errors"] as? [String: Any], !errors.isEmpty {
            throw StudioError.unsupported(Self.nodeErrorMessage(errors))
        }
        // Older versions ignore the id sent with the request and answer with their own.
        guard let promptID = StudioJSON.string(queued["prompt_id"]), !promptID.isEmpty else {
            throw StudioError.invalidResponse("ComfyUI didn't return a job id.")
        }

        let images: [[String: Any]]
        do {
            images = try await waitForImages(promptID: promptID, base: base, progress: progress)
        } catch {
            if Self.leftWaiting(error) { removeJob(promptID, base: base) }
            throw error
        }

        progress(1, "Downloading…")
        var outputs: [StudioOutput] = []
        for (index, image) in images.enumerated() {
            guard let filename = StudioJSON.string(image["filename"]) else { continue }
            let query = [
                URLQueryItem(name: "filename", value: filename),
                URLQueryItem(name: "subfolder", value: StudioJSON.string(image["subfolder"]) ?? ""),
                URLQueryItem(name: "type", value: StudioJSON.string(image["type"]) ?? "output"),
            ]
            let file = try await http.download(try StudioLocalURL.endpoint(base, "view", query: query))
            outputs.append(StudioMedia.imageOutput(file.data, mimeType: file.mimeType, seed: index == 0 ? seed : nil))
        }
        guard !outputs.isEmpty else { throw StudioError.invalidResponse("ComfyUI returned no image.") }
        return outputs
    }

    // MARK: - Checkpoints

    private func resolveCheckpoint(_ request: StudioRequest, base: URL) async throws -> String {
        let requested = StudioPrompt.trimmed(request.modelID)
        if !requested.isEmpty, requested != Self.defaultModelID { return requested }
        let saved = StudioPrompt.trimmed(LocalBackendSettings.comfyCheckpoint(for: slot))
        if !saved.isEmpty { return saved }
        guard let first = try await Self.checkpoints(base: base, http: http).first else {
            throw StudioError.notConfigured("ComfyUI has no checkpoints installed. Add one to its models/checkpoints folder.")
        }
        return first
    }

    /// Installed checkpoint file names, for a picker. Empty when none are found.
    static func checkpoints(baseURL: String) async throws -> [String] {
        guard let base = Self.baseURL(baseURL) else {
            throw StudioError.notConfigured("That ComfyUI address doesn't look right.")
        }
        return try await checkpoints(base: base, http: StudioHTTP(serviceName: "ComfyUI", ownComputer: true))
    }

    private static func checkpoints(base: URL, http: StudioHTTP) async throws -> [String] {
        // Node catalog first: {"CheckpointLoaderSimple":{"input":{"required":{"ckpt_name":[...]}}}}.
        let info = try await http.jsonObject(
            for: StudioHTTP.request(try StudioLocalURL.endpoint(base, "object_info/CheckpointLoaderSimple"))
        )
        let node = info["CheckpointLoaderSimple"] as? [String: Any]
        let input = node?["input"] as? [String: Any]
        let required = input?["required"] as? [String: Any]
        let fromCatalog = comboOptions(required?["ckpt_name"])
        if !fromCatalog.isEmpty { return fromCatalog }

        // Fallback: GET /models/checkpoints → ["a.safetensors", ...].
        let (data, _) = try await http.data(
            for: StudioHTTP.request(try StudioLocalURL.endpoint(base, "models/checkpoints"))
        )
        let list = (try? JSONSerialization.jsonObject(with: data)) as? [Any] ?? []
        return list.compactMap { $0 as? String }
    }

    /// Reads a combo input in either shape: [["a", "b"], {...}] or ["COMBO", {"options": ["a", "b"]}].
    private static func comboOptions(_ value: Any?) -> [String] {
        guard let spec = value as? [Any], let first = spec.first else { return [] }
        if let list = first as? [Any] { return list.compactMap { $0 as? String } }
        if spec.count > 1, let config = spec[1] as? [String: Any], let options = config["options"] as? [Any] {
            return options.compactMap { $0 as? String }
        }
        return []
    }

    // MARK: - Job

    private func waitForImages(promptID: String, base: URL, progress: @escaping StudioProgress) async throws -> [[String: Any]] {
        let historyRequest = StudioHTTP.request(try StudioLocalURL.endpoint(base, "history/\(promptID)"))
        let service = http
        return try await StudioPolling.run(every: 2, progress: progress) { () async throws -> StudioPollResult<[[String: Any]]> in
            let history = try await service.pollObject(for: historyRequest)
            guard let entry = history[promptID] as? [String: Any] else {
                return .pending(fraction: -1, status: "Rendering on your computer…")
            }
            let status = entry["status"] as? [String: Any]
            if StudioJSON.string(status?["status_str"])?.lowercased() == "error" {
                throw StudioError.invalidResponse("ComfyUI stopped with an error. The ComfyUI window has the details.")
            }

            var images: [[String: Any]] = []
            let outputs = entry["outputs"] as? [String: Any] ?? [:]
            for nodeID in outputs.keys.sorted() {
                guard let node = outputs[nodeID] as? [String: Any] else { continue }
                images += StudioJSON.objects(node["images"]).filter {
                    (StudioJSON.string($0["type"]) ?? "output") == "output"
                }
            }
            if !images.isEmpty { return .finished(images) }
            if (status?["completed"] as? Bool) == true {
                throw StudioError.invalidResponse("ComfyUI finished without saving an image.")
            }
            return .pending(fraction: -1, status: "Rendering on your computer…")
        }
    }

    /// Best effort: takes this job, and no other, off the computer. Runs detached because the caller's task is
    /// usually cancelled already.
    private func removeJob(_ promptID: String, base: URL) {
        let service = StudioHTTP(serviceName: displayName, ownComputer: true, customSession: customSession)
        Task.detached {
            // Twice, a moment apart: a job cancelled while it was being sent can reach the queue after the first look.
            for pass in 0..<2 {
                if pass > 0 { try? await Task.sleep(nanoseconds: 1_000_000_000) }
                if await Self.removeOnce(promptID, base: base, service: service) { return }
            }
        }
    }

    /// Returns true once the running job was this one and was told to stop.
    private static func removeOnce(_ promptID: String, base: URL, service: StudioHTTP) async -> Bool {
        do {
            var delete = try StudioHTTP.jsonRequest(try StudioLocalURL.endpoint(base, "queue"), body: ["delete": [promptID]])
            delete.timeoutInterval = 10
            _ = try? await service.data(for: delete)

            var look = StudioHTTP.request(try StudioLocalURL.endpoint(base, "queue"))
            look.timeoutInterval = 10
            let queue = try await service.jsonObject(for: look)
            guard isRunning(promptID, in: queue) else { return false }

            // Newer versions stop only the named job; older ones ignore the body.
            var interrupt = try StudioHTTP.jsonRequest(try StudioLocalURL.endpoint(base, "interrupt"),
                                                       body: ["prompt_id": promptID])
            interrupt.timeoutInterval = 10
            _ = try await service.data(for: interrupt)
            return true
        } catch {
            return false
        }
    }

    /// `GET /queue` → {"queue_running": [[number, prompt_id, …]], "queue_pending": […]}.
    static func isRunning(_ promptID: String, in queue: [String: Any]) -> Bool {
        (queue["queue_running"] as? [Any] ?? []).contains { entry in
            guard let fields = entry as? [Any], fields.count > 1 else { return false }
            return fields[1] as? String == promptID
        }
    }

    private static func nodeErrorMessage(_ errors: [String: Any]) -> String {
        for value in errors.values {
            guard let node = value as? [String: Any] else { continue }
            for error in StudioJSON.objects(node["errors"]) {
                if let message = StudioJSON.string(error["details"]) ?? StudioJSON.string(error["message"]), !message.isEmpty {
                    return "ComfyUI couldn't run the job: \(message)"
                }
            }
        }
        return "ComfyUI couldn't run the job. Check the checkpoint name in Studio settings."
    }

    /// The server answered the request, so nothing was queued.
    private static func wasAnswered(_ error: Error) -> Bool {
        if let studioError = error as? StudioError, case .http = studioError { return true }
        return false
    }

    /// The wait ended before the job did.
    private static func leftWaiting(_ error: Error) -> Bool {
        if StudioPolling.isCancellation(error) { return true }
        if let studioError = error as? StudioError, case .timedOut = studioError { return true }
        return false
    }

    // MARK: - Graph

    /// A link to another node's output slot: [node id, slot].
    private static func link(_ node: String, _ slot: Int) -> [Any] { [node, slot] }

    static func graph(
        checkpoint: String,
        prompt: String,
        negative: String,
        width: Int,
        height: Int,
        batch: Int,
        seed: Int
    ) -> [String: Any] {
        [
            "3": [
                "class_type": "KSampler",
                "inputs": [
                    "seed": seed,
                    "steps": 20,
                    "cfg": 7,
                    "sampler_name": "euler",
                    "scheduler": "normal",
                    "denoise": 1,
                    "model": link("4", 0),
                    "positive": link("6", 0),
                    "negative": link("7", 0),
                    "latent_image": link("5", 0),
                ] as [String: Any],
            ] as [String: Any],
            "4": [
                "class_type": "CheckpointLoaderSimple",
                "inputs": ["ckpt_name": checkpoint],
            ] as [String: Any],
            "5": [
                "class_type": "EmptyLatentImage",
                "inputs": ["width": width, "height": height, "batch_size": batch],
            ] as [String: Any],
            "6": [
                "class_type": "CLIPTextEncode",
                "inputs": ["text": prompt, "clip": link("4", 1)] as [String: Any],
            ] as [String: Any],
            "7": [
                "class_type": "CLIPTextEncode",
                "inputs": ["text": negative, "clip": link("4", 1)] as [String: Any],
            ] as [String: Any],
            "8": [
                "class_type": "VAEDecode",
                "inputs": ["samples": link("3", 0), "vae": link("4", 2)] as [String: Any],
            ] as [String: Any],
            "9": [
                "class_type": "SaveImage",
                "inputs": ["filename_prefix": "Sanctum", "images": link("8", 0)] as [String: Any],
            ] as [String: Any],
        ]
    }
}
