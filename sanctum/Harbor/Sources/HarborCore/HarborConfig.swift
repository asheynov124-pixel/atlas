import Foundation

/// `config.json`. Missing keys fall back to their defaults so old files keep working.
public struct HarborConfig: Codable, Equatable, Sendable {
    public static let defaultPort = 7878
    public static let defaultDrawThingsURL = "http://127.0.0.1:7860"

    /// The pairing token (base64url of 32 random bytes). `nil` until `harbor pair`.
    public var token: String?
    public var port: Int
    public var drawThingsURL: String
    /// Overrides the Mac's name in `/v1/hello` and the pairing line.
    public var name: String?

    public init(token: String? = nil, port: Int = HarborConfig.defaultPort,
                drawThingsURL: String = HarborConfig.defaultDrawThingsURL, name: String? = nil) {
        self.token = token
        self.port = port
        self.drawThingsURL = drawThingsURL
        self.name = name
    }

    enum CodingKeys: String, CodingKey { case token, port, drawThingsURL, name }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        token = try c.decodeIfPresent(String.self, forKey: .token)
        port = try c.decodeIfPresent(Int.self, forKey: .port) ?? HarborConfig.defaultPort
        drawThingsURL = try c.decodeIfPresent(String.self, forKey: .drawThingsURL) ?? HarborConfig.defaultDrawThingsURL
        name = try c.decodeIfPresent(String.self, forKey: .name)
    }

    /// Accepts `http(s)://host[:port]` without a path, query or credentials.
    public static func validDrawThingsURL(_ string: String) -> URL? {
        guard let url = URL(string: string),
              let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
              let host = url.host, !host.isEmpty,
              url.user == nil, url.password == nil, url.query == nil,
              url.path.isEmpty || url.path == "/" else { return nil }
        return url
    }

    public static func validPort(_ port: Int) -> Bool { (1...65535).contains(port) }
}

/// Reads and writes `config.json`. `current()` re-reads the file whenever it changes on disk, so a
/// running `harbor serve` picks up a new token from `harbor pair` without a restart.
public final class ConfigStore: @unchecked Sendable {
    public let paths: HarborPaths
    private let lock = NSLock()
    private var cached: HarborConfig?
    private var cachedStamp: FileOps.FileStat?

    public init(paths: HarborPaths) {
        self.paths = paths
    }

    public enum ConfigError: Error, CustomStringConvertible {
        case unreadable(String)
        public var description: String {
            switch self {
            case .unreadable(let path): return "Harbor's config at \(path) isn't valid JSON. Fix or delete it, then run harbor pair."
            }
        }
    }

    /// Strict load for the CLI: a missing file is the default config, a corrupt one is an error.
    public func load() throws -> HarborConfig {
        guard let data = try? Data(contentsOf: paths.configURL) else { return HarborConfig() }
        do {
            return try HarborJSON.decoder().decode(HarborConfig.self, from: data)
        } catch {
            throw ConfigError.unreadable(paths.configURL.path)
        }
    }

    /// Lenient, cached load for the server. A corrupt file reads as "not paired".
    public func current() -> HarborConfig {
        lock.lock()
        defer { lock.unlock() }
        let stamp = FileOps.stat(paths.configURL)
        if let cached, stamp == cachedStamp { return cached }
        let config = (try? load()) ?? HarborConfig()
        cached = config
        cachedStamp = stamp
        return config
    }

    public func save(_ config: HarborConfig) throws {
        let data = try HarborJSON.encoder().encode(config)
        try FileOps.ensureDirectory(paths.root)
        try FileOps.writeAtomically(data, to: paths.configURL, tmpDirectory: paths.tmpDirectory, mode: 0o600)
        _ = chmod(paths.configURL.path, 0o600)
        lock.lock()
        cached = nil
        cachedStamp = nil
        lock.unlock()
    }
}
