// Shared networking for Studio providers.
// - Ephemeral URLSession: no disk cache, no cookies, so generated media never lands in a URL cache.
// - Maps non-2xx answers to StudioError.http with the provider's own error message.
// - Never logs API keys, prompts, payloads or response bodies (only service name + status code).
// - Honours Task cancellation (URLSession's async API cancels the request; we map it to .cancelled).
// - `ownComputer` traffic (Draw Things, ComfyUI) bypasses any configured HTTP proxy, and plain HTTP to a MagicDNS
//   name is sent only while that name resolves to a Tailscale address (TailnetNameCheck).

import Foundation
import os

struct StudioHTTP: Sendable {
    enum Profile: Sendable {
        /// 120 s idle per request, 600 s for the whole transfer.
        case standard
        /// For synchronous generation calls that sit silent for minutes before answering
        /// (Draw Things, Gemini 4K / Omni video, OpenAI "up to 2 minutes", long music).
        case long
    }

    /// Shown in error messages, e.g. "OpenAI".
    let serviceName: String
    var profile: Profile = .standard
    /// A backend on the owner's own computer (Draw Things, ComfyUI), usually over plain HTTP: uses sessions that
    /// ignore any system or VPN-profile HTTP proxy, and checks MagicDNS names before sending (see `data(for:)`).
    /// Cloud providers leave it off and keep the system's proxy settings.
    var ownComputer = false

    private static let logger = Logger(subsystem: "app.sanctum", category: "studio.http")

    static let standardSession = makeSession(requestTimeout: 120, resourceTimeout: 600)
    static let longSession = makeSession(requestTimeout: 600, resourceTimeout: 900)
    static let directStandardSession = makeSession(requestTimeout: 120, resourceTimeout: 600, direct: true)
    static let directLongSession = makeSession(requestTimeout: 600, resourceTimeout: 900, direct: true)

    private static func makeSession(requestTimeout: TimeInterval, resourceTimeout: TimeInterval,
                                    direct: Bool = false) -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = requestTimeout
        config.timeoutIntervalForResource = resourceTimeout
        config.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        config.urlCache = nil
        config.httpShouldSetCookies = false
        config.httpCookieAcceptPolicy = .never
        config.waitsForConnectivity = false
        // Photos and prompts for the owner's own computer go straight there, never through a proxy.
        if direct { config.connectionProxyDictionary = [:] }
        return URLSession(configuration: config)
    }

    private var session: URLSession {
        switch (profile, ownComputer) {
        case (.standard, false): return Self.standardSession
        case (.long, false): return Self.longSession
        case (.standard, true): return Self.directStandardSession
        case (.long, true): return Self.directLongSession
        }
    }

    /// The text shown when a `…ts.net` address doesn't resolve into Tailscale's ranges.
    static let nameNotOnTailnetMessage =
        "Your Mac's name didn't resolve to a Tailscale address. Turn on Tailscale on this iPhone, or use the Mac's 100.x address."

    /// Plain HTTP to a MagicDNS name only while it resolves to Tailscale addresses (otherwise a hostile network's
    /// resolver could send it elsewhere). https, address literals and other hosts pass without a lookup.
    private func requireTailnetRoute(for request: URLRequest) async throws {
        guard ownComputer, let url = request.url, url.scheme?.lowercased() == "http", let host = url.host else { return }
        let bare = host.trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
        if await TailnetNameCheck.shared.outcome(for: bare) == .notOnTailnet {
            let name = serviceName
            Self.logger.error("\(name, privacy: .public) host name didn't resolve to a tailnet address; nothing sent")
            throw StudioError.notConfigured(Self.nameNotOnTailnetMessage)
        }
    }

    // MARK: - Building requests

    static func request(_ url: URL, method: String = "GET", headers: [String: String] = [:]) -> URLRequest {
        var request = URLRequest(url: url)
        request.httpMethod = method
        for (name, value) in headers {
            request.setValue(value, forHTTPHeaderField: name)
        }
        return request
    }

    static func jsonRequest(
        _ url: URL,
        method: String = "POST",
        headers: [String: String] = [:],
        body: [String: Any]
    ) throws -> URLRequest {
        var request = Self.request(url, method: method, headers: headers)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try StudioJSON.data(body)
        return request
    }

    static func multipartRequest(
        _ url: URL,
        headers: [String: String] = [:],
        form: StudioMultipartForm
    ) -> URLRequest {
        var request = Self.request(url, method: "POST", headers: headers)
        request.setValue(form.contentType, forHTTPHeaderField: "Content-Type")
        request.httpBody = form.encoded()
        return request
    }

    // MARK: - Sending

    /// Sends the request and returns the body of a 2xx answer.
    func data(for request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let name = serviceName
        do {
            try Task.checkCancellation()
            try await requireTailnetRoute(for: request)
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else {
                throw StudioError.invalidResponse("\(name) did not answer over HTTP.")
            }
            guard (200..<300).contains(http.statusCode) else {
                let status = http.statusCode
                Self.logger.error("\(name, privacy: .public) answered HTTP \(status, privacy: .public)")
                throw StudioError.http(status: status, message: Self.errorMessage(from: data, status: status))
            }
            return (data, http)
        } catch let error as StudioError {
            throw error
        } catch is CancellationError {
            throw StudioError.cancelled
        } catch let error as URLError {
            throw Self.map(error, serviceName: name)
        } catch {
            if Task.isCancelled { throw StudioError.cancelled }
            throw StudioError.invalidResponse(error.localizedDescription)
        }
    }

    /// Sends the request and parses a JSON object answer.
    func jsonObject(for request: URLRequest) async throws -> [String: Any] {
        let (data, _) = try await data(for: request)
        return try StudioJSON.object(from: data, service: serviceName)
    }

    /// Downloads a generated file. Pass headers only when the URL is on the provider's own
    /// API host; signed storage URLs must never receive the API key.
    func download(_ url: URL, headers: [String: String] = [:]) async throws -> (data: Data, mimeType: String?) {
        let (data, http) = try await data(for: Self.request(url, headers: headers))
        guard !data.isEmpty else {
            throw StudioError.invalidResponse("\(serviceName) returned an empty file.")
        }
        return (data, http.mimeType)
    }

    // MARK: - Errors

    private static func map(_ error: URLError, serviceName: String) -> StudioError {
        switch error.code {
        case .cancelled:
            return .cancelled
        case .timedOut:
            return .timedOut
        case .appTransportSecurityRequiresSecureConnection:
            return .notConfigured("\(serviceName) needs an https:// address, or a local network address the app allows.")
        case .notConnectedToInternet, .networkConnectionLost, .dataNotAllowed, .internationalRoamingOff:
            return .notConfigured("You're offline, so \(serviceName) can't be reached.")
        case .cannotFindHost, .cannotConnectToHost, .dnsLookupFailed:
            return .notConfigured("Couldn't reach \(serviceName). Check the address and that it's running.")
        default:
            return .notConfigured("Couldn't reach \(serviceName). \(error.localizedDescription)")
        }
    }

    /// Pulls a human-readable message out of the common provider error shapes:
    /// {"error":{"message"}}, {"error":"..."}, {"detail":"..."}, {"detail":[{"msg"}]},
    /// {"message"}, {"error_message"}.
    static func errorMessage(from data: Data, status: Int) -> String {
        let fallback = HTTPURLResponse.localizedString(forStatusCode: status)
        guard !data.isEmpty else { return fallback }
        if let object = try? JSONSerialization.jsonObject(with: data),
           let message = findMessage(in: object, depth: 0) {
            return clip(message)
        }
        if let text = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines),
           !text.isEmpty, !text.hasPrefix("<") {
            return clip(text)
        }
        return fallback
    }

    private static func findMessage(in object: Any, depth: Int) -> String? {
        guard depth < 5 else { return nil }
        if let text = object as? String {
            let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? nil : trimmed
        }
        if let array = object as? [Any] {
            for element in array {
                if let message = findMessage(in: element, depth: depth + 1) { return message }
            }
            return nil
        }
        guard let dictionary = object as? [String: Any] else { return nil }
        for key in ["message", "error_message", "detail", "error", "msg", "errors", "reason"] {
            if let value = dictionary[key], let message = findMessage(in: value, depth: depth + 1) {
                return message
            }
        }
        return nil
    }

    private static func clip(_ text: String) -> String {
        text.count > 300 ? String(text.prefix(300)) + "…" : text
    }
}

/// Tolerant JSON helpers: providers parse answers as dictionaries so that unknown or
/// missing fields never break decoding.
enum StudioJSON {
    static func data(_ object: [String: Any]) throws -> Data {
        guard JSONSerialization.isValidJSONObject(object) else {
            throw StudioError.invalidResponse("Could not build the request.")
        }
        return try JSONSerialization.data(withJSONObject: object)
    }

    static func object(from data: Data, service: String) throws -> [String: Any] {
        guard let object = try? JSONSerialization.jsonObject(with: data),
              let dictionary = object as? [String: Any] else {
            throw StudioError.invalidResponse("\(service) sent something that isn't JSON.")
        }
        return dictionary
    }

    static func string(_ value: Any?) -> String? {
        if let text = value as? String { return text.isEmpty ? nil : text }
        if let number = value as? NSNumber { return number.stringValue }
        return nil
    }

    static func int(_ value: Any?) -> Int? {
        if let number = value as? NSNumber { return number.intValue }
        if let text = value as? String { return Int(text) }
        return nil
    }

    static func double(_ value: Any?) -> Double? {
        if let number = value as? NSNumber { return number.doubleValue }
        if let text = value as? String { return Double(text) }
        return nil
    }

    static func objects(_ value: Any?) -> [[String: Any]] {
        (value as? [Any])?.compactMap { $0 as? [String: Any] } ?? []
    }
}
