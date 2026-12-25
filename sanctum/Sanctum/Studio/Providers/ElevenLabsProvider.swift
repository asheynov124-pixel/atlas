// ElevenLabs: speech, sound effects, music, plus image and video "flows".
// Follows docs/research/elevenlabs.md (and its Verification section):
// - Base https://api.elevenlabs.io, header `xi-api-key`. Errors: 422 {detail:[...]}.
// - Speech: POST /v1/text-to-speech/{voice_id}?output_format=mp3_44100_128 {text, model_id, seed}.
//   Eleven v4 is documented only on POST /v1/text-to-dialogue {inputs:[{text,voice_id}], model_id},
//   so v4 goes there with a single input. Both return raw audio bytes.
// - Voices: GET /v2/voices?page_size=100&include_total_count=false, paginated by has_more/next_page_token.
// - Sound effects: POST /v1/sound-generation {text, model_id:"eleven_text_to_sound_v3", duration_seconds 0.5–30}.
// - Music: POST /v1/music {prompt, model_id:"music_v2_5" (sent explicitly: the API default is
//   the deprecated music_v1), music_length_ms clamped to 3,000–300,000}. output_format omitted (auto mp3).
// - Image / video: POST /v1/flows/image | /v1/flows/video → {id, status}; poll GET /v1/flows/{kind}/{id}
//   (images no faster than every 2 s, video no faster than every 10 s) until completed → signed
//   content_url (downloaded without the key) or failed → failure_reason / error_message.
//   Needs a Pro plan (402 paid_plan_required). Photos go as ephemeral inline_base64 references,
//   never as persistent assets. No webhook (there is no backend to receive it).
// UNVERIFIED in the brief: text-to-video on Veo with no frame (offered, the server decides),
// music latency (long-timeout session), exact SFX minimum (clamped to 0.5 s).

import Foundation

struct ElevenLabsProvider: StudioProvider {
    let id = "elevenlabs"
    let displayName = "ElevenLabs"
    let symbol = "waveform"
    let locality = Locality.cloud
    let requiresAPIKey = true
    /// The vault whose saved API key this provider uses (`APIKeyStore` is per slot).
    let slot: VaultSlot
    /// Tests answer requests without a network; nil uses `StudioHTTP`'s own sessions.
    var customSession: URLSession? = nil
    /// Remembers images and videos that were paid for but not collected yet.
    var jobMemory: StudioJobMemory = .shared

    static let baseURL = "https://api.elevenlabs.io"
    static let defaultSpeechModel = "eleven_multilingual_v2"
    static let dialogueModel = "eleven_v4"
    static let defaultSoundModel = "eleven_text_to_sound_v3"
    static let defaultMusicModel = "music_v2_5"
    static let defaultImageModel = "gemini-3-pro-image"
    static let defaultVideoModel = "veo-3.1-fast-generate-001"
    static let audioFormat = "mp3_44100_128"
    static let maxVoicePages = 5

    let models: [StudioModel] = [
        StudioModel(id: "eleven_multilingual_v2", displayName: "Multilingual v2", capabilities: [.speech]),
        StudioModel(id: "eleven_text_to_sound_v3", displayName: "Sound Effects v3", capabilities: [.soundEffect]),
        StudioModel(id: "music_v2_5", displayName: "Music v2.5", capabilities: [.music]),
        StudioModel(id: "gemini-3-pro-image", displayName: "Nano Banana Pro (Pro plan)", capabilities: [.textToImage, .editImage]),
        StudioModel(id: "veo-3.1-fast-generate-001", displayName: "Veo 3.1 Fast (Pro plan)", capabilities: [.imageToVideo, .textToVideo]),
        StudioModel(id: "eleven_v3", displayName: "Eleven v3 (expressive)", capabilities: [.speech]),
        StudioModel(id: "eleven_v4", displayName: "Eleven v4 (most expressive)", capabilities: [.speech]),
        StudioModel(id: "eleven_flash_v2_5", displayName: "Flash v2.5 (fast)", capabilities: [.speech]),
        StudioModel(id: "gpt-image-2.5-sunburst", displayName: "GPT Image 2.5 Sunburst (Pro plan)", capabilities: [.textToImage, .editImage]),
        StudioModel(id: "veo-3.1-generate-001", displayName: "Veo 3.1 (Pro plan)", capabilities: [.imageToVideo, .textToVideo]),
    ]

    private var http: StudioHTTP { StudioHTTP(serviceName: displayName, customSession: customSession) }
    /// Music and long speech are single synchronous calls that can run for minutes.
    private var longHTTP: StudioHTTP { StudioHTTP(serviceName: displayName, profile: .long, customSession: customSession) }

    func isReady() -> Bool { StudioKeys.has(id, slot: slot) }

    func run(_ request: StudioRequest, progress: @escaping StudioProgress) async throws -> [StudioOutput] {
        let key = try StudioKeys.require(id, name: displayName, slot: slot)
        do {
            switch request.capability {
            case .speech:
                return [try await speech(request, key: key, progress: progress)]
            case .soundEffect:
                return [try await soundEffect(request, key: key, progress: progress)]
            case .music:
                return [try await music(request, key: key, progress: progress)]
            case .textToImage, .editImage:
                return try await images(request, key: key, progress: progress)
            case .textToVideo, .imageToVideo:
                return [try await video(request, key: key, progress: progress)]
            }
        } catch StudioError.http(let status, let message) where status == 402 {
            throw StudioError.notConfigured(
                "This needs a paid ElevenLabs plan (image and video need Pro). ElevenLabs said: \(message)"
            )
        }
    }

    // MARK: - Voices

    func voices() async throws -> [StudioVoice] {
        let key = try StudioKeys.require(id, name: displayName, slot: slot)
        var voices: [StudioVoice] = []
        var seen = Set<String>()
        var pageToken: String?
        for _ in 0..<Self.maxVoicePages {
            var query = [
                URLQueryItem(name: "page_size", value: "100"),
                URLQueryItem(name: "include_total_count", value: "false"),
            ]
            if let pageToken { query.append(URLQueryItem(name: "next_page_token", value: pageToken)) }
            let url = try Self.url("v2/voices", query: query)
            let json = try await http.jsonObject(for: StudioHTTP.request(url, headers: Self.headers(key)))

            for voice in StudioJSON.objects(json["voices"]) {
                guard let voiceID = StudioJSON.string(voice["voice_id"]), !voiceID.isEmpty,
                      seen.insert(voiceID).inserted else { continue }
                let name = StudioJSON.string(voice["name"]) ?? "Voice"
                voices.append(StudioVoice(id: voiceID, name: name, detail: Self.voiceDetail(voice)))
            }

            guard (json["has_more"] as? Bool) == true,
                  let next = StudioJSON.string(json["next_page_token"]), !next.isEmpty else { break }
            pageToken = next
        }
        return voices
    }

    private static func voiceDetail(_ voice: [String: Any]) -> String {
        var parts: [String] = []
        if let labels = voice["labels"] as? [String: Any] {
            for key in ["gender", "age", "accent", "descriptive", "description", "use_case"] {
                if let value = StudioJSON.string(labels[key])?.trimmingCharacters(in: .whitespaces),
                   !value.isEmpty, !parts.contains(value) {
                    parts.append(value.replacingOccurrences(of: "_", with: " "))
                }
            }
        }
        if parts.isEmpty, let category = StudioJSON.string(voice["category"]), !category.isEmpty {
            parts.append(category.replacingOccurrences(of: "_", with: " ").capitalized)
        }
        return parts.joined(separator: " · ")
    }

    // MARK: - Audio

    private func speech(_ request: StudioRequest, key: String, progress: @escaping StudioProgress) async throws -> StudioOutput {
        let text = try StudioPrompt.requireText(StudioPrompt.trimmed(request.prompt), what: "the words to say")
        let voiceID = try await resolveVoice(request)
        let model = StudioRequestCheck.model(request, default: Self.defaultSpeechModel)
        let format = [URLQueryItem(name: "output_format", value: Self.audioFormat)]

        var body: [String: Any]
        let url: URL
        if model.hasPrefix("eleven_v4") {
            // v4 is documented only on Text to Dialogue; one input = one narrator.
            url = try Self.url("v1/text-to-dialogue", query: format)
            body = ["inputs": [["text": text, "voice_id": voiceID]], "model_id": model]
        } else {
            url = try Self.url("v1/text-to-speech/\(voiceID)", query: format)
            body = ["text": text, "model_id": model]
        }
        if let seed = Self.seed(request) { body["seed"] = seed }

        progress(-1, "Speaking…")
        let service = text.count > 3_000 ? longHTTP : http
        return try await audio(StudioHTTP.jsonRequest(url, headers: Self.headers(key), body: body), using: service)
    }

    /// Uses the chosen voice, else the first voice on the account.
    private func resolveVoice(_ request: StudioRequest) async throws -> String {
        if let chosen = request.voiceID?.trimmingCharacters(in: .whitespacesAndNewlines), !chosen.isEmpty {
            return chosen
        }
        guard let first = try await voices().first else {
            throw StudioError.notConfigured("Your ElevenLabs account has no voices yet. Add one in ElevenLabs, then pick it here.")
        }
        return first.id
    }

    private func soundEffect(_ request: StudioRequest, key: String, progress: @escaping StudioProgress) async throws -> StudioOutput {
        let text = try StudioPrompt.requireText(StudioPrompt.trimmed(request.prompt), what: "the sound")
        var body: [String: Any] = [
            "text": text,
            "model_id": StudioRequestCheck.model(request, default: Self.defaultSoundModel),
            "loop": false,
        ]
        if let seconds = request.durationSeconds {
            body["duration_seconds"] = StudioRequestCheck.clamp(seconds, 0.5...30)
        }
        let url = try Self.url("v1/sound-generation", query: [URLQueryItem(name: "output_format", value: Self.audioFormat)])
        progress(-1, "Making the sound…")
        return try await audio(StudioHTTP.jsonRequest(url, headers: Self.headers(key), body: body), using: http)
    }

    private func music(_ request: StudioRequest, key: String, progress: @escaping StudioProgress) async throws -> StudioOutput {
        let prompt = try StudioPrompt.requireText(StudioPrompt.combined(request), what: "the music")
        let seconds = request.durationSeconds ?? 30
        let lengthMS = StudioRequestCheck.clamp(Int((seconds * 1000).rounded()), 3_000...300_000)
        var body: [String: Any] = [
            "prompt": prompt,
            "model_id": StudioRequestCheck.model(request, default: Self.defaultMusicModel),
            "music_length_ms": lengthMS,
        ]
        if let seed = Self.seed(request) { body["seed"] = seed }
        let url = try Self.url("v1/music")
        progress(-1, "Composing… this can take a few minutes")
        return try await audio(StudioHTTP.jsonRequest(url, headers: Self.headers(key), body: body), using: longHTTP)
    }

    private func audio(_ urlRequest: URLRequest, using service: StudioHTTP) async throws -> StudioOutput {
        // The JSON builder asks for JSON back; these endpoints answer with audio bytes.
        var audioRequest = urlRequest
        audioRequest.setValue("audio/mpeg, */*", forHTTPHeaderField: "Accept")
        let (data, response) = try await service.data(for: audioRequest)
        guard !data.isEmpty else { throw StudioError.invalidResponse("ElevenLabs returned no audio.") }
        if response.mimeType?.lowercased().contains("json") == true {
            throw StudioError.invalidResponse(StudioHTTP.errorMessage(from: data, status: response.statusCode))
        }
        return StudioMedia.audioOutput(data, mimeType: response.mimeType)
    }

    // MARK: - Image and video flows

    func images(_ request: StudioRequest, key: String, progress: @escaping StudioProgress) async throws -> [StudioOutput] {
        let isEdit = request.capability == .editImage
        let prompt = try StudioPrompt.requireText(StudioPrompt.combined(request), what: isEdit ? "the change" : "what you'd like")
        var body: [String: Any] = [
            "model_id": StudioRequestCheck.model(request, default: Self.defaultImageModel),
            "prompt": prompt,
            // Edits keep the photo's own shape.
            "aspect_ratio": isEdit ? "auto" : request.aspect.rawValue,
        ]
        if isEdit {
            progress(-1, "Preparing photo…")
            body["images"] = try StudioRequestCheck.requireImages(request, max: 10).map(Self.inlineImage)
        }
        let createRequest = try StudioHTTP.jsonRequest(try Self.url("v1/flows/image"), headers: Self.headers(key), body: body)

        let provider = self
        let jobKey = StudioJobMemory.key(providerID: id, slot: slot, apiKey: key, request: request)
        return try await StudioFanOut.run(count: StudioRequestCheck.clamp(request.count, 1...4)) { _ in
            let output = try await provider.flow(
                kind: "image", create: createRequest, key: key, jobKey: jobKey, every: 3, progress: progress
            )
            return [output]
        }
    }

    func video(_ request: StudioRequest, key: String, progress: @escaping StudioProgress) async throws -> StudioOutput {
        let prompt = try StudioPrompt.requireText(StudioPrompt.trimmed(request.prompt), what: "the motion")
        let requested = request.durationSeconds ?? 8
        // Veo takes 4, 6 or 8 seconds: pick the nearest.
        let seconds = [4, 6, 8].min { abs(Double($0) - requested) < abs(Double($1) - requested) } ?? 8
        var body: [String: Any] = [
            "model_id": StudioRequestCheck.model(request, default: Self.defaultVideoModel),
            "prompt": prompt,
            "duration_secs": seconds,
            "aspect_ratio": Self.videoAspect(request.aspect),
            "resolution": "720p",
        ]
        if let negative = request.negativePrompt?.trimmingCharacters(in: .whitespacesAndNewlines), !negative.isEmpty {
            body["negative_prompt"] = negative
        }
        if let seed = Self.seed(request) { body["seed"] = seed }
        if request.capability == .imageToVideo {
            progress(-1, "Preparing photo…")
            let photo = try StudioRequestCheck.requireImages(request, max: 1)[0]
            body["start_frame"] = Self.inlineImage(photo)
        }
        let createRequest = try StudioHTTP.jsonRequest(try Self.url("v1/flows/video"), headers: Self.headers(key), body: body)
        let jobKey = StudioJobMemory.key(providerID: id, slot: slot, apiKey: key, request: request)
        return try await flow(kind: "video", create: createRequest, key: key, jobKey: jobKey, every: 10, progress: progress)
    }

    /// Starts a flow (or picks up the same one left waiting), polls it, then downloads the signed result
    /// (without the key).
    private func flow(
        kind: String,
        create: URLRequest,
        key: String,
        jobKey: StudioJobMemory.Key,
        every interval: TimeInterval,
        progress: @escaping StudioProgress
    ) async throws -> StudioOutput {
        progress(0, "Sending to ElevenLabs…")
        let service = http
        return try await StudioJobs.run(key: jobKey, memory: jobMemory) { () async throws -> String in
            // Billed from here on: sent once, never repeated.
            let created = try await service.jsonObject(for: create)
            guard let generationID = StudioJSON.string(created["id"]), !generationID.isEmpty else {
                throw StudioError.invalidResponse("ElevenLabs didn't return a generation id.")
            }
            return generationID
        } collect: { (generationID: String) async throws -> StudioOutput in
            var result = try await waitForFlow(kind: kind, id: generationID, key: key, every: interval, progress: progress)
            progress(1, "Downloading…")
            let file: (data: Data, mimeType: String?)
            do {
                file = try await service.download(result.url)
            } catch {
                if StudioPolling.isCancellation(error) { throw error }
                // The signed link may have run out: every status answer carries a fresh one.
                result = try await waitForFlow(kind: kind, id: generationID, key: key, every: interval, progress: progress)
                file = try await service.download(result.url)
            }
            let mime = result.mimeType ?? file.mimeType
            return kind == "video"
                ? StudioMedia.videoOutput(file.data, mimeType: mime)
                : StudioMedia.imageOutput(file.data, mimeType: mime)
        }
    }

    private struct FlowFile {
        let url: URL
        let mimeType: String?
    }

    private func waitForFlow(kind: String, id generationID: String, key: String, every interval: TimeInterval,
                             progress: @escaping StudioProgress) async throws -> FlowFile {
        let pollRequest = StudioHTTP.request(try Self.url("v1/flows/\(kind)/\(generationID)"), headers: Self.headers(key))
        let service = http
        return try await StudioPolling.wait(every: interval, progress: progress) { () async throws -> StudioPollResult<FlowFile> in
            let json = try await service.pollObject(for: pollRequest)
            switch StudioJSON.string(json["status"])?.lowercased() ?? "pending" {
            case "completed":
                guard let link = StudioJSON.string(json["content_url"]), let url = URL(string: link) else {
                    throw StudioError.invalidResponse("ElevenLabs finished without a file.")
                }
                return .finished(FlowFile(url: url, mimeType: StudioJSON.string(json["content_mime_type"])))
            case "failed":
                throw Self.flowFailure(json)
            case "generating":
                return .pending(fraction: -1, status: kind == "video" ? "Rendering video…" : "Generating…")
            default:
                return .pending(fraction: -1, status: "Waiting in line…")
            }
        }
    }

    private static func flowFailure(_ json: [String: Any]) -> StudioError {
        let reason = StudioJSON.string(json["failure_reason"]) ?? ""
        let message = StudioJSON.string(json["error_message"])
        switch reason {
        case "moderated":
            return .unsupported("ElevenLabs declined this request for safety reasons. Try rewording it.")
        case "timeout":
            return .timedOut
        case "invalid_parameters":
            return .unsupported(message ?? "ElevenLabs couldn't use these settings with this model.")
        case "charging_failed":
            return .notConfigured("ElevenLabs couldn't charge your account. Check your plan and credits.")
        default:
            return .invalidResponse(message ?? "ElevenLabs couldn't finish (\(reason.isEmpty ? "unknown error" : reason)).")
        }
    }

    // MARK: - Helpers

    private static func headers(_ key: String) -> [String: String] { ["xi-api-key": key] }

    private static func url(_ path: String, query: [URLQueryItem] = []) throws -> URL {
        guard var components = URLComponents(string: baseURL) else {
            throw StudioError.notConfigured("ElevenLabs address is invalid.")
        }
        components.path = "/" + path
        if !query.isEmpty { components.queryItems = query }
        guard let url = components.url else { throw StudioError.invalidResponse("Couldn't build an ElevenLabs address.") }
        return url
    }

    /// An ephemeral reference: ElevenLabs may delete it after the generation.
    private static func inlineImage(_ data: Data) -> [String: Any] {
        let prepared = StudioMedia.preparedImage(data)
        return [
            "type": "inline_base64",
            "content_base64": prepared.base64EncodedString(),
            "mime_type": StudioMedia.mimeType(of: prepared),
        ]
    }

    private static func seed(_ request: StudioRequest) -> Int? {
        request.seed.map { StudioRequestCheck.clamp($0, 0...4_294_967_295) }
    }

    /// Veo flows take only 16:9 and 9:16.
    private static func videoAspect(_ aspect: StudioAspect) -> String {
        switch aspect {
        case .portrait, .tall: return "9:16"
        case .square, .landscape, .wide: return "16:9"
        }
    }
}
