// Small helpers shared by the provider implementations.

import Foundation

enum StudioKeys {
    /// The API key `slot`'s vault saved, or StudioError.missingAPIKey naming the provider.
    static func require(_ providerID: String, name: String, slot: VaultSlot) throws -> String {
        guard let key = APIKeyStore.key(for: providerID, slot: slot) else { throw StudioError.missingAPIKey(name) }
        return key
    }

    static func has(_ providerID: String, slot: VaultSlot) -> Bool {
        APIKeyStore.key(for: providerID, slot: slot) != nil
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

/// Addresses for backends on the user's own computer (Draw Things, ComfyUI). Prompts and photos go there,
/// usually over plain HTTP, so only addresses that can't be answered by a stranger on the same network are taken.
enum StudioLocalURL {
    /// Why an address was refused, in words for the settings screen.
    enum Refusal: Equatable, Sendable {
        /// Not an http(s) address with a host.
        case malformed
        /// A `.local` name, which any device on the same Wi-Fi can answer for.
        case localName
        /// A one-word name such as "studio-mac" or "localhost", which the local network resolves.
        case shortName
        /// A public IP address: Sanctum sends nothing there.
        case publicAddress
        /// An internet name over plain http.
        case plainHTTPToInternet

        var message: String {
            switch self {
            case .malformed:
                return "That doesn't look like an address. Type your Mac's Tailscale address, for example 100.101.102.103, or its local IP like 192.168.1.20."
            case .localName:
                return "Use your Mac's Tailscale address (100.x.y.z or name.tailnet.ts.net) or its local IP like 192.168.1.20. Names ending in .local can be answered by anyone on the same Wi-Fi."
            case .shortName:
                return "Use your Mac's Tailscale address (100.x.y.z or name.tailnet.ts.net) or its local IP like 192.168.1.20. A one-word name can be answered by anyone on the same Wi-Fi."
            case .publicAddress:
                return "That's a public internet address, so Sanctum won't send photos there. Use your Mac's Tailscale address (100.x.y.z or name.tailnet.ts.net) or its local IP like 192.168.1.20."
            case .plainHTTPToInternet:
                return "Plain http only goes to your Mac's Tailscale address (100.x.y.z or name.tailnet.ts.net) or a local IP like 192.168.1.20. For a computer on the internet, type its https:// address."
            }
        }
    }

    enum Verdict: Equatable, Sendable {
        case empty
        case accepted(URL)
        case refused(Refusal)
    }

    /// Parses what the user typed: "100.101.102.103", "192.168.1.20:7860", "http://[fd7a:115c:a1e0::1]:8188",
    /// "http://mac.tailnet.ts.net:7860", "https://comfy.example.com". Adds http:// when no scheme is given and
    /// the backend's default port when plain HTTP has none. nil when empty or refused (`check` says why).
    static func parse(_ text: String, defaultPort: Int) -> URL? {
        if case .accepted(let url) = check(text, defaultPort: defaultPort) { return url }
        return nil
    }

    /// The refusal text for an address the user typed, or nil when it is empty or accepted.
    static func problem(_ text: String, defaultPort: Int) -> String? {
        if case .refused(let refusal) = check(text, defaultPort: defaultPort) { return refusal.message }
        return nil
    }

    /// Which hosts are taken:
    /// - plain http: only what Harbor's LAN-allowing rule accepts (`HarborPairing.isAllowedHost(_, allowLAN: true)`):
    ///   Tailscale addresses, `<machine>.<tailnet>.ts.net` names and private address literals (10/8, 172.16/12,
    ///   192.168/16, 169.254/16, 127/8, fc00::/7, fe80::/10, ::1). Never `.local`, one-word or public names, nor a
    ///   public IP. A `…ts.net` name is also checked to resolve into Tailscale's ranges before each request
    ///   (`StudioHTTP`, `TailnetNameCheck`).
    /// - https: the same, plus a fully qualified internet name (the certificate then has to match). Never a
    ///   public IP literal, nor `.local` or one-word names.
    static func check(_ text: String, defaultPort: Int) -> Verdict {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return .empty }
        let withScheme = trimmed.contains("://") ? trimmed : "http://" + trimmed
        guard var components = URLComponents(string: withScheme),
              let scheme = components.scheme?.lowercased(), scheme == "http" || scheme == "https",
              let rawHost = components.host, !rawHost.isEmpty else { return .refused(.malformed) }
        let host = rawHost.trimmingCharacters(in: CharacterSet(charactersIn: "[]")).lowercased()
        guard !host.isEmpty else { return .refused(.malformed) }
        if let refusal = refusal(host: host, https: scheme == "https") { return .refused(refusal) }

        components.scheme = scheme
        if components.port == nil, scheme == "http" { components.port = defaultPort }
        components.query = nil
        components.fragment = nil
        components.user = nil
        components.password = nil
        while components.path.hasSuffix("/") { components.path.removeLast() }
        guard let url = components.url else { return .refused(.malformed) }
        return .accepted(url)
    }

    private static func refusal(host: String, https: Bool) -> Refusal? {
        if HarborPairing.isAllowedHost(host, allowLAN: true) { return nil }
        if HarborPairing.isAddressLiteral(host) { return .publicAddress }
        // A trailing dot would slip a name past the `…ts.net` resolution check; nobody types one on purpose.
        if host.hasSuffix(".") || host.hasPrefix(".") { return .malformed }
        if host == "local" || host.hasSuffix(".local") { return .localName }
        if host == "localhost" || host.hasSuffix(".localhost") || !host.contains(".") { return .shortName }
        guard isQualifiedInternetName(host) else { return .malformed }
        return https ? nil : .plainHTTPToInternet
    }

    /// At least two labels of letters, digits and inner hyphens (1–63 each) and a top-level label that isn't
    /// all digits, so a mistyped address such as "192.168.1" isn't taken as a name.
    private static func isQualifiedInternetName(_ host: String) -> Bool {
        guard host.count <= 253 else { return false }
        let labels = host.split(separator: ".", omittingEmptySubsequences: false)
        let allowed = Set("abcdefghijklmnopqrstuvwxyz0123456789-")
        guard labels.count >= 2, let top = labels.last, !top.allSatisfy({ $0.isNumber }) else { return false }
        return labels.allSatisfy { label in
            !label.isEmpty && label.count <= 63 && label.allSatisfy(allowed.contains)
                && !label.hasPrefix("-") && !label.hasSuffix("-")
        }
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
