import Foundation

public struct InboxItemInfo: Codable, Equatable, Sendable {
    public var name: String
    public var size: Int64
    public var createdAt: Date
}

public struct InboxListResponse: Codable, Equatable, Sendable {
    public var items: [InboxItemInfo]
}

/// Sealed results waiting for the phone: `inbox/<vault>/<uuid>.snx`. Harbor can't read them.
public struct InboxStore: Sendable {
    public let paths: HarborPaths

    public init(paths: HarborPaths) {
        self.paths = paths
    }

    /// Oldest first.
    public func list(_ vault: VaultID) throws -> [InboxItemInfo] {
        let directory = paths.inboxDirectory(vault)
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: directory.path) else { return [] }
        var items: [InboxItemInfo] = []
        for raw in names {
            guard let name = InboxName(raw), name.rawValue == raw else { continue }
            let url = directory.appendingPathComponent(raw)
            guard let stat = FileOps.stat(url), stat.isRegularFile else { continue }
            items.append(InboxItemInfo(name: raw, size: stat.size, createdAt: stat.created))
        }
        return items.sorted { ($0.createdAt, $0.name) < ($1.createdAt, $1.name) }
    }

    /// Location and size of one sealed item, or nil if it isn't there.
    public func item(_ vault: VaultID, _ name: InboxName) -> (url: URL, size: Int64)? {
        let url = paths.inboxDirectory(vault).appendingPathComponent(name.rawValue)
        guard let stat = FileOps.stat(url), stat.isRegularFile else { return nil }
        return (url, stat.size)
    }

    public func delete(_ vault: VaultID, _ name: InboxName) throws {
        let url = paths.inboxDirectory(vault).appendingPathComponent(name.rawValue)
        if FileOps.stat(url) != nil {
            try FileManager.default.removeItem(at: url)
        }
    }

    /// Writes one sealed item atomically and returns its name.
    @discardableResult
    public func write(_ sealed: Data, vault: VaultID) throws -> InboxName {
        let name = InboxName(id: UUID())
        let destination = paths.inboxDirectory(vault).appendingPathComponent(name.rawValue)
        try FileOps.writeAtomically(sealed, to: destination, tmpDirectory: paths.tmpDirectory, mode: 0o600)
        return name
    }

    public func count(_ vault: VaultID) -> Int {
        (try? list(vault).count) ?? 0
    }
}
