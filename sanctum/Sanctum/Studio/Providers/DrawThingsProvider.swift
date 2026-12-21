// Draw Things on the user's own Mac, through its HTTP API server.
// Follows docs/research/draw-things-local.md, section 1 and its Verification section:
// - Plain HTTP, no auth, one job at a time, synchronous (answers only when done): long timeout.
// - Routes: POST /sdapi/v1/txt2img, POST /sdapi/v1/img2img, GET /sdapi/v1/options (health check,
//   answers even mid-generation). Nothing else exists (no progress, no interrupt).
// - Unknown keys are rejected, so only an allow-list is sent: prompt, negative_prompt, model
//   (omitted to keep the model chosen in the app), width/height (multiples of 64), seed (always
//   explicit, since the answer carries no seed), strength (img2img), batch_count.
//   Never sent: compression_artifacts, compression_artifacts_quality, color_calibration,
//   expand_prompt_to_json (they always fail).
// - img2img: exactly one init_images entry, raw base64 with no prefix and no line breaks, with a
//   pixel size exactly equal to width/height. No masks over HTTP.
// - Success: {"images":[base64 PNG]}. Errors: 422 {error, detail}; `detail` is shown.
// UNVERIFIED in the brief: the in-app default port 7860 (used as the default here), the bind
// address of "allow all connections", HEIC in init_images (inputs are re-encoded to PNG anyway).

import Foundation

struct DrawThingsProvider: StudioProvider {
    let id = "drawthings"
    let displayName = "Draw Things"
    let symbol = "desktopcomputer"
    let locality = Locality.yourComputer
    let requiresAPIKey = false
    /// The vault whose saved address this provider uses (`LocalBackendSettings` is per slot).
    let slot: VaultSlot

    static let defaultPort = 7860
    /// Model id meaning "whatever is selected in Draw Things": the `model` key is left out.
    static let currentModelID = "current"
    static let defaultStrength = 0.6

    let models: [StudioModel] = [
        StudioModel(id: DrawThingsProvider.currentModelID, displayName: "Model chosen in Draw Things",
                    capabilities: [.textToImage, .editImage]),
    ]

    private var http: StudioHTTP { StudioHTTP(serviceName: displayName, profile: .long, ownComputer: true) }

    func isReady() -> Bool { configuredBaseURL() != nil }

    private func configuredBaseURL() -> URL? {
        Self.baseURL(LocalBackendSettings.drawThingsBaseURL(for: slot))
    }

    /// The address as typed, if `StudioLocalURL` accepts it.
    static func baseURL(_ text: String) -> URL? {
        StudioLocalURL.parse(text, defaultPort: defaultPort)
    }

    /// True when a Draw Things HTTP server answers at `baseURL` (GET /sdapi/v1/options).
    /// Quick: gives up after a few seconds. Never throws.
    static func probe(baseURL: String) async -> Bool {
        guard let base = Self.baseURL(baseURL),
              let url = try? StudioLocalURL.endpoint(base, "sdapi/v1/options") else { return false }
        var request = StudioHTTP.request(url)
        request.timeoutInterval = 6
        do {
            let json = try await StudioHTTP(serviceName: "Draw Things", ownComputer: true).jsonObject(for: request)
            return !json.isEmpty
        } catch {
            return false
        }
    }

    func run(_ request: StudioRequest, progress: @escaping StudioProgress) async throws -> [StudioOutput] {
        guard let base = configuredBaseURL() else {
            throw StudioError.notConfigured("Add your Draw Things address in Studio settings, for example http://100.101.102.103:7860.")
        }
        let prompt = try StudioPrompt.requireText(StudioPrompt.trimmed(request.prompt))
        let seed = request.seed.map { StudioRequestCheck.clamp($0, 0...Int(UInt32.max)) } ?? StudioLocalURL.randomSeed()

        var body: [String: Any] = [
            "prompt": prompt,
            "negative_prompt": StudioPrompt.trimmed(request.negativePrompt),
            "seed": seed,
            "batch_count": StudioRequestCheck.clamp(request.count, 1...4),
        ]
        let model = StudioPrompt.trimmed(request.modelID)
        if !model.isEmpty, model != Self.currentModelID { body["model"] = model }

        let route: String
        switch request.capability {
        case .textToImage:
            route = "sdapi/v1/txt2img"
            let size = Self.snapped(request.aspect.size)
            body["width"] = size.width
            body["height"] = size.height
        case .editImage:
            route = "sdapi/v1/img2img"
            progress(-1, "Preparing photo…")
            let photo = try StudioRequestCheck.requireImages(request, max: 1)[0]
            let size = Self.editSize(for: photo, fallback: request.aspect)
            guard let fitted = StudioMedia.filledImage(photo, width: size.width, height: size.height) else {
                throw StudioError.unsupported("Couldn't read that photo.")
            }
            body["width"] = size.width
            body["height"] = size.height
            body["init_images"] = [fitted.base64EncodedString()]
            body["strength"] = StudioRequestCheck.clamp(request.strength ?? Self.defaultStrength, 0...1)
        case .textToVideo, .imageToVideo, .speech, .soundEffect, .music:
            throw StudioError.unsupported("Draw Things here makes images only.")
        }

        let urlRequest = try StudioHTTP.jsonRequest(try StudioLocalURL.endpoint(base, route), body: body)
        progress(-1, "Drawing on your computer… this can take a minute")
        let json = try await http.jsonObject(for: urlRequest)

        let outputs = Self.outputs(from: json, seed: seed)
        guard !outputs.isEmpty else {
            throw StudioError.invalidResponse("Draw Things returned no image.")
        }
        return outputs
    }

    private static func outputs(from json: [String: Any], seed: Int) -> [StudioOutput] {
        let encoded = (json["images"] as? [Any])?.compactMap { $0 as? String } ?? []
        return encoded.enumerated().compactMap { index, text in
            guard let data = StudioMedia.decodeBase64(text), !data.isEmpty else { return nil }
            // Only the first image is known to use exactly this seed.
            return StudioMedia.imageOutput(data, mimeType: "image/png", seed: index == 0 ? seed : nil)
        }
    }

    /// Width and height rounded to multiples of 64 within the server's range.
    private static func snapped(_ size: (width: Int, height: Int)) -> (width: Int, height: Int) {
        func snap(_ value: Int) -> Int {
            let rounded = Int((Double(value) / 64).rounded()) * 64
            return StudioRequestCheck.clamp(rounded, 256...2048)
        }
        return (snap(size.width), snap(size.height))
    }

    /// About one megapixel in the photo's own shape, so edits keep their framing.
    private static func editSize(for photo: Data, fallback: StudioAspect) -> (width: Int, height: Int) {
        guard let pixels = StudioMedia.orientedPixelSize(photo), pixels.width > 0, pixels.height > 0 else {
            return snapped(fallback.size)
        }
        let scale = (1_048_576 / Double(pixels.width * pixels.height)).squareRoot()
        return snapped((Int(Double(pixels.width) * scale), Int(Double(pixels.height) * scale)))
    }
}
