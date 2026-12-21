// Small helpers shared by the provider implementations.

import Foundation

enum StudioKeys {
    /// The stored API key, or StudioError.missingAPIKey naming the provider.
    static func require(_ providerID: String, name: String) throws -> String {
        guard let key = APIKeyStore.key(for: providerID) else { throw StudioError.missingAPIKey(name) }
        return key
    }

    static func has(_ providerID: String) -> Bool {
        APIKeyStore.key(for: providerID) != nil
    }
}

enum StudioPrompt {
    static func trimmed(_ text: String?) -> String {
        text?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }

    /// For providers with no negative-prompt field: "prompt\n\nAvoid: negative".
    static func combined(_ request: StudioRequest) -> String {
        let prompt = trimmed(request.prompt)
        let negative = trimmed(request.negativePrompt)
        guard !negative.isEmpty else { return prompt }
        return prompt.isEmpty ? "Avoid: \(negative)" : "\(prompt)\n\nAvoid: \(negative)"
    }

    static func requireText(_ text: String, what: String = "what you'd like") throws -> String {
        guard !text.isEmpty else { throw StudioError.unsupported("Describe \(what) first.") }
        return text
    }
}

enum StudioRequestCheck {
    static func requireImages(_ request: StudioRequest, max: Int? = nil) throws -> [Data] {
        guard !request.inputImages.isEmpty else {
            throw StudioError.unsupported("Pick a photo first.")
        }
        guard let max else { return request.inputImages }
        return Array(request.inputImages.prefix(max))
    }

    static func clamp(_ value: Int, _ range: ClosedRange<Int>) -> Int {
        Swift.min(Swift.max(value, range.lowerBound), range.upperBound)
    }

    static func clamp(_ value: Double, _ range: ClosedRange<Double>) -> Double {
        Swift.min(Swift.max(value, range.lowerBound), range.upperBound)
    }

    /// Model id from the request, or the provider default when the UI left it empty.
    static func model(_ request: StudioRequest, default fallback: String) -> String {
        let id = StudioPrompt.trimmed(request.modelID)
        return id.isEmpty ? fallback : id
    }
}

/// Runs `count` single-output jobs for providers that return one result per call,
/// a few at a time. Returns whatever succeeded; throws only if every job failed.
enum StudioFanOut {
    static func run(
        count: Int,
        maxConcurrent: Int = 3,
        job: @escaping @Sendable (Int) async throws -> [StudioOutput]
    ) async throws -> [StudioOutput] {
        let total = Swift.max(1, count)
        if total == 1 { return try await job(0) }

        let results: [(Int, Result<[StudioOutput], Error>)] = await withTaskGroup(
            of: (Int, Result<[StudioOutput], Error>).self
        ) { group in
            var next = 0
            while next < Swift.min(total, maxConcurrent) {
                let index = next
                next += 1
                group.addTask { await StudioFanOut.attempt(index, job) }
            }

            var collected: [(Int, Result<[StudioOutput], Error>)] = []
            while let result = await group.next() {
                collected.append(result)
                if next < total, !Task.isCancelled {
                    let index = next
                    next += 1
                    group.addTask { await StudioFanOut.attempt(index, job) }
                }
            }
            return collected
        }

        if Task.isCancelled { throw StudioError.cancelled }
        let ordered = results.sorted { $0.0 < $1.0 }
        let outputs = ordered.flatMap { (try? $0.1.get()) ?? [] }
        if outputs.isEmpty, let firstFailure = ordered.lazy.compactMap({ entry -> Error? in
            if case .failure(let error) = entry.1 { return error }
            return nil
        }).first {
            throw firstFailure
        }
        return outputs
    }

    private static func attempt(
        _ index: Int,
        _ job: @Sendable (Int) async throws -> [StudioOutput]
    ) async -> (Int, Result<[StudioOutput], Error>) {
        do {
            return (index, .success(try await job(index)))
        } catch {
            return (index, .failure(error))
        }
    }
}

/// Addresses for backends on the user's own computer (Draw Things, ComfyUI).
enum StudioLocalURL {
    /// Parses what the user typed: "100.101.102.103", "my-mac.local:7860", "http://host:8188",
    /// "https://mac.tailnet.ts.net". Adds http:// when no scheme is given and the backend's
    /// default port when plain HTTP has none. Only http and https are accepted.
    static func parse(_ text: String, defaultPort: Int) -> URL? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        let withScheme = trimmed.contains("://") ? trimmed : "http://" + trimmed
        guard var components = URLComponents(string: withScheme),
              let scheme = components.scheme?.lowercased(), scheme == "http" || scheme == "https",
              let host = components.host, !host.isEmpty else { return nil }
        components.scheme = scheme
        if components.port == nil, scheme == "http" { components.port = defaultPort }
        components.query = nil
        components.fragment = nil
        components.user = nil
        components.password = nil
        while components.path.hasSuffix("/") { components.path.removeLast() }
        return components.url
    }

    /// `base` + a path such as "sdapi/v1/txt2img", keeping any path prefix in `base`
    /// (for a reverse proxy).
    static func endpoint(_ base: URL, _ path: String, query: [URLQueryItem] = []) throws -> URL {
        guard var components = URLComponents(url: base, resolvingAgainstBaseURL: false) else {
            throw StudioError.notConfigured("That computer address doesn't look right.")
        }
        components.path += "/" + path
        if !query.isEmpty { components.queryItems = query }
        guard let url = components.url else {
            throw StudioError.notConfigured("That computer address doesn't look right.")
        }
        return url
    }

    /// A random seed in Draw Things' and ComfyUI's shared range, so results can be reproduced.
    static func randomSeed() -> Int { Int.random(in: 0...Int(UInt32.max)) }
}
