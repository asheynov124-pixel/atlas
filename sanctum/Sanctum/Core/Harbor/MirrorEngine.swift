// Mac Mirror: keeps an exact copy of one slot's *ciphertext* (keys.json, index.snc, blobs/**) on Harbor.
// Harbor never holds a key. Restoring needs the Recovery Key, exactly like a .sanctumbackup.

import Foundation
import Observation
import BackgroundTasks
import os

private let mirrorLogger = Logger(subsystem: "app.sanctum", category: "mirror")

enum MirrorError: Error, LocalizedError, Equatable {
    case alreadyRunning
    case noMirror
    case vaultExists
    case incomplete

    var errorDescription: String? {
        switch self {
        case .alreadyRunning: return "A mirror is already running."
        case .noMirror: return "Your Mac doesn't hold a mirror with that ID."
        case .vaultExists: return "This iPhone already has a vault. Erase it in Settings before restoring."
        case .incomplete: return "The restore didn't finish. Nothing was installed; try again."
        }
    }
}

/// One local vault file as seen by the mirror.
struct MirrorLocalFile: Sendable, Equatable {
    var path: String
    var url: URL
    var size: Int64
    var modified: Date
    /// nil when the file can't be read right now (file protection while the iPhone is locked).
    var sha256: String?
}

/// What a mirror run has to do. Pure, so it is unit-testable.
struct MirrorPlan: Sendable, Equatable {
    var uploads: [MirrorLocalFile]
    var deletions: [String]
    var unreadable: Int

    /// Blobs first, then the index, then keys.json, so the Mac never holds an index that points at missing blobs.
    static func make(local: [MirrorLocalFile], remote: [HarborFileEntry]) -> MirrorPlan {
        let remoteByPath = Dictionary(remote.map { ($0.path, $0) }, uniquingKeysWith: { first, _ in first })
        var unreadable = 0
        var uploads: [MirrorLocalFile] = []
        for file in local {
            guard let sha = file.sha256 else { unreadable += 1; continue }
            if let existing = remoteByPath[file.path], existing.sha256.lowercased() == sha, existing.size == file.size {
                continue
            }
            uploads.append(file)
        }
        uploads.sort { rank($0.path) == rank($1.path) ? $0.path < $1.path : rank($0.path) < rank($1.path) }

        let localPaths = Set(local.map(\.path))
        let localBlobCount = local.filter { $0.path.hasPrefix("blobs/") }.count
        var deletions = remote.map(\.path).filter { $0.hasPrefix("blobs/") && !localPaths.contains($0) }
        // An empty local listing next to a full remote one smells like a read failure, not a wish to wipe the Mac.
        if localBlobCount == 0, !deletions.isEmpty { deletions = [] }
        return MirrorPlan(uploads: uploads, deletions: deletions.sorted(), unreadable: unreadable)
    }

    private static func rank(_ path: String) -> Int {
        if path.hasPrefix("blobs/") { return 0 }
        if path == "index.snc" { return 1 }
        return 2
    }
}

@MainActor
@Observable
final class MirrorEngine {
    enum State: Equatable {
        case idle
        case checking
        case uploading(done: Int, total: Int, bytes: Int64)
        case upToDate(Date)
        case failed(String)
        case notPaired
    }

    static let shared = MirrorEngine()

    private(set) var state: State = .idle
    /// The slot `state` and `mirroredBytes` describe (nil before the first refresh or run).
    /// Screens read them through `state(for:)` and friends, so the decoy never sees the primary vault's run.
    private(set) var stateSlot: VaultSlot? = nil
    /// The slot being mirrored while `isRunning`.
    private(set) var runningSlot: VaultSlot? = nil
    /// Ciphertext bytes the Mac holds for the current slot after the last successful run.
    private(set) var mirroredBytes: Int64 = 0
    /// Files that couldn't be read during each slot's last run (file protection while locked).
    private var skippedBySlot: [VaultSlot: Int] = [:]
    /// 0…1 while `restore` runs.
    private(set) var restoreProgress: Double? = nil

    /// "Mirror automatically at night". Scheduling follows the toggle.
    var isAutomatic: Bool {
        didSet {
            UserDefaults.standard.set(isAutomatic, forKey: Self.automaticKey)
            if isAutomatic { MirrorBackground.schedule() } else { MirrorBackground.cancel() }
        }
    }

    var isRunning: Bool { runTask != nil }

    @ObservationIgnored private var runTask: Task<Bool, Never>? = nil
    /// The running mirror was started in the foreground (Mirror now, the post-unlock catch-up), not by the
    /// background task. A lock stops those (`cancelForegroundRun`); the background run, which only reads the
    /// ciphertext folder, carries on.
    @ObservationIgnored private var runIsForeground = false

    private static let automaticKey = "mirror.automatic"
    private static let concurrentUploads = 2

    init() {
        isAutomatic = UserDefaults.standard.bool(forKey: Self.automaticKey)
    }

    static func lastSuccessKey(_ slot: VaultSlot) -> String { "mirror.lastSuccess.\(slot.rawValue)" }
    static func bytesKey(_ slot: VaultSlot) -> String { "mirror.bytes.\(slot.rawValue)" }

    func lastSuccess(for slot: VaultSlot) -> Date? {
        UserDefaults.standard.object(forKey: Self.lastSuccessKey(slot)) as? Date
    }

    /// Restores the idle/up-to-date/not-paired state for a slot when a screen appears.
    func refreshState(for slot: VaultSlot) {
        guard !isRunning else { return }
        stateSlot = slot
        mirroredBytes = Int64(UserDefaults.standard.integer(forKey: Self.bytesKey(slot)))
        state = Self.restingState(for: slot, lastSuccess: lastSuccess(for: slot))
    }

    private static func restingState(for slot: VaultSlot, lastSuccess: Date?) -> State {
        if !HarborSettings.isPaired(slot: slot) { return .notPaired }
        if let lastSuccess { return .upToDate(lastSuccess) }
        return .idle
    }

    // MARK: Per-slot reads (what a screen in `slot` may show)

    /// A run is going for this slot.
    func isRunning(for slot: VaultSlot) -> Bool { isRunning && runningSlot == slot }

    /// `state` when it describes this slot; otherwise this slot's resting state from its own saved values.
    func state(for slot: VaultSlot) -> State {
        if stateSlot == slot, !isRunning || runningSlot == slot { return state }
        return Self.restingState(for: slot, lastSuccess: lastSuccess(for: slot))
    }

    func mirroredBytes(for slot: VaultSlot) -> Int64 {
        if stateSlot == slot, !isRunning || runningSlot == slot { return mirroredBytes }
        return Int64(UserDefaults.standard.integer(forKey: Self.bytesKey(slot)))
    }

    func skippedLockedFiles(for slot: VaultSlot) -> Int {
        skippedBySlot[slot] ?? 0
    }

    // MARK: Mirror

    func mirrorNow(store: VaultStore) async {
        await mirror(slotDirectory: store.session.directory, slot: store.session.slot, startedInForeground: true)
    }

    /// Foreground catch-up after unlock (AppModel hook): with automatic mirroring on, mirrors the primary vault
    /// when the last success is older than 20 hours or the last run skipped files iOS kept locked.
    func mirrorIfDue(store: VaultStore) async {
        guard isAutomatic, HarborSettings.isPaired(slot: .primary), !isRunning,
              store.session.slot == .primary else { return }
        let stale = lastSuccess(for: .primary).map { Date().timeIntervalSince($0) > 20 * 3600 } ?? true
        guard stale || skippedLockedFiles(for: .primary) > 0 else { return }
        await mirrorNow(store: store)
    }

    /// Stops a running mirror. Files already on the Mac stay; the next run carries on.
    func cancel() {
        runTask?.cancel()
    }

    /// Called when the vault locks: stops a run the user or the unlock started, so nothing finishes (or reports)
    /// after the vault is closed. A background-task run is left alone.
    func cancelForegroundRun() {
        guard runIsForeground else { return }
        runTask?.cancel()
    }

    /// Erase everything: stops any run (waiting for it to wind down so it can't write after the cleanup), turns
    /// automatic mirroring off (which cancels the background request), and forgets every per-slot value and the
    /// path→hash caches of the old vault. The copy on the Mac is the owner's to delete there.
    func eraseLocalState() async {
        if let runTask {
            runTask.cancel()
            _ = await runTask.value
        }
        isAutomatic = false
        MirrorBackground.cancel()
        let defaults = UserDefaults.standard
        defaults.removeObject(forKey: Self.automaticKey)
        for slot in VaultSlot.allCases {
            defaults.removeObject(forKey: Self.lastSuccessKey(slot))
            defaults.removeObject(forKey: Self.bytesKey(slot))
        }
        MirrorHashCache.removeAll()
        mirroredBytes = 0
        skippedBySlot = [:]
        stateSlot = nil
        state = .idle
    }

    /// Removing the decoy: stops a run for `slot` (waiting for it to wind down so it can't write after the
    /// cleanup) and forgets that slot's run record, mirrored size, skipped-file count and hash cache, so a vault
    /// created in that slot later starts as never mirrored. Other slots, and automatic mirroring (primary only),
    /// are untouched.
    func eraseLocalState(for slot: VaultSlot) async {
        if let runTask, runningSlot == slot {
            runTask.cancel()
            _ = await runTask.value
        }
        let defaults = UserDefaults.standard
        defaults.removeObject(forKey: Self.lastSuccessKey(slot))
        defaults.removeObject(forKey: Self.bytesKey(slot))
        MirrorHashCache.remove(slot: slot)
        skippedBySlot[slot] = nil
        if stateSlot == slot, !isRunning {
            mirroredBytes = 0
            stateSlot = nil
            state = .idle
        }
    }

    /// Core run, also used by the background task (which has no VaultStore, only the ciphertext folder).
    /// Returns true when the Mac is fully up to date.
    @discardableResult
    func mirror(slotDirectory: URL, slot: VaultSlot, startedInForeground: Bool = false) async -> Bool {
        guard runTask == nil else { return false }
        // The slot's own pairing. The run holds this client to the end, so it stays with the Mac it started on
        // even if the pairing changes meanwhile.
        guard let client = HarborClient.paired(slot: slot, bulk: true) else {
            stateSlot = slot
            state = .notPaired
            return false
        }
        let task = Task { [weak self] () -> Bool in
            guard let self else { return false }
            return await self.run(client: client, slotDirectory: slotDirectory, slot: slot)
        }
        runTask = task
        runningSlot = slot
        runIsForeground = startedInForeground
        // Forward cancellation of the caller (e.g. the background task's expiration) to the run.
        let succeeded = await withTaskCancellationHandler {
            await task.value
        } onCancel: {
            task.cancel()
        }
        runTask = nil
        runningSlot = nil
        runIsForeground = false
        // A cancelled run's own refresh ran while it still counted as running; settle the state now.
        if task.isCancelled { refreshState(for: slot) }
        return succeeded
    }

    private func run(client: HarborClient, slotDirectory: URL, slot: VaultSlot) async -> Bool {
        if stateSlot != slot { mirroredBytes = Int64(UserDefaults.standard.integer(forKey: Self.bytesKey(slot))) }
        stateSlot = slot
        state = .checking
        let vaultID = HarborVaultID.ensure(for: slot)
        do {
            let cache = MirrorHashCache(slot: slot)
            let local = try await Task.detached(priority: .utility) {
                try MirrorScanner.scan(slotDirectory: slotDirectory, cache: cache, slot: slot)
            }.value
            try Task.checkCancellation()
            let remote = try await client.manifest(vault: vaultID)
            let plan = MirrorPlan.make(local: local, remote: remote)
            skippedBySlot[slot] = plan.unreadable

            let totalBytes = plan.uploads.reduce(Int64(0)) { $0 + $1.size }
            state = .uploading(done: 0, total: plan.uploads.count, bytes: 0)
            try await upload(plan.uploads, client: client, vaultID: vaultID, slot: slot, totalBytes: totalBytes)

            for path in plan.deletions {
                try Task.checkCancellation()
                try await client.delete(path: path, vault: vaultID)
            }

            let localBytes = local.reduce(Int64(0)) { $0 + $1.size }
            let now = Date()
            mirroredBytes = localBytes
            UserDefaults.standard.set(now, forKey: Self.lastSuccessKey(slot))
            UserDefaults.standard.set(Int(clamping: localBytes), forKey: Self.bytesKey(slot))
            state = .upToDate(now)
            mirrorLogger.info("Mirror run finished: \(plan.uploads.count, privacy: .public) up, \(plan.deletions.count, privacy: .public) removed, \(plan.unreadable, privacy: .public) locked")
            return plan.unreadable == 0
        } catch is CancellationError {
            refreshState(for: slot)
            return false
        } catch {
            mirrorLogger.error("Mirror run failed: \(String(describing: error), privacy: .private)")
            state = .failed(Self.message(for: error))
            return false
        }
    }

    /// Two uploads at a time. Small mutable files (index, keys) are snapshotted first so the hash always
    /// matches the bytes sent, even if the store rewrites them mid-run.
    private func upload(_ files: [MirrorLocalFile], client: HarborClient, vaultID: String, slot: VaultSlot,
                        totalBytes: Int64) async throws {
        guard !files.isEmpty else { return }
        let blobs = files.filter { $0.path.hasPrefix("blobs/") }
        let metadataFiles = files.filter { !$0.path.hasPrefix("blobs/") }
        var done = 0
        var bytes: Int64 = 0

        try await withThrowingTaskGroup(of: Int64.self) { group in
            var iterator = blobs.makeIterator()
            for _ in 0 ..< Self.concurrentUploads {
                if let file = iterator.next() {
                    group.addTask(operation: Self.blobUpload(file, client: client, vaultID: vaultID))
                }
            }
            while let sent = try await group.next() {
                done += 1
                bytes += sent
                state = .uploading(done: done, total: files.count, bytes: bytes)
                if let file = iterator.next() {
                    group.addTask(operation: Self.blobUpload(file, client: client, vaultID: vaultID))
                }
            }
        }

        for file in metadataFiles {
            try Task.checkCancellation()
            try await uploadSnapshot(of: file, client: client, vaultID: vaultID, slot: slot)
            done += 1
            bytes += file.size
            state = .uploading(done: done, total: files.count, bytes: bytes)
        }
    }

    private nonisolated static func blobUpload(_ file: MirrorLocalFile, client: HarborClient,
                                               vaultID: String) -> @Sendable () async throws -> Int64 {
        return {
            do {
                try await client.upload(fileAt: file.url, path: file.path, vault: vaultID, sha256: file.sha256)
            } catch HarborError.io {
                // Purged since the scan; the next run reconciles it.
                return 0
            } catch HarborError.hashMismatch {
                return 0
            }
            return file.size
        }
    }

    private nonisolated static func fileDownload(_ entry: HarborFileEntry, client: HarborClient, vault: String,
                                                 staging: URL) -> @Sendable () async throws -> Int64 {
        let destination = staging.appendingPathComponent(entry.path, isDirectory: false)
        return {
            try await client.download(path: entry.path, vault: vault, to: destination, expectedSHA256: entry.sha256)
            return entry.size
        }
    }

    private func uploadSnapshot(of file: MirrorLocalFile, client: HarborClient, vaultID: String,
                                slot: VaultSlot) async throws {
        let snapshot = try await Task.detached(priority: .utility) { () throws -> (url: URL, sha: String) in
            let folder = FileManager.default.temporaryDirectory
                .appendingPathComponent("sanctum-mirror", isDirectory: true)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let copy = folder.appendingPathComponent(UUID().uuidString, isDirectory: false)
            do {
                if file.path == VaultKeyFile.fileName {
                    try VaultKeyFile.bytesForExport(at: file.url, slot: slot)
                        .write(to: copy, options: [.atomic, .completeFileProtection])
                } else {
                    try FileManager.default.copyItem(at: file.url, to: copy)
                }
            } catch {
                throw HarborError.io("Sanctum couldn't read a vault file. Unlock your iPhone and try again.")
            }
            return (url: copy, sha: try HarborHash.sha256Hex(ofFileAt: copy))
        }.value
        defer { try? FileManager.default.removeItem(at: snapshot.url) }
        try await client.upload(fileAt: snapshot.url, path: file.path, vault: vaultID, sha256: snapshot.sha)
    }

    // MARK: Restore

    /// Downloads a mirror into `<root>/primary/` for "Restore from Mac". Afterwards the Recovery Key unlocks it
    /// (`app.lock.reloadState()` then `app.lock.unlock(recoveryKey:)`). Installs nothing unless every file arrived.
    func restore(into rootDirectory: URL, vaultID: String) async throws {
        guard restoreProgress == nil, !isRunning else { throw MirrorError.alreadyRunning }
        // Restore runs from onboarding, before any vault exists, and installs into the primary slot: it uses the
        // primary slot's pairing.
        guard let client = HarborClient.paired(slot: .primary, bulk: true) else { throw HarborError.notPaired }
        guard let vault = HarborVaultID.normalized(vaultID) else { throw MirrorError.noMirror }

        let primary = rootDirectory.appendingPathComponent(VaultSlot.primary.rawValue, isDirectory: true)
        let fileManager = FileManager.default
        guard !fileManager.fileExists(atPath: primary.appendingPathComponent("keys.json").path) else {
            throw MirrorError.vaultExists
        }

        restoreProgress = 0
        defer { restoreProgress = nil }

        let entries = try await client.manifest(vault: vault).filter { HarborPath.isValid($0.path) && Self.isVaultPath($0.path) }
        guard entries.contains(where: { $0.path == "keys.json" }),
              entries.contains(where: { $0.path == "index.snc" }) else { throw MirrorError.noMirror }

        let staging = rootDirectory.appendingPathComponent(".harbor-restore-\(UUID().uuidString)", isDirectory: true)
        do {
            try fileManager.createDirectory(at: staging, withIntermediateDirectories: true)
        } catch {
            throw HarborError.io("Couldn't prepare the vault folder.")
        }
        var installed = false
        defer { if !installed { try? FileManager.default.removeItem(at: staging) } }

        let totalBytes = max(entries.reduce(Int64(0)) { $0 + $1.size }, 1)
        var receivedBytes: Int64 = 0
        try await withThrowingTaskGroup(of: Int64.self) { group in
            var iterator = entries.makeIterator()
            for _ in 0 ..< Self.concurrentUploads {
                if let entry = iterator.next() {
                    group.addTask(operation: Self.fileDownload(entry, client: client, vault: vault, staging: staging))
                }
            }
            while let size = try await group.next() {
                receivedBytes += size
                restoreProgress = min(Double(receivedBytes) / Double(totalBytes), 0.99)
                if let entry = iterator.next() {
                    group.addTask(operation: Self.fileDownload(entry, client: client, vault: vault, staging: staging))
                }
            }
        }
        try Task.checkCancellation()

        try await Task.detached(priority: .userInitiated) {
            try Self.install(staging: staging, primary: primary)
        }.value
        installed = true
        HarborVaultID.set(vault, for: .primary)
        restoreProgress = 1
    }

    /// Downloads only keys.json and checks the Recovery Key against it before a long restore.
    func checkRecoveryKey(_ recoveryKey: RecoveryKey, vaultID: String) async throws -> Bool {
        // Part of Restore from Mac (onboarding, primary slot only), like `restore`.
        guard let client = HarborClient.paired(slot: .primary) else { throw HarborError.notPaired }
        guard let vault = HarborVaultID.normalized(vaultID) else { throw MirrorError.noMirror }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("sanctum-mirror", isDirectory: true)
        let destination = folder.appendingPathComponent("keys-\(UUID().uuidString).json", isDirectory: false)
        defer { try? FileManager.default.removeItem(at: destination) }
        do {
            try await client.download(path: "keys.json", vault: vault, to: destination)
        } catch HarborError.notFound {
            throw MirrorError.noMirror
        }
        return try await Task.detached(priority: .userInitiated) { () throws -> Bool in
            let file = try VaultKeyFile.load(from: destination)
            return file.openRecovery(with: recoveryKey) != nil
        }.value
    }

    private nonisolated static func isVaultPath(_ path: String) -> Bool {
        path == "keys.json" || path == "index.snc" || path.hasPrefix("blobs/")
    }

    private nonisolated static func install(staging: URL, primary: URL) throws {
        let fileManager = FileManager.default
        // Protection classes as the store and LockManager write them.
        for url in MirrorScanner.regularFiles(under: staging) {
            let protection: FileProtectionType = url.lastPathComponent == "keys.json"
                ? .completeUntilFirstUserAuthentication : .complete
            try? fileManager.setAttributes([.protectionKey: protection], ofItemAtPath: url.path)
        }
        do {
            if fileManager.fileExists(atPath: primary.path) {
                // Only an empty leftover folder (no keys.json, checked above) can be here.
                try fileManager.removeItem(at: primary)
            }
            try fileManager.moveItem(at: staging, to: primary)
        } catch {
            throw MirrorError.incomplete
        }
        var target = primary
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? target.setResourceValues(values)
    }

    // MARK: Messages

    static func message(for error: Error) -> String {
        if let error = error as? LocalizedError, let description = error.errorDescription { return description }
        return "Mirroring stopped unexpectedly. Try again."
    }
}

// MARK: - Local scan

enum MirrorScanner {
    /// keys.json, index.snc and every finished blob (temp and hidden files skipped), with hashes. keys.json is
    /// described as it is sent (`VaultKeyFile.bytesForExport`), so an unchanged vault has nothing to upload.
    static func scan(slotDirectory: URL, cache: MirrorHashCache, slot: VaultSlot) throws -> [MirrorLocalFile] {
        let fileManager = FileManager.default
        guard fileManager.fileExists(atPath: slotDirectory.appendingPathComponent("keys.json").path) else {
            throw HarborError.io("This vault has nothing to mirror yet.")
        }
        var candidates: [(path: String, url: URL)] = [
            (path: "keys.json", url: slotDirectory.appendingPathComponent("keys.json")),
            (path: "index.snc", url: slotDirectory.appendingPathComponent("index.snc")),
        ]
        let blobs = slotDirectory.appendingPathComponent("blobs", isDirectory: true)
        let prefix = blobs.standardizedFileURL.resolvingSymlinksInPath().path
        for url in regularFiles(under: blobs) {
            let full = url.standardizedFileURL.resolvingSymlinksInPath().path
            guard full.hasPrefix(prefix + "/") else { continue }
            let relative = String(full.dropFirst(prefix.count + 1))
            let name = url.lastPathComponent
            guard !name.hasPrefix("."), name.hasSuffix(".snc") else { continue }
            let path = "blobs/" + relative
            guard HarborPath.isValid(path) else { continue }
            candidates.append((path: path, url: url))
        }

        var files: [MirrorLocalFile] = []
        files.reserveCapacity(candidates.count)
        for candidate in candidates {
            guard let values = try? candidate.url.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey, .isRegularFileKey]),
                  values.isRegularFile == true else { continue }
            let size = Int64(values.fileSize ?? 0)
            let modified = values.contentModificationDate ?? .distantPast
            if candidate.path == VaultKeyFile.fileName {
                let bytes = try? VaultKeyFile.bytesForExport(at: candidate.url, slot: slot)
                files.append(MirrorLocalFile(path: candidate.path, url: candidate.url,
                                             size: bytes.map { Int64($0.count) } ?? size, modified: modified,
                                             sha256: bytes.map { HarborHash.sha256Hex(of: $0) }))
                continue
            }
            var sha = cache.lookup(path: candidate.path, size: size, modified: modified)
            if sha == nil {
                sha = try? HarborHash.sha256Hex(ofFileAt: candidate.url)
                if let sha { cache.store(path: candidate.path, size: size, modified: modified, sha256: sha) }
            }
            files.append(MirrorLocalFile(path: candidate.path, url: candidate.url, size: size,
                                         modified: modified, sha256: sha))
        }
        cache.prune(keeping: Set(files.map(\.path)))
        cache.save()
        return files
    }

    static func regularFiles(under directory: URL) -> [URL] {
        guard let enumerator = FileManager.default.enumerator(
            at: directory,
            includingPropertiesForKeys: [.isRegularFileKey],
            options: [],
            errorHandler: { _, _ in true }
        ) else { return [] }
        var result: [URL] = []
        for case let url as URL in enumerator {
            if (try? url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true {
                result.append(url)
            }
        }
        return result
    }
}

/// SHA-256 per path, keyed on size and modification time, in Caches (readable after first unlock).
final class MirrorHashCache: @unchecked Sendable {
    // @unchecked: used by one scan at a time, inside a single detached task.
    private struct Entry: Codable {
        var size: Int64
        var modified: TimeInterval
        var sha256: String
    }

    private let url: URL?
    private var entries: [String: Entry] = [:]
    private var isDirty = false

    init(slot: VaultSlot) {
        url = Self.fileURL(slot: slot)
        if let url, let data = try? Data(contentsOf: url),
           let decoded = try? JSONDecoder().decode([String: Entry].self, from: data) {
            entries = decoded
        }
    }

    func lookup(path: String, size: Int64, modified: Date) -> String? {
        guard let entry = entries[path], entry.size == size,
              abs(entry.modified - modified.timeIntervalSinceReferenceDate) < 0.001 else { return nil }
        return entry.sha256
    }

    func store(path: String, size: Int64, modified: Date, sha256: String) {
        entries[path] = Entry(size: size, modified: modified.timeIntervalSinceReferenceDate, sha256: sha256)
        isDirty = true
    }

    func prune(keeping paths: Set<String>) {
        let before = entries.count
        entries = entries.filter { paths.contains($0.key) }
        if entries.count != before { isDirty = true }
    }

    private static func fileURL(slot: VaultSlot) -> URL? {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?
            .appendingPathComponent("sanctum-mirror", isDirectory: true)
            .appendingPathComponent("hashes-\(slot.rawValue).json", isDirectory: false)
    }

    /// Removing the decoy: its cached hashes are a path list of the removed vault. Other slots keep theirs.
    static func remove(slot: VaultSlot) {
        guard let url = fileURL(slot: slot) else { return }
        try? FileManager.default.removeItem(at: url)
    }

    /// Erase everything: the cached hashes are a path list of the old vault.
    static func removeAll() {
        guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return }
        try? FileManager.default.removeItem(at: caches.appendingPathComponent("sanctum-mirror", isDirectory: true))
    }

    func save() {
        guard isDirty, let url else { return }
        do {
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            let data = try JSONEncoder().encode(entries)
            try data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            isDirty = false
        } catch {
            mirrorLogger.notice("Mirror hash cache not saved")
        }
    }
}

// MARK: - Background

/// Night-time mirror: BGProcessingTask `app.sanctum.mirror` (needs network + external power).
/// Info.plist needs `BGTaskSchedulerPermittedIdentifiers = [app.sanctum.mirror]` and `UIBackgroundModes = [processing]`.
enum MirrorBackground {
    static let identifier = "app.sanctum.mirror"

    private static let registration = RegistrationFlag()

    /// Call once, before the app finishes launching (e.g. in `SanctumApp.init`).
    /// `slotDirectory` returns the primary slot's folder (`lock.rootDirectory/primary`).
    static func register(slotDirectory: @escaping @Sendable () -> URL?) {
        guard registration.claim() else { return }
        let accepted = BGTaskScheduler.shared.register(forTaskWithIdentifier: identifier, using: nil) { task in
            handle(task, slotDirectory: slotDirectory)
        }
        if !accepted { mirrorLogger.error("Background mirror identifier is missing from Info.plist") }
    }

    /// Asks for the next run after 1 am local time. Harmless to call repeatedly.
    static func schedule() {
        let request = BGProcessingTaskRequest(identifier: identifier)
        request.requiresNetworkConnectivity = true
        request.requiresExternalPower = true
        request.earliestBeginDate = nextNight(after: Date())
        do {
            try BGTaskScheduler.shared.submit(request)
        } catch {
            mirrorLogger.notice("Background mirror not scheduled: \(String(describing: error), privacy: .public)")
        }
    }

    static func cancel() {
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: identifier)
    }

    /// Re-arms the request if the user turned automatic mirroring on (call when the app goes to background).
    @MainActor
    static func scheduleIfEnabled() {
        // Automatic mirroring covers the primary vault only (see `handle`).
        if MirrorEngine.shared.isAutomatic, HarborSettings.isPaired(slot: .primary) { schedule() }
    }

    static func nextNight(after date: Date, calendar: Calendar = .current) -> Date {
        let components = DateComponents(hour: 1, minute: 0)
        let next = calendar.nextDate(after: date, matching: components, matchingPolicy: .nextTime) ?? date.addingTimeInterval(6 * 3600)
        // Too soon after a manual mirror is pointless; skip to the following night.
        return next.timeIntervalSince(date) < 3600 ? next.addingTimeInterval(24 * 3600) : next
    }

    private static func handle(_ task: BGTask, slotDirectory: @escaping @Sendable () -> URL?) {
        schedule()
        guard let directory = slotDirectory() else {
            task.setTaskCompleted(success: false)
            return
        }
        let work = Task { @MainActor in
            let success = await MirrorEngine.shared.mirror(slotDirectory: directory, slot: .primary)
            task.setTaskCompleted(success: success)
        }
        task.expirationHandler = {
            work.cancel()
            Task { @MainActor in MirrorEngine.shared.cancel() }
        }
    }

    private final class RegistrationFlag: @unchecked Sendable {
        private let lock = NSLock()
        private var claimed = false
        func claim() -> Bool {
            lock.lock()
            defer { lock.unlock() }
            if claimed { return false }
            claimed = true
            return true
        }
    }
}
