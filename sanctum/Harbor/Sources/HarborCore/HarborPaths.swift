import Foundation

/// Where Harbor keeps everything. Default `~/Library/Application Support/Harbor`; the environment
/// variable `HARBOR_HOME` moves it (handy for tests or a second instance).
///
/// ```
/// Harbor/
///   config.json                 token, port, Draw Things URL (mode 0600)
///   harbor.lock                 held by the running `harbor serve`
///   vaults/<vault>/…            the mirror: the phone's ciphertext, byte for byte, plus two folders
///                               of what it replaced or deleted (see `MirrorHistory`)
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
    public var lockURL: URL { root.appendingPathComponent("harbor.lock") }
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

    /// Blobs the phone deleted or replaced, by day. The space keeps it out of reach of every `MirrorPath`.
    public func trashDirectory(_ vault: VaultID) -> URL {
        vaultDirectory(vault).appendingPathComponent(MirrorHistory.trashFolder, isDirectory: true)
    }

    /// Earlier `keys.json` and `index.snc`. Out of reach of every `MirrorPath` too.
    public func versionsDirectory(_ vault: VaultID) -> URL {
        vaultDirectory(vault).appendingPathComponent(MirrorHistory.versionsFolder, isDirectory: true)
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

    /// Creates the tree and clears uploads left over from a previous run. Only for the copy of Harbor that
    /// holds the folder's `InstanceLock` (see `prepareForServing`): it empties `tmp/`.
    public func prepare() throws {
        try createDirectories()
        if let leftovers = try? FileManager.default.contentsOfDirectory(at: tmpDirectory, includingPropertiesForKeys: nil) {
            for file in leftovers { try? FileManager.default.removeItem(at: file) }
        }
    }

    /// For `harbor serve` at startup: takes the data folder for this process, then prepares it. Returns nil,
    /// with nothing in `tmp/` touched, when another copy of Harbor is using the folder.
    public func prepareForServing() throws -> InstanceLock? {
        try createDirectories()
        guard let lock = try InstanceLock.acquire(at: lockURL) else { return nil }
        try prepare()
        return lock
    }
}
