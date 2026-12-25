// xAI "Grok Imagine": text→image, image edit, text→video and image→video.
// Follows docs/research/xai-grok-imagine.md (and its Verification section):
// - Base https://api.grok.com/v1, `Authorization: Bearer <key>`, JSON for every call (edits too).
// - POST /images/generations and /images/edits, synchronous, response_format "b64_json"
//   (no `deferred`, no `storage_options`: nothing is kept on xAI's file store).
// - Edits: `image` {url: data URI} or `images` [...] (max 5), output aspect follows the first image.
// - POST /videos/generations → {request_id}; poll GET /videos/{id} (200 or 202):
//   status pending|done|failed (|expired), progress 0…100, video.url on the ephemeral vidgen host.
// UNVERIFIED in the brief, handled defensively: how a moderated image appears (we treat a
// missing url/b64 as "filtered"), "expired" as a status, and the `quality` field (not sent).

import Foundation
import UniformTypeIdentifiers

struct XAIProvider: StudioProvider {
    let id = "xai"
    let displayName = "Grok Imagine"
    let symbol = "bolt.circle"
    let locality = Locality.cloud
    let requiresAPIKey = true
    /// The vault whose saved API key this provider uses (`APIKeyStore` is per slot).
    let slot: VaultSlot
    /// Tests answer requests without a network; nil uses `StudioHTTP`'s own sessions.
    var customSession: URLSession? = nil
    /// Remembers videos that were paid for but not collected yet.
    var jobMemory: StudioJobMemory = .shared

    static let baseURL = URL(string: "https://api.grok.com/v1")
    static let defaultImageModel = "grok-imagine-image-2.0"
    static let defaultVideoModel = "grok-imagine-video-1.5-lite"

    let models: [StudioModel] = [
        StudioModel(id: "grok-imagine-image-2.0", displayName: "Imagine Image 2.0", capabilities: [.textToImage, .editImage]),
        StudioModel(id: "grok-imagine-video-1.5-lite", displayName: "Imagine Video 1.5 Lite", capabilities: [.textToVideo, .imageToVideo]),
        StudioModel(id: "grok-imagine-video-1.5", displayName: "Imagine Video 1.5 (1080p)", capabilities: [.textToVideo, .imageToVideo]),
        StudioModel(id: "grok-imagine-image", displayName: "Imagine Image 1.0 (cheaper)", capabilities: [.textToImage, .editImage]),
        StudioModel(id: "grok-imagine-video", displayName: "Imagine Video (classic)", capabilities: [.textToVideo, .imageToVideo]),
    ]

    private var http: StudioHTTP { StudioHTTP(serviceName: displayName, customSession: customSession) }

    func isReady() -> Bool { StudioKeys.has(id, slot: slot) }

    func run(_ request: StudioRequest, progress: @escaping StudioProgress) async throws -> [StudioOutput] {
        let key = try StudioKeys.require(id, name: displayName, slot: slot)
        guard let base = Self.baseURL else { throw StudioError.notConfigured("Grok Imagine address is invalid.") }
        switch request.capability {
        case .textToImage:
            return try await generateImages(request, key: key, base: base, progress: progress)
        case .editImage:
            return try await editImages(request, key: key, base: base, progress: progress)
        case .textToVideo, .imageToVideo:
            return try await generateVideo(request, key: key, base: base, progress: progress)
        case .speech, .soundEffect, .music:
            throw StudioError.unsupported("Grok Imagine makes images and videos, not audio.")
        }
    }

    // MARK: - Images

    private func generateImages(_ request: StudioRequest, key: String, base: URL, progress: StudioProgress) async throws -> [StudioOutput] {
        let prompt = try StudioPrompt.requireText(StudioPrompt.combined(request))
        progress(-1, "Generating…")
        let body: [String: Any] = [
            "model": StudioRequestCheck.model(request, default: Self.defaultImageModel),
            "prompt": prompt,
            "n": StudioRequestCheck.clamp(request.count, 1...10),
            "aspect_ratio": request.aspect.rawValue,
            "response_format": "b64_json",
        ]
        let urlRequest = try StudioHTTP.jsonRequest(base.appending(path: "images/generations"), headers: headers(key), body: body)
        return try await imageOutputs(from: http.jsonObject(for: urlRequest))
    }

    private func editImages(_ request: StudioRequest, key: String, base: URL, progress: StudioProgress) async throws -> [StudioOutput] {
        let prompt = try StudioPrompt.requireText(StudioPrompt.combined(request), what: "the change")
        let images = try StudioRequestCheck.requireImages(request, max: 5)
        progress(-1, "Preparing photo…")
        let references: [[String: Any]] = images.map { ["url": StudioMedia.dataURI(StudioMedia.preparedImage($0))] }

        var body: [String: Any] = [
            "model": StudioRequestCheck.model(request, default: Self.defaultImageModel),
            "prompt": prompt,
            "n": StudioRequestCheck.clamp(request.count, 1...10),
            "response_format": "b64_json",
        ]
        if references.count == 1 {
            body["image"] = references[0]
        } else {
            body["images"] = references
        }
        progress(-1, "Editing…")
        let urlRequest = try StudioHTTP.jsonRequest(base.appending(path: "images/edits"), headers: headers(key), body: body)
        return try await imageOutputs(from: http.jsonObject(for: urlRequest))
    }

    private func imageOutputs(from json: [String: Any]) async throws -> [StudioOutput] {
        var outputs: [StudioOutput] = []
        for item in StudioJSON.objects(json["data"]) {
            try Task.checkCancellation()
            let mime = StudioJSON.string(item["mime_type"])
            if let b64 = StudioJSON.string(item["b64_json"]), let data = StudioMedia.decodeBase64(b64) {
                outputs.append(StudioMedia.imageOutput(data, mimeType: mime))
            } else if let link = StudioJSON.string(item["url"]), let url = URL(string: link) {
                // Ephemeral imgen host: plain GET, never send the API key there.
                let file = try await http.download(url)
                outputs.append(StudioMedia.imageOutput(file.data, mimeType: file.mimeType ?? mime))
            }
        }
        guard !outputs.isEmpty else {
            throw StudioError.invalidResponse("Grok Imagine returned no image. It may have been filtered.")
        }
        return outputs
    }

    // MARK: - Video

    func generateVideo(_ request: StudioRequest, key: String, base: URL, progress: @escaping StudioProgress) async throws -> [StudioOutput] {
        let prompt = StudioPrompt.combined(request)
        var body: [String: Any] = [
            "model": StudioRequestCheck.model(request, default: Self.defaultVideoModel),
            "duration": StudioRequestCheck.clamp(Int((request.durationSeconds ?? 6).rounded()), 1...15),
            "resolution": "720p",
        ]
        if request.capability == .imageToVideo {
            let photo = try StudioRequestCheck.requireImages(request, max: 1)[0]
            body["image"] = ["url": StudioMedia.dataURI(StudioMedia.preparedImage(photo))]
            if !prompt.isEmpty { body["prompt"] = prompt }
        } else {
            body["prompt"] = try StudioPrompt.requireText(prompt)
            body["aspect_ratio"] = videoAspect(request.aspect)
        }

        progress(0, "Starting video…")
        let start = try StudioHTTP.jsonRequest(base.appending(path: "videos/generations"), headers: headers(key), body: body)
        let service = http
        let jobKey = StudioJobMemory.key(providerID: id, slot: slot, apiKey: key, request: request)
        let output = try await StudioJobs.run(key: jobKey, memory: jobMemory) { () async throws -> String in
            // Billed from here on: sent once, never repeated.
            let started = try await service.jsonObject(for: start)
            guard let requestID = StudioJSON.string(started["request_id"]) else {
                throw StudioError.invalidResponse("Grok Imagine did not return a video job id.")
            }
            return requestID
        } collect: { (requestID: String) async throws -> StudioOutput in
            try await collectVideo(requestID, key: key, base: base, progress: progress)
        }
        return [output]
    }

    /// Waits for a video job, then downloads its file.
    private func collectVideo(_ requestID: String, key: String, base: URL, progress: @escaping StudioProgress) async throws -> StudioOutput {
        guard let pollURL = URL(string: base.absoluteString + "/videos/" + requestID) else {
            throw StudioJobEnded(error: StudioError.invalidResponse("Grok Imagine did not return a video job id."))
        }
        let pollRequest = StudioHTTP.request(pollURL, headers: headers(key))
        let service = http
        let videoURL = try await StudioPolling.wait(progress: progress) { () async throws -> StudioPollResult<URL> in
            let json = try await service.pollObject(for: pollRequest)
            let status = (StudioJSON.string(json["status"]) ?? "pending").lowercased()
            switch status {
            case "done":
                let video = json["video"] as? [String: Any] ?? [:]
                if (video["respect_moderation"] as? Bool) == false {
                    throw StudioError.invalidResponse("Grok Imagine filtered this video.")
                }
                guard let link = StudioJSON.string(video["url"]), let url = URL(string: link) else {
                    throw StudioError.invalidResponse("Grok Imagine finished without a video.")
                }
                return .finished(url)
            case "failed":
                let error = json["error"] as? [String: Any]
                throw StudioError.invalidResponse(StudioJSON.string(error?["message"]) ?? "Grok Imagine couldn't make this video.")
            case "expired":
                throw StudioError.invalidResponse("The video job expired before it finished.")
            default:
                let percent = StudioJSON.double(json["progress"])
                return .pending(fraction: percent.map { min(max($0 / 100, 0), 0.99) } ?? -1, status: "Rendering video…")
            }
        }

        progress(1, "Downloading…")
        // Ephemeral vidgen host: plain GET, never send the API key there.
        let file = try await http.download(videoURL)
        return StudioMedia.videoOutput(file.data, mimeType: file.mimeType)
    }

    /// Video aspect ratios accepted: 1:1, 16:9, 9:16, 4:3, 3:4 (and others not used here).
    private func videoAspect(_ aspect: StudioAspect) -> String { aspect.rawValue }

    private func headers(_ key: String) -> [String: String] {
        ["Authorization": "Bearer \(key)"]
    }
}
