// Google Gemini: Nano Banana text→image and image edits, Gemini Omni Flash video.
// Follows docs/research/gemini-images.md (and its Verification section):
// - Host https://generativelanguage.googleapis.com, header `x-goog-api-key`.
// - Images: POST /v1beta/models/{model}:generateContent (stateless; nothing stored server-side).
//   Edits send the photo as an `inline_data` part. Only non-thought `inlineData` parts are results.
//   imageSize "1K" (uppercase K). `maxOutputTokens` is never sent to image models.
// - Imagen 4 (`:predict`) was shut down 2026-08-17, so it is not offered.
// - Veo `predictLongRunning` was shut down in the Gemini API on 2026-10-22. Its replacement,
//   `gemini-omni-1.2-flash`, is only on the Interactions API: POST /v1beta/interactions with
//   `store: false` and inline delivery, which answers synchronously (no operation to poll).
//   If an answer carries a file URI instead, it is downloaded from the API host with the key.
// UNVERIFIED in the brief: the `Api-Revision` header's meaning (sent as the brief recommends),
// Omni latency (long-timeout session), and plain generateContent retention.

import Foundation

struct GeminiProvider: StudioProvider {
    let id = "gemini"
    let displayName = "Gemini"
    let symbol = "sparkles"
    let locality = Locality.cloud
    let requiresAPIKey = true
    /// The vault whose saved API key this provider uses (`APIKeyStore` is per slot).
    let slot: VaultSlot

    static let host = "generativelanguage.googleapis.com"
    static let defaultImageModel = "gemini-nano-banana-3"
    static let defaultVideoModel = "gemini-omni-1.2-flash"
    static let apiRevision = "2026-05-20"

    let models: [StudioModel] = [
        StudioModel(id: "gemini-nano-banana-3", displayName: "Nano Banana 3", capabilities: [.textToImage, .editImage]),
        StudioModel(id: "gemini-omni-1.2-flash", displayName: "Omni Flash (video)", capabilities: [.textToVideo, .imageToVideo]),
        StudioModel(id: "gemini-3.1-flash-lite-image", displayName: "Nano Banana 2 Lite (instant)", capabilities: [.textToImage, .editImage]),
        StudioModel(id: "gemini-3-pro-image", displayName: "Nano Banana Pro (text & design)", capabilities: [.textToImage, .editImage]),
        StudioModel(id: "gemini-nano-banana-2.1", displayName: "Nano Banana 2.1", capabilities: [.textToImage, .editImage]),
    ]

    /// 4K output and video can take minutes on a single synchronous call.
    private var http: StudioHTTP { StudioHTTP(serviceName: displayName, profile: .long) }

    func isReady() -> Bool { StudioKeys.has(id, slot: slot) }

    func run(_ request: StudioRequest, progress: @escaping StudioProgress) async throws -> [StudioOutput] {
        let key = try StudioKeys.require(id, name: displayName, slot: slot)
        switch request.capability {
        case .textToImage, .editImage:
            return try await images(request, key: key, progress: progress)
        case .textToVideo, .imageToVideo:
            return try await video(request, key: key, progress: progress)
        case .speech, .soundEffect, .music:
            throw StudioError.unsupported("Gemini here makes images and videos, not audio.")
        }
    }

    // MARK: - Images (generateContent)

    private func images(_ request: StudioRequest, key: String, progress: @escaping StudioProgress) async throws -> [StudioOutput] {
        let isEdit = request.capability == .editImage
        let prompt = try StudioPrompt.requireText(StudioPrompt.combined(request), what: isEdit ? "the change" : "what you'd like")
        let model = StudioRequestCheck.model(request, default: Self.defaultImageModel)
        guard let url = URL(string: "https://\(Self.host)/v1beta/models/\(model):generateContent") else {
            throw StudioError.unsupported("“\(model)” isn't a valid Gemini model id.")
        }

        var parts: [[String: Any]] = [["text": prompt]]
        if isEdit {
            progress(-1, "Preparing photo…")
            for image in try StudioRequestCheck.requireImages(request, max: 14) {
                let prepared = StudioMedia.preparedImage(image)
                parts.append(["inline_data": ["mime_type": StudioMedia.mimeType(of: prepared), "data": prepared.base64EncodedString()]])
            }
        }

        var imageConfig: [String: Any] = ["imageSize": "1K"]
        // Edits keep the photo's own aspect ratio unless one is set.
        if !isEdit { imageConfig["aspectRatio"] = request.aspect.rawValue }
        let content: [String: Any] = ["role": "user", "parts": parts]
        let generationConfig: [String: Any] = [
            "responseModalities": ["TEXT", "IMAGE"],
            "imageConfig": imageConfig,
        ]
        let body: [String: Any] = [
            "contents": [content],
            "generationConfig": generationConfig,
        ]
        let urlRequest = try StudioHTTP.jsonRequest(url, headers: ["x-goog-api-key": key], body: body)

        // The model "won't always follow the exact number of image outputs", so one call per image.
        progress(-1, isEdit ? "Editing…" : "Generating…")
        let service = http
        return try await StudioFanOut.run(count: StudioRequestCheck.clamp(request.count, 1...4)) { _ in
            let json = try await service.jsonObject(for: urlRequest)
            return try GeminiProvider.parseImages(json)
        }
    }

    static func parseImages(_ json: [String: Any]) throws -> [StudioOutput] {
        var outputs: [StudioOutput] = []
        var note: String?
        let candidates = StudioJSON.objects(json["candidates"])
        for candidate in candidates {
            let content = candidate["content"] as? [String: Any] ?? [:]
            for part in StudioJSON.objects(content["parts"]) where (part["thought"] as? Bool) != true {
                if let inline = (part["inlineData"] ?? part["inline_data"]) as? [String: Any],
                   let b64 = StudioJSON.string(inline["data"]),
                   let data = StudioMedia.decodeBase64(b64) {
                    let mime = StudioJSON.string(inline["mimeType"] ?? inline["mime_type"])
                    outputs.append(StudioMedia.imageOutput(data, mimeType: mime))
                } else if let text = StudioJSON.string(part["text"]) {
                    note = text
                }
            }
        }
        if !outputs.isEmpty {
            if let note {
                for index in outputs.indices { outputs[index].revisedPrompt = note }
            }
            return outputs
        }

        let feedback = json["promptFeedback"] as? [String: Any]
        if let reason = StudioJSON.string(feedback?["blockReason"]) {
            throw StudioError.unsupported(blockMessage(reason))
        }
        if let reason = candidates.lazy.compactMap({ StudioJSON.string($0["finishReason"]) }).first, reason != "STOP" {
            throw StudioError.unsupported(blockMessage(reason))
        }
        throw StudioError.invalidResponse(note ?? "Gemini returned no image.")
    }

    private static func blockMessage(_ reason: String) -> String {
        switch reason {
        case "SAFETY", "IMAGE_SAFETY", "PROHIBITED_CONTENT", "IMAGE_PROHIBITED_CONTENT", "BLOCKLIST":
            return "Gemini declined this request for safety reasons. Try rewording it."
        case "IMAGE_RECITATION":
            return "Gemini declined because the result looked too close to existing work."
        case "NO_IMAGE":
            return "Gemini answered without an image. Try rephrasing the prompt."
        default:
            return "Gemini couldn't make this image (\(reason.lowercased()))."
        }
    }

    // MARK: - Video (Interactions API, Gemini Omni Flash)

    private func video(_ request: StudioRequest, key: String, progress: @escaping StudioProgress) async throws -> [StudioOutput] {
        guard let url = URL(string: "https://\(Self.host)/v1beta/interactions") else {
            throw StudioError.notConfigured("Gemini address is invalid.")
        }
        let prompt = StudioPrompt.combined(request)
        var input: [[String: Any]] = []
        if request.capability == .imageToVideo {
            let picked = try StudioRequestCheck.requireImages(request, max: 1)[0]
            let photo = StudioMedia.preparedImage(picked)
            input.append(["type": "image", "mime_type": StudioMedia.mimeType(of: photo), "data": photo.base64EncodedString()])
            if !prompt.isEmpty { input.append(["type": "text", "text": prompt]) }
        } else {
            let text = try StudioPrompt.requireText(prompt)
            input.append(["type": "text", "text": text])
        }

        let seconds = StudioRequestCheck.clamp(Int((request.durationSeconds ?? 8).rounded()), 3...15)
        let body: [String: Any] = [
            "model": StudioRequestCheck.model(request, default: Self.defaultVideoModel),
            "input": input,
            "response_format": [
                "type": "video",
                "aspect_ratio": Self.videoAspect(request.aspect),
                "resolution": "720p",
                "duration": "\(seconds)s",
            ],
            // Never keep the interaction (or the user's photo) on Google's side.
            "store": false,
        ]
        let headers = ["x-goog-api-key": key, "Api-Revision": Self.apiRevision]
        let urlRequest = try StudioHTTP.jsonRequest(url, headers: headers, body: body)

        progress(-1, "Rendering video… this can take a few minutes")
        let json = try await http.jsonObject(for: urlRequest)
        if let status = StudioJSON.string(json["status"])?.lowercased(), status == "failed" || status == "cancelled" {
            throw StudioError.invalidResponse(Self.interactionError(json) ?? "Gemini couldn't make this video.")
        }

        for step in StudioJSON.objects(json["steps"]) where StudioJSON.string(step["type"]) == "model_output" {
            for item in StudioJSON.objects(step["content"]) where StudioJSON.string(item["type"]) == "video" {
                let mime = StudioJSON.string(item["mime_type"] ?? item["mimeType"])
                if let b64 = StudioJSON.string(item["data"]), let data = StudioMedia.decodeBase64(b64) {
                    return [StudioMedia.videoOutput(data, mimeType: mime)]
                }
                if let link = StudioJSON.string(item["uri"]), let fileURL = URL(string: link) {
                    return [try await downloadFile(fileURL, key: key, progress: progress)]
                }
            }
        }
        if let output = json["output_video"] as? [String: Any],
           let link = StudioJSON.string(output["uri"]), let fileURL = URL(string: link) {
            return [try await downloadFile(fileURL, key: key, progress: progress)]
        }
        throw StudioError.invalidResponse(Self.interactionError(json) ?? "Gemini returned no video.")
    }

    /// Authenticated download of a Files API result. The key is only ever sent to Google's API host.
    private func downloadFile(_ url: URL, key: String, progress: StudioProgress) async throws -> StudioOutput {
        guard url.host?.lowercased() == Self.host else {
            throw StudioError.invalidResponse("Gemini pointed the video at an unexpected address.")
        }
        progress(1, "Downloading…")
        let file = try await http.download(url, headers: ["x-goog-api-key": key])
        return StudioMedia.videoOutput(file.data, mimeType: file.mimeType)
    }

    /// Omni supports only 16:9 and 9:16.
    private static func videoAspect(_ aspect: StudioAspect) -> String {
        switch aspect {
        case .portrait, .tall: return "9:16"
        case .square, .landscape, .wide: return "16:9"
        }
    }

    private static func interactionError(_ json: [String: Any]) -> String? {
        if let error = json["error"] as? [String: Any], let message = StudioJSON.string(error["message"]) {
            return message
        }
        for error in StudioJSON.objects(json["errors"]) {
            if let message = StudioJSON.string(error["message"]) { return message }
        }
        return nil
    }
}
