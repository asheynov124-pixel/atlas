import Foundation

/// Where an exported package waits until the owner has saved or shared it: `Documents/Backups`, one folder per vault.
/// It is a stopover, not a store: nothing in the app opens a package from here again. So the folder never goes into an
/// iCloud or Finder backup of the iPhone, a new export replaces the earlier one, forgotten packages go at a later
/// launch, and Erase Everything empties it. A lock changes nothing here, because a share may still be reading.
struct BackupFolder: Sendable, Equatable {
    let root: URL

    /// The app's own folder. Tests and demo mode use a temporary one.
    static let documents = BackupFolder(
        root: (FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
               ?? FileManager.default.temporaryDirectory)
            .appendingPathComponent("Backups", isDirectory: true)
    )

    static func temporary(_ name: String) -> BackupFolder {
        BackupFolder(root: FileManager.default.temporaryDirectory.appendingPathComponent(name, isDirectory: true))
    }

    /// Packages this recent are left alone after a new export: a share of the previous one may still be running.
    static let shareGrace: TimeInterval = 10 * 60
    /// At launch, packages older than this go.
    static let keepAtLaunch: TimeInterval = 24 * 60 * 60

    func directory(for slot: VaultSlot) -> URL {
        root.appendingPathComponent(slot == .primary ? "1" : "2", isDirectory: true)
    }

    /// Creates the vault's folder. The whole tree is kept out of device backups before anything is written into it.
    func prepare(for slot: VaultSlot) throws -> URL {
        let folder = self.directory(for: slot)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        VaultFiles.excludeFromBackup(root)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        VaultFiles.excludeFromBackup(folder)
        return folder
    }

    /// After `package` was made: keeps it out of device backups and deletes this vault's earlier packages.
    func finishExport(of package: URL, for slot: VaultSlot, now: Date = Date()) {
        VaultFiles.excludeFromBackup(package)
        let kept = package.lastPathComponent
        for url in Self.packages(in: directory(for: slot))
        where url.lastPathComponent != kept && Self.age(of: url, now: now) > Self.shareGrace {
            try? FileManager.default.removeItem(at: url)
        }
    }

    /// At launch, when no export or share can be running: half-written packages and forgotten ones go, including
    /// those earlier versions left directly in the folder. What stays is kept out of device backups.
    func cleanUpAtLaunch(now: Date = Date()) {
        guard FileManager.default.fileExists(atPath: root.path) else { return }
        VaultFiles.excludeFromBackup(root)
        let folders = [root] + VaultSlot.allCases.map { self.directory(for: $0) }
        for folder in folders {
            for url in Self.contents(of: folder) where url.pathExtension == "partial" {
                try? FileManager.default.removeItem(at: url)
            }
            for url in Self.packages(in: folder) where Self.age(of: url, now: now) > Self.keepAtLaunch {
                try? FileManager.default.removeItem(at: url)
            }
        }
    }

    /// Removing one vault: its packages only.
    func removeAll(for slot: VaultSlot) throws {
        try Self.remove(directory(for: slot))
    }

    /// Erase Everything: every package and every half-written one.
    func removeAll() throws {
        try Self.remove(root)
    }

    private static func remove(_ url: URL) throws {
        guard FileManager.default.fileExists(atPath: url.path) else { return }
        try FileManager.default.removeItem(at: url)
    }

    private static func contents(of directory: URL) -> [URL] {
        // No options: half-written packages have hidden names.
        (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
    }

    private static func packages(in directory: URL) -> [URL] {
        contents(of: directory).filter { $0.pathExtension == BackupService.packageExtension }
    }

    /// Seconds since the package was written. One without a date counts as new.
    private static func age(of url: URL, now: Date) -> TimeInterval {
        let attributes = try? FileManager.default.attributesOfItem(atPath: url.path)
        guard let written = attributes?[.modificationDate] as? Date else { return 0 }
        return now.timeIntervalSince(written)
    }
}

/// Exports that are running, so erasing a vault can stop them first: a package finished afterwards would outlive it.
@MainActor
enum BackupExports {
    private static var running: [UUID: (slot: VaultSlot, task: Task<URL, Error>)] = [:]

    static func run(of store: VaultStore, to folder: BackupFolder,
                    progress: @escaping @Sendable (Double) -> Void) async throws -> URL {
        let slot = store.session.slot
        let id = UUID()
        let task = Task { () throws -> URL in
            let directory = try folder.prepare(for: slot)
            let package = try await BackupService.exportBackup(of: store, to: directory, progress: progress)
            await Task.detached(priority: .utility) { folder.finishExport(of: package, for: slot) }.value
            return package
        }
        running[id] = (slot: slot, task: task)
        defer { running[id] = nil }
        return try await task.value
    }

    /// Cancels the exports of one vault (or of every vault) and waits until they have stopped.
    static func stop(for slot: VaultSlot? = nil) async {
        for entry in Array(running.values) where slot == nil || entry.slot == slot {
            entry.task.cancel()
            _ = await entry.task.result
        }
    }
}
