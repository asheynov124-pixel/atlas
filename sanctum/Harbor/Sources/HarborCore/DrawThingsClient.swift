import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Exactly the keys Harbor sends to Draw Things' `POST /sdapi/v1/img2img`.
public struct Img2ImgRequest: Encodable, Equatable, Sendable {
    public var prompt: String
    public var negativePrompt: String
    public var strength: Double
    public var steps: Int
    public var guidanceScale: Double
    public var seed: Int
    public var width: Int
    public var height: Int
    public var initImages: [String]
    /// Sent only when non-empty.
    public var model: String?

    enum CodingKeys: String, CodingKey {
        case prompt
        case negativePrompt = "negative_prompt"
        case strength, steps
        case guidanceScale = "guidance_scale"
        case seed, width, height
        case initImages = "init_images"
        case model
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(prompt, forKey: .prompt)
        try c.encode(negativePrompt, forKey: .negativePrompt)
        try c.encode(strength, forKey: .strength)
        try c.encode(steps, forKey: .steps)
        try c.encode(guidanceScale, forKey: .guidanceScale)
        try c.encode(seed, forKey: .seed)
        try c.encode(width, forKey: .width)
        try c.encode(height, forKey: .height)
        try c.encode(initImages, forKey: .initImages)
        if let model, !model.isEmpty { try c.encode(model, forKey: .model) }
    }
}

public enum DrawThingsError: Error, Equatable {
    case unreachable
    case httpStatus(Int)
    case badResponse
    case cancelled

    public var message: String {
        switch self {
        case .unreachable: return "Draw Things isn't answering. Open it and turn on Settings → Advanced → API Server."
        case .httpStatus(let code): return "Draw Things answered with HTTP \(code)."
        case .badResponse: return "Draw Things sent back something that isn't an image."
        case .cancelled: return "Cancelled."
        }
    }
}

/// A tiny client for Draw Things' Stable-Diffusion-compatible HTTP API on this Mac.
public struct DrawThingsClient: Sendable {
    public let baseURL: URL

    public init(baseURL: URL) {
        self.baseURL = baseURL
    }

    public init?(string: String) {
        guard let url = HarborConfig.validDrawThingsURL(string) else { return nil }
        self.init(baseURL: url)
    }

    private func endpoint(_ path: String) -> URL {
        baseURL.appendingPathComponent("sdapi").appendingPathComponent("v1").appendingPathComponent(path)
    }

    private static func session(timeout: TimeInterval) -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = timeout
        configuration.timeoutIntervalForResource = max(timeout, 60)
        #if os(macOS)
        configuration.waitsForConnectivity = false
        #endif
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        // Night-shift requests carry decrypted vault photos: never route them through a system or MDM proxy,
        // same as every other Harbor and Studio session.
        configuration.connectionProxyDictionary = [:]
        return URLSession(configuration: configuration)
    }

    /// `GET /sdapi/v1/options` with a short timeout (1 second by default).
    public func probe(timeout: TimeInterval = 1) async -> Bool {
        (try? await options(timeout: timeout)) != nil
    }

    /// The options dictionary; its `model` key names the loaded model.
    public func options(timeout: TimeInterval = 5) async throws -> [String: Any] {
        var request = URLRequest(url: endpoint("options"))
        request.httpMethod = "GET"
        request.timeoutInterval = timeout
        let session = DrawThingsClient.session(timeout: timeout)
        defer { session.finishTasksAndInvalidate() }
        let (data, response): (Data, URLResponse)
        do {
            (data, response) = try await session.data(for: request)
        } catch {
            throw DrawThingsError.unreachable
        }
        guard let http = response as? HTTPURLResponse else { throw DrawThingsError.badResponse }
        guard http.statusCode == 200 else { throw DrawThingsError.httpStatus(http.statusCode) }
        guard let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw DrawThingsError.badResponse
        }
        return object
    }

    public func currentModel() async -> String? {
        guard let options = try? await options() else { return nil }
        if let model = options["model"] as? String, !model.isEmpty { return model }
        if let model = options["sd_model_checkpoint"] as? String, !model.isEmpty { return model }
        return nil
    }

    /// Runs one img2img generation and returns the first image's bytes (PNG from Draw Things).
    /// Generation can take minutes, so the idle timeout is long. Honours task cancellation.
    public func img2img(_ body: Img2ImgRequest, timeout: TimeInterval = 1800) async throws -> Data {
        var request = URLRequest(url: endpoint("img2img"))
        request.httpMethod = "POST"
        request.timeoutInterval = timeout
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try JSONEncoder().encode(body)

        let session = DrawThingsClient.session(timeout: timeout)
        defer { session.finishTasksAndInvalidate() }
        let (data, response): (Data, URLResponse)
        do {
            (data, response) = try await session.data(for: request)
        } catch {
            if Task.isCancelled { throw DrawThingsError.cancelled }
            if let urlError = error as? URLError, urlError.code == .cancelled { throw DrawThingsError.cancelled }
            throw DrawThingsError.unreachable
        }
        guard let http = response as? HTTPURLResponse else { throw DrawThingsError.badResponse }
        guard http.statusCode == 200 else { throw DrawThingsError.httpStatus(http.statusCode) }
        return try DrawThingsClient.firstImage(in: data)
    }

    /// Pulls `images[0]` out of an img2img answer (tolerates a `data:image/png;base64,` prefix).
    static func firstImage(in data: Data) throws -> Data {
        guard let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let images = object["images"] as? [String], var encoded = images.first else {
            throw DrawThingsError.badResponse
        }
        if encoded.hasPrefix("data:"), let comma = encoded.firstIndex(of: ",") {
            encoded = String(encoded[encoded.index(after: comma)...])
        }
        guard let image = Data(base64Encoded: encoded, options: .ignoreUnknownCharacters),
              ImageSize.format(image) != nil else {
            throw DrawThingsError.badResponse
        }
        return image
    }
}
