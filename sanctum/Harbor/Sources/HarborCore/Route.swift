import Foundation

/// The endpoints of docs/HARBOR_PROTOCOL.md.
public enum Route: Equatable, Sendable {
    case hello
    case vaults
    case manifest(VaultID)
    case file(VaultID, MirrorPath)
    case jobs
    case job(UUID)
    case inbox(VaultID)
    case inboxItem(VaultID, InboxName)

    /// Logged instead of the real path, so ids and file names never reach the log.
    public var template: String {
        switch self {
        case .hello: return "/v1/hello"
        case .vaults: return "/v1/vaults"
        case .manifest: return "/v1/vaults/{vault}/manifest"
        case .file: return "/v1/vaults/{vault}/files/{path}"
        case .jobs: return "/v1/jobs"
        case .job: return "/v1/jobs/{id}"
        case .inbox: return "/v1/inbox/{vault}"
        case .inboxItem: return "/v1/inbox/{vault}/{name}"
        }
    }

    public var allowedMethods: [String] {
        switch self {
        case .hello, .vaults, .manifest, .inbox: return ["GET"]
        case .file: return ["GET", "PUT", "DELETE"]
        case .jobs: return ["POST"]
        case .job, .inboxItem: return ["GET", "DELETE"]
        }
    }

    public enum Match: Equatable, Sendable {
        case route(Route)
        case notFound
        case badRequest(String)
    }

    /// Matches a raw (percent-encoded) request path. `{path}` may arrive with literal slashes or as
    /// `%2F`; either way it is decoded first and then validated.
    public static func match(path rawPath: String) -> Match {
        let prefix = "/v1/"
        guard rawPath.hasPrefix(prefix) else { return .notFound }
        let parts = rawPath.dropFirst(prefix.count).split(separator: "/", omittingEmptySubsequences: false).map(String.init)
        guard let first = parts.first else { return .notFound }

        switch first {
        case "hello":
            return parts.count == 1 ? .route(.hello) : .notFound

        case "vaults":
            if parts.count == 1 { return .route(.vaults) }
            guard parts.count >= 3 else { return .notFound }
            guard let vault = decodeVault(parts[1]) else { return .badRequest("Invalid vault id") }
            if parts[2] == "manifest" {
                return parts.count == 3 ? .route(.manifest(vault)) : .notFound
            }
            guard parts[2] == "files", parts.count >= 4 else { return .notFound }
            let rawFile = parts[3...].joined(separator: "/")
            guard let decoded = rawFile.removingPercentEncoding, let path = MirrorPath(decoded) else {
                return .badRequest("Invalid file path")
            }
            return .route(.file(vault, path))

        case "jobs":
            if parts.count == 1 { return .route(.jobs) }
            guard parts.count == 2 else { return .notFound }
            guard let decoded = parts[1].removingPercentEncoding, decoded.utf8.count == 36,
                  let id = UUID(uuidString: decoded) else { return .badRequest("Invalid job id") }
            return .route(.job(id))

        case "inbox":
            guard parts.count == 2 || parts.count == 3 else { return .notFound }
            guard let vault = decodeVault(parts[1]) else { return .badRequest("Invalid vault id") }
            if parts.count == 2 { return .route(.inbox(vault)) }
            guard let decoded = parts[2].removingPercentEncoding, let name = InboxName(decoded) else {
                return .badRequest("Invalid inbox item name")
            }
            return .route(.inboxItem(vault, name))

        default:
            return .notFound
        }
    }

    private static func decodeVault(_ raw: String) -> VaultID? {
        guard let decoded = raw.removingPercentEncoding else { return nil }
        return VaultID(decoded)
    }
}
