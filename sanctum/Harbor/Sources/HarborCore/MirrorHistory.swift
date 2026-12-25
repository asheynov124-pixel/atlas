import Foundation

/// What the mirror keeps when a file is replaced or deleted, inside that vault's own folder:
///
/// ```
/// vaults/<vault>/Recently Deleted/2026-12-25/blobs/ab/<uuid>.original.snc
/// vaults/<vault>/Earlier Versions/2026-12-25 04-38-01.250 UTC keys.json
/// ```
///
/// Both folder names contain a space, which no `MirrorPath` may, so the phone can't list, read, replace
/// or delete anything in them. Everything here is ciphertext, like the mirror itself. Dates are UTC.
public struct MirrorHistory: Sendable {
    static let trashFolder = "Recently Deleted"
    static let versionsFolder = "Earlier Versions"
    /// Deleted and replaced blobs stay at least this many days.
    public static let trashDays = 30
    /// Earlier `keys.json` and `index.snc`: the newest few, plus the first one replaced on each of the last
    /// days that had any. The first of a day is what the mirror held when that day began, so a burst of
    /// uploads can't push it out. The count is fixed; age alone never removes a version.
    static let newestVersionsKept = 5
    static let dailyVersionsKept = 30
    static let versionedPaths: Set<String> = ["keys.json", "index.snc"]

    public let paths: HarborPaths
    private let now: @Sendable () -> Date

    public init(paths: HarborPaths, now: @escaping @Sendable () -> Date = { Date() }) {
        self.paths = paths
        self.now = now
    }

    /// Keeps the file at `path`, which is about to be replaced. It stays in place until the new one is renamed over it.
    func keepBeforeReplacing(_ vault: VaultID, _ path: MirrorPath) throws {
        try store(vault, path) { source, destination in
            try FileOps.linkOrCopy(source, to: destination, tmpDirectory: paths.tmpDirectory)
        }
    }

    /// Moves the file (or folder) at `path` out of the mirror.
    func moveAway(_ vault: VaultID, _ path: MirrorPath) throws {
        try store(vault, path) { source, destination in
            try FileOps.atomicRename(source, to: destination)
        }
    }

    private func store(_ vault: VaultID, _ path: MirrorPath, using place: (URL, URL) throws -> Void) throws {
        if MirrorHistory.versionedPaths.contains(path.rawValue) {
            try storeVersion(vault, path, using: place)
        } else {
            try storeInTrash(vault, path, using: place)
        }
    }

    // MARK: Earlier versions

    private func storeVersion(_ vault: VaultID, _ path: MirrorPath, using place: (URL, URL) throws -> Void) throws {
        let directory = paths.versionsDirectory(vault)
        try FileOps.ensureDirectory(directory)
        var milliseconds = Int64((now().timeIntervalSince1970 * 1000).rounded(.down))
        var destination = directory.appendingPathComponent(MirrorHistory.versionName(path.rawValue, milliseconds))
        while FileOps.stat(destination) != nil {
            milliseconds += 1
            destination = directory.appendingPathComponent(MirrorHistory.versionName(path.rawValue, milliseconds))
        }
        try place(paths.fileURL(vault, path), destination)
        FileOps.syncDirectory(directory)

        let names = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
        for name in MirrorHistory.versionsToRemove(names, of: path.rawValue) {
            // The newest one always stays, even if the Mac's clock was set back and it sorts first.
            if name == destination.lastPathComponent { continue }
            try? FileManager.default.removeItem(at: directory.appendingPathComponent(name))
        }
    }

    /// "2026-12-25 04-38-01.250 UTC keys.json", from milliseconds since 1970.
    static func versionName(_ file: String, _ milliseconds: Int64) -> String {
        let second = Date(timeIntervalSince1970: Double(milliseconds / 1000))
        let fraction = String(format: "%03d", Int(milliseconds % 1000))
        return formatter("yyyy-MM-dd HH-mm-ss").string(from: second) + "." + fraction + " UTC " + file
    }

    /// The versions of `file` that are over the limit. Names Harbor didn't write are left alone.
    static func versionsToRemove(_ names: [String], of file: String) -> [String] {
        let suffix = " UTC " + file
        let parser = formatter("yyyy-MM-dd HH-mm-ss.SSS")
        // The date comes first in the name, so sorting by name sorts by time.
        let versions = names.filter { name in
            name.hasSuffix(suffix) && parser.date(from: String(name.dropLast(suffix.count))) != nil
        }.sorted()
        var firstOfDay: [String] = []
        var lastDay = ""
        for name in versions {
            let day = String(name.prefix(10))
            if day != lastDay { firstOfDay.append(name) }
            lastDay = day
        }
        let kept = Set(versions.suffix(newestVersionsKept)).union(firstOfDay.suffix(dailyVersionsKept))
        return versions.filter { !kept.contains($0) }
    }

    // MARK: Recently deleted

    /// Puts the file under today's folder at its own relative path. If today's folder already has that path,
    /// "<day> 2", "<day> 3" and so on are used, so nothing in the trash is ever overwritten.
    private func storeInTrash(_ vault: VaultID, _ path: MirrorPath, using place: (URL, URL) throws -> Void) throws {
        let trash = paths.trashDirectory(vault)
        let day = MirrorHistory.formatter("yyyy-MM-dd").string(from: now())
        var number = 1
        while true {
            let folder = trash.appendingPathComponent(number == 1 ? day : "\(day) \(number)", isDirectory: true)
            number += 1
            let folderIsNew = FileOps.stat(folder) == nil
            var destination = folder
            for segment in path.segments { destination.appendPathComponent(segment) }
            if FileOps.stat(destination) != nil { continue }
            do {
                try FileOps.ensureDirectory(destination.deletingLastPathComponent())
                try place(paths.fileURL(vault, path), destination)
                FileOps.syncDirectory(destination.deletingLastPathComponent())
                return
            } catch {
                // In a folder already in use, a file may sit where this path needs a folder: try the next one.
                if folderIsNew { throw error }
            }
        }
    }

    /// The UTC day a trash folder is for, or nil if Harbor didn't name it.
    static func trashDay(_ name: String) -> Date? {
        let parts = name.split(separator: " ", omittingEmptySubsequences: false).map(String.init)
        guard parts.count == 1 || (parts.count == 2 && Int(parts[1]) != nil) else { return nil }
        let parser = formatter("yyyy-MM-dd")
        guard let day = parser.date(from: parts[0]), parser.string(from: day) == parts[0] else { return nil }
        return day
    }

    /// Deletes trash folders for good once everything in them is more than `trashDays` old.
    func removeExpiredTrash() {
        let fm = FileManager.default
        // A folder's date is the start of its day; its last file may have arrived a day later.
        let limit = now().addingTimeInterval(-Double(MirrorHistory.trashDays + 1) * 86_400)
        for name in (try? fm.contentsOfDirectory(atPath: paths.vaultsDirectory.path)) ?? [] {
            guard let vault = VaultID(name), vault.rawValue == name else { continue }
            let trash = paths.trashDirectory(vault)
            guard let folders = try? fm.contentsOfDirectory(atPath: trash.path) else { continue }
            for folder in folders {
                guard let day = MirrorHistory.trashDay(folder), day < limit else { continue }
                try? fm.removeItem(at: trash.appendingPathComponent(folder, isDirectory: true))
            }
            FileOps.pruneEmptyDirectories(from: trash, stopAt: paths.vaultDirectory(vault))
        }
    }

    /// Files and bytes in one vault's trash (for `harbor status`).
    public func trashUsage(_ vault: VaultID) -> (files: Int, bytes: Int64) {
        let trash = paths.trashDirectory(vault)
        guard let enumerator = FileManager.default.enumerator(atPath: trash.path) else { return (0, 0) }
        var files = 0
        var bytes: Int64 = 0
        while let relative = enumerator.nextObject() as? String {
            guard let stat = FileOps.stat(trash.appendingPathComponent(relative)), stat.isRegularFile else { continue }
            files += 1
            bytes += stat.size
        }
        return (files, bytes)
    }

    private static func formatter(_ format: String) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: "GMT")
        formatter.dateFormat = format
        return formatter
    }
}
