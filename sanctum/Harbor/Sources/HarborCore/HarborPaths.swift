import Foundation

/// Where Harbor keeps everything. Default `~/Library/Application Support/Harbor`; the environment
/// variable `HARBOR_HOME` moves it (handy for tests or a second instance).
///
/// ```
/// Harbor/
///   config.json                 token, port, Draw Things URL (mode 0600)
///   vaults/<vault>/…            the mirror: the phone's ciphertext, byte for byte
///   inbox/<vault>/<uuid>.snx    sealed night-shift results
///   state/<vault>/manifest.json SHA-256 cache, keyed on size + mtime
///   tmp/                        uploads in flight (same volume, so renames are atomic)
///   bin/harbor                  the copy `harbor install` runs from
/// ```
public struct HarborPaths: Sendable, Equatable {
    public let root: URL

    public init(root: URL) {
        self.root = root.standardizedFileURL
    }

    public static func standard() -> HarborPaths {
        if let custom = ProcessInfo.processInfo.environment["HARBOR_HOME"], !custom.isEmpty {
            return HarborPaths(root: URL(fileURLWithPath: (custom as NSString).expandingTildeInPath, isDirectory: true))
        }
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support", isDirectory: true)
        return HarborPaths(root: support.appendingPathComponent("Harbor", isDirectory: true))
    }

    public var configURL: URL { root.appendingPathComponent("config.json") }
    public var vaultsDirectory: URL { root.appendingPathComponent("vaults", isDirectory: true) }
    public var inboxRoot: URL { root.appendingPathComponent("inbox", isDirectory: true) }
    public var stateDirectory: URL { root.appendingPathComponent("state", isDirectory: true) }
    public var tmpDirectory: URL { root.appendingPathComponent("tmp", isDirectory: true) }
    public var binDirectory: URL { root.appendingPathComponent("bin", isDirectory: true) }

    public func vaultDirectory(_ vault: VaultID) -> URL {
        vaultsDirectory.appendingPathComponent(vault.rawValue, isDirectory: true)
    }

    public func fileURL(_ vault: VaultID, _ path: MirrorPath) -> URL {
        var url = vaultDirectory(vault)
        for segment in path.segments { url.appendPathComponent(segment) }
        return url
    }

    public func inboxDirectory(_ vault: VaultID) -> URL {
        inboxRoot.appendingPathComponent(vault.rawValue, isDirectory: true)
    }

    public func manifestCacheURL(_ vault: VaultID) -> URL {
        stateDirectory.appendingPathComponent(vault.rawValue, isDirectory: true).appendingPathComponent("manifest.json")
    }

    /// Creates the folder tree (mode 0700). Safe to call while the server runs.
    public func createDirectories() throws {
        for directory in [root, vaultsDirectory, inboxRoot, stateDirectory, tmpDirectory] {
            try FileOps.ensureDirectory(directory)
        }
        _ = chmod(root.path, 0o700)
    }

    /// For `harbor serve` at startup: creates the tree and clears uploads left over from a previous run.
    public func prepare() throws {
        try createDirectories()
        if let leftovers = try? FileManager.default.contentsOfDirectory(at: tmpDirectory, includingPropertiesForKeys: nil) {
            for file in leftovers { try? FileManager.default.removeItem(at: file) }
        }
    }
}
