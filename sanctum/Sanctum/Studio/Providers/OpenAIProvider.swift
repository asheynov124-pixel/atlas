// OpenAI GPT Image: text→image and image edits. No video (see below).
// Follows docs/research/openai-images.md (and its Verification section):
// - Base https://api.openai.com/v1, `Authorization: Bearer <key>`.
// - POST /images/generations (JSON). GPT image models always answer `data[].b64_json`;
//   `response_format` is unsupported and not sent. `quality` is always sent explicitly.
// - POST /images/edits as multipart with repeated `image[]` (1–16). Multipart edits are not
//   covered by the "stored edits on by default" rule, which applies to JSON edits only.
// - Sizes: multiples of 16, 1:3…3:1, 655,360…8,294,400 px. Custom sizes on 2.6 are guide-only,
//   so on a 400 we retry once with the standard 1024x1024 / 1024x1536 / 1536x1024.
// - Models: gpt-image-2.6-flare (fast), -2.6-sunburst (detail), 2.5 pair. gpt-image-1*, dall-e
//   and gpt-image-2 (shutdown 2027-02-10) are not offered.
// - Sora / Videos API was shut down on 2026-09-24 with no replacement, so no video here.

import Foundation

struct OpenAIProvider: StudioProvider {
    let id = "openai"
    let displayName = "OpenAI"
    let symbol = "wand.and.stars"
    let locality = Locality.cloud
    let requiresAPIKey = true
    /// The vault whose saved API key this provider uses (`APIKeyStore` is per slot).
    let slot: VaultSlot

    static let baseURL = URL(string: "https://api.openai.com/v1")
    static let defaultModel = "gpt-image-2.6-flare"
    /// Sent on every call so a model never silently picks an expensive tier.
    static let quality = "medium"

    let models: [StudioModel] = [
        StudioModel(id: "gpt-image-2.6-flare", displayName: "GPT Image 2.6 Flare (fast)", capabilities: [.textToImage, .editImage]),
        StudioModel(id: "gpt-image-2.6-sunburst", displayName: "GPT Image 2.6 Sunburst (detail)", capabilities: [.textToImage, .editImage]),
        StudioModel(id: "gpt-image-2.5-flare", displayName: "GPT Image 2.5 Flare", capabilities: [.textToImage, .editImage]),
        StudioModel(id: "gpt-image-2.5-sunburst", displayName: "GPT Image 2.5 Sunburst", capabilities: [.textToImage, .editImage]),
    ]

    /// Generations can take up to 2 minutes, so they use the long-timeout session.
    private var http: StudioHTTP { StudioHTTP(serviceName: displayName, profile: .long) }

    func isReady() -> Bool { StudioKeys.has(id, slot: slot) }

    func run(_ request: StudioRequest, progress: @escaping StudioProgress) async throws -> [StudioOutput] {
        let key = try StudioKeys.require(id, name: displayName, slot: slot)
        guard let base = Self.baseURL else { throw StudioError.notConfigured("OpenAI address is invalid.") }
        switch request.capability {
        case .textToImage:
            return try await generate(request, key: key, base: base, progress: progress)
        case .editImage:
            return try await edit(request, key: key, base: base, progress: progress)
        case .textToVideo, .imageToVideo:
            throw StudioError.unsupported("OpenAI no longer offers video generation. Try Grok Imagine or Gemini.")
        case .speech, .soundEffect, .music:
            throw StudioError.unsupported("Use ElevenLabs for voice, sound effects and music.")
        }
    }

    // MARK: - Generate

    private func generate(_ request: StudioRequest, key: String, base: URL, progress: StudioProgress) async throws -> [StudioOutput] {
        let prompt = try StudioPrompt.requireText(StudioPrompt.combined(request))
        let url = base.appending(path: "images/generations")
        var body: [String: Any] = [
            "model": StudioRequestCheck.model(request, default: Self.defaultModel),
            "prompt": prompt,
            "n": StudioRequestCheck.clamp(request.count, 1...10),
            "quality": Self.quality,
            "output_format": "png",
            "size": Self.customSize(for: request.aspect),
        ]
        progress(-1, "Generating…")
        do {
            let urlRequest = try StudioHTTP.jsonRequest(url, headers: headers(key), body: body)
            let json = try await http.jsonObject(for: urlRequest)
            return try outputs(from: json)
        } catch StudioError.http(let status, _) where status == 400 && Self.customSize(for: request.aspect) != Self.standardSize(for: request.aspect) {
            body["size"] = Self.standardSize(for: request.aspect)
            let urlRequest = try StudioHTTP.jsonRequest(url, headers: headers(key), body: body)
            let json = try await http.jsonObject(for: urlRequest)
            return try outputs(from: json)
        }
    }

    // MARK: - Edit

    private func edit(_ request: StudioRequest, key: String, base: URL, progress: StudioProgress) async throws -> [StudioOutput] {
        let prompt = try StudioPrompt.requireText(StudioPrompt.combined(request), what: "the change")
        let images = try StudioRequestCheck.requireImages(request, max: 16)
        progress(-1, "Preparing photo…")

        var form = StudioMultipartForm()
        form.addField("model", StudioRequestCheck.model(request, default: Self.defaultModel))
        form.addField("prompt", prompt)
        form.addField("n", String(StudioRequestCheck.clamp(request.count, 1...10)))
        form.addField("quality", Self.quality)
        form.addField("output_format", "png")
        // "auto" keeps the photo's own framing instead of forcing the composer's aspect.
        form.addField("size", "auto")
        for (index, image) in images.enumerated() {
            let prepared = StudioMedia.preparedImage(image)
            let type = StudioMedia.sniffType(prepared) ?? .jpeg
            form.addFile(
                "image[]",
                filename: "image-\(index).\(StudioMedia.fileExtension(for: type))",
                mimeType: StudioMedia.mimeType(for: type),
                data: prepared
            )
        }

        progress(-1, "Editing…")
        let urlRequest = StudioHTTP.multipartRequest(base.appending(path: "images/edits"), headers: headers(key), form: form)
        let json = try await http.jsonObject(for: urlRequest)
        return try outputs(from: json)
    }

    // MARK: - Helpers

    private func outputs(from json: [String: Any]) throws -> [StudioOutput] {
        let outputs = StudioJSON.objects(json["data"]).compactMap { item -> StudioOutput? in
            guard let b64 = StudioJSON.string(item["b64_json"]), let data = StudioMedia.decodeBase64(b64) else { return nil }
            return StudioMedia.imageOutput(data, mimeType: "image/png")
        }
        guard !outputs.isEmpty else { throw StudioError.invalidResponse("OpenAI returned no image.") }
        return outputs
    }

    /// Custom sizes that match the composer's aspect exactly; all satisfy the /16 and pixel rules.
    static func customSize(for aspect: StudioAspect) -> String {
        let size = aspect.size
        return "\(size.width)x\(size.height)"
    }

    static func standardSize(for aspect: StudioAspect) -> String {
        switch aspect {
        case .square: return "1024x1024"
        case .portrait, .tall: return "1024x1536"
        case .landscape, .wide: return "1536x1024"
        }
    }

    private func headers(_ key: String) -> [String: String] {
        ["Authorization": "Bearer \(key)"]
    }
}
