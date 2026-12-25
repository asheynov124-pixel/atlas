import Foundation
import CryptoKit

enum BackupError: Error, Equatable {
    /// The folder is not a Sanctum backup (missing or unreadable keys.json / index.snc, or not a main-vault key file).
    case invalidPackage
    /// The backup has no recovery envelope, or the recovery key does not open it.
    case wrongRecoveryKey
    /// The index could not be decrypted with the recovered master key.
    case corruptIndex
    /// Encrypted files the index lists are missing or don't authenticate (CK-8). Nothing was installed.
    case incomplete(missingItems: Int)
    /// A primary vault already exists; restoring would overwrite it.
    case destinationExists
    case io(String)
}

extension BackupError: LocalizedError {
    var errorDescription: String? {
        switch self {
        case .invalidPackage:
            return String(localized: "This isn't a Sanctum backup of a main vault.")
        case .wrongRecoveryKey:
            return String(localized: "That Recovery Key doesn't open this backup. A backup opens with the Recovery Key that was current when it was made.")
        case .corruptIndex:
            return String(localized: "The backup's catalogue is damaged and can't be read.")
        case .incomplete(let missingItems):
            return String(localized: "This backup is incomplete: \(missingItems) items are missing or damaged. Nothing was restored.")
        case .destinationExists:
            return String(localized: "A vault already exists on this iPhone. Erase it first to restore a backup.")
        case .io(let message):
            return message
        }
    }
}

/// Encrypted, portable backups (.sanctumbackup = a folder package / zip of keys.json + index.snc + blobs).
/// Restorable on any device with the Recovery Key.
///
/// A backup is a straight copy of the slot's ciphertext: keys.json, index.snc and blobs/. Nothing is
/// re-encrypted and no plaintext is ever written. keys.json goes through `VaultKeyFile.bytesForExport`, so a package
/// has the same parts whichever vault made it.
enum BackupService {
    static let packageExtension = "sanctumbackup"

    /// DL-9: the index is first written durably (`VaultStore.flushDurably`); a failure there stops the export.
    /// The package is then built from one consistent snapshot: the index bytes are read once into memory, and
    /// only the blobs that index lists are copied, each required one (original, plus motion for a Live Photo)
    /// checked first. A later save during the copy can't make the package's index and blobs disagree.
    static func exportBackup(of store: VaultStore, to directory: URL, progress: @escaping @Sendable (Double) -> Void) async throws -> URL {
        do {
            try await store.flushDurably()
        } catch {
            throw BackupError.io(String(localized: "The vault couldn't be saved before the backup, so nothing was exported. Try again."))
        }
        let (slot, slotDirectory, indexKey) = await MainActor.run {
            (store.session.slot, store.session.directory, store.session.masterKey.indexKey)
        }
        let copying = Task.detached(priority: .userInitiated) {
            try BackupService.copyPackage(from: slotDirectory, slot: slot, indexKey: indexKey, into: directory,
                                          progress: progress)
        }
        // A cancelled export (Erase Everything) stops at the next file and leaves no partial package.
        return try await withTaskCancellationHandler {
            try await copying.value
        } onCancel: {
            copying.cancel()
        }
    }

    /// Validates the package with the recovery key (key file, index and every listed blob), then installs it as the
    /// primary slot (replacing nothing if one exists → throws). The installed copy is checked again with the same
    /// key; if it doesn't open, the installed folder is removed so the user can retry.
    static func restoreBackup(from url: URL, recoveryKey: RecoveryKey, into rootDirectory: URL) async throws {
        try await Task.detached(priority: .userInitiated) {
            let source = VaultPaths(root: url)
            try BackupService.validate(source, recoveryKey: recoveryKey)
            let destination = try BackupService.install(source, into: rootDirectory)
            do {
                try BackupService.verifyInstalled(VaultPaths(root: destination), recoveryKey: recoveryKey)
            } catch {
                try? FileManager.default.removeItem(at: destination)
                throw error
            }
        }.value
    }

    // MARK: Export

    private static func copyPackage(from slotDirectory: URL, slot: VaultSlot, indexKey: SymmetricKey,
                                    into directory: URL, progress: @Sendable (Double) -> Void) throws -> URL {
        let fm = FileManager.default
        let source = VaultPaths(root: slotDirectory)
        guard fm.fileExists(atPath: source.keysURL.path), fm.fileExists(atPath: source.indexURL.path) else {
            throw BackupError.invalidPackage
        }

        // One snapshot of the index: the package gets exactly these bytes, and the blobs they reference.
        let indexBytes: Data
        let index: VaultIndex
        do {
            indexBytes = try Data(contentsOf: source.indexURL)
            index = try IndexCodec.decode(indexBytes, key: indexKey)
        } catch {
            throw BackupError.corruptIndex
        }

        var blobFiles: [(url: URL, relativePath: String, size: Int64)] = []
        var missingItems = 0
        for item in index.items {
            var required: Set<BlobVariant> = [.original]
            if item.kind == .livePhoto { required.insert(.livePhotoVideo) }
            var complete = true
            for variant in BlobVariant.allCases {
                let url = source.blobURL(for: item.id, variant: variant)
                guard let size = VaultFiles.fileSize(at: url), size > 0 else {
                    if required.contains(variant) { complete = false }
                    continue
                }
                let relative = "blobs/" + url.deletingLastPathComponent().lastPathComponent + "/" + url.lastPathComponent
                blobFiles.append((url: url, relativePath: relative, size: size))
            }
            if !complete { missingItems += 1 }
        }
        guard missingItems == 0 else {
            throw BackupError.io(missingItems == 1
                ? String(localized: "1 item in the vault is missing its encrypted file, so the backup wasn't made.")
                : String(localized: "\(missingItems) items in the vault are missing their encrypted files, so the backup wasn't made."))
        }

        let package = uniquePackageURL(in: directory)
        let staging = directory.appendingPathComponent(".\(UUID().uuidString).partial", isDirectory: true)
        do {
            let keyBytes = try VaultKeyFile.bytesForExport(at: source.keysURL, slot: slot)
            try fm.createDirectory(at: directory, withIntermediateDirectories: true)
            try copy(blobFiles, into: staging, progress: progress)
            let stagedKeys = staging.appendingPathComponent("keys.json", isDirectory: false)
            try keyBytes.write(to: stagedKeys, options: [.atomic, .completeFileProtection])
            let stagedIndex = staging.appendingPathComponent("index.snc", isDirectory: false)
            try indexBytes.write(to: stagedIndex, options: [.atomic, .completeFileProtection])
            try fm.moveItem(at: staging, to: package)
        } catch {
            try? fm.removeItem(at: staging)
            if let error = error as? BackupError { throw error }
            // A blob vanishing mid-copy means the vault changed (an item was purged): the snapshot is stale.
            throw BackupError.io(String(localized: "Could not write the backup. If you were deleting items, wait a moment and try again."))
        }
        progress(1)
        return package
    }

    private static func uniquePackageURL(in directory: URL) -> URL {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd HH.mm.ss"
        let stem = "Sanctum \(formatter.string(from: Date()))"
        var candidate = directory.appendingPathComponent("\(stem).\(packageExtension)", isDirectory: true)
        var counter = 2
        while FileManager.default.fileExists(atPath: candidate.path) {
            candidate = directory.appendingPathComponent("\(stem) \(counter).\(packageExtension)", isDirectory: true)
            counter += 1
        }
        return candidate
    }

    // MARK: Restore

    /// Unwraps the master key with the recovery key, decrypts the index and authenticates every blob it lists;
    /// throws if any of it fails (CK-8). Mirrors what LockManager needs: a full primary VaultKeyFile whose recovery
    /// envelope opens a MasterKey that also unseals the intruder key.
    private static func validate(_ source: VaultPaths, recoveryKey: RecoveryKey) throws {
        let masterKey = try openKeyFile(at: source.keysURL, recoveryKey: recoveryKey)
        let indexData: Data
        do {
            indexData = try Data(contentsOf: source.indexURL)
        } catch {
            throw BackupError.invalidPackage
        }
        let index: VaultIndex
        do {
            index = try IndexCodec.decode(indexData, key: masterKey.indexKey)
        } catch {
            throw BackupError.corruptIndex
        }
        let damaged = index.items.filter { !blobsAuthenticate(for: $0, in: source, masterKey: masterKey) }.count
        guard damaged == 0 else { throw BackupError.incomplete(missingItems: damaged) }
    }

    /// After install: the copied key file must still open with the same key (what LockManager will do next).
    private static func verifyInstalled(_ installed: VaultPaths, recoveryKey: RecoveryKey) throws {
        let masterKey = try openKeyFile(at: installed.keysURL, recoveryKey: recoveryKey)
        guard (try? IndexCodec.read(from: installed.indexURL, key: masterKey.indexKey)) != nil else {
            throw BackupError.io(String(localized: "The restored vault could not be read. Nothing was kept; try again."))
        }
    }

    private static func openKeyFile(at url: URL, recoveryKey: RecoveryKey) throws -> MasterKey {
        let file: VaultKeyFile
        do {
            file = try VaultKeyFile.load(from: url)
        } catch {
            throw BackupError.invalidPackage
        }
        guard file.slot == .primary else { throw BackupError.invalidPackage }
        guard let masterKey = file.openRecovery(with: recoveryKey) else { throw BackupError.wrongRecoveryKey }
        return masterKey
    }

    /// The original (and a Live Photo's motion) must exist and authenticate; other variants are checked when
    /// present. Only the header and the first chunk are opened, so validation stays fast for large videos.
    private static func blobsAuthenticate(for item: MediaItem, in source: VaultPaths, masterKey: MasterKey) -> Bool {
        let fm = FileManager.default
        var required: Set<BlobVariant> = [.original]
        if item.kind == .livePhoto { required.insert(.livePhotoVideo) }
        for variant in BlobVariant.allCases {
            let url = source.blobURL(for: item.id, variant: variant)
            guard fm.fileExists(atPath: url.path) else {
                if required.contains(variant) { return false }
                continue
            }
            do {
                let reader = try SNC1Reader(source: url, key: masterKey.blobKey(for: item.id, variant: variant))
                if reader.plaintextLength == 0 {
                    _ = try reader.readAll()
                } else {
                    _ = try reader.read(offset: 0, length: 1)
                }
            } catch {
                return false
            }
        }
        return true
    }

    @discardableResult
    private static func install(_ source: VaultPaths, into rootDirectory: URL) throws -> URL {
        let fm = FileManager.default
        let destination = rootDirectory.appendingPathComponent(VaultSlot.primary.rawValue, isDirectory: true)
        if fm.fileExists(atPath: destination.path) {
            let contents = (try? fm.contentsOfDirectory(atPath: destination.path)) ?? []
            guard contents.isEmpty else { throw BackupError.destinationExists }
            try? fm.removeItem(at: destination)
        }
        let files = VaultFiles.regularFiles(in: source.root).filter { file in
            file.relativePath == "keys.json" || file.relativePath == "index.snc" || file.relativePath.hasPrefix("blobs/")
        }
        let staging = rootDirectory.appendingPathComponent(".restore-\(UUID().uuidString)", isDirectory: true)
        do {
            try fm.createDirectory(at: rootDirectory, withIntermediateDirectories: true)
            try copy(files, into: staging, progress: { _ in })
            try fm.moveItem(at: staging, to: destination)
        } catch {
            try? fm.removeItem(at: staging)
            throw BackupError.io("Could not install the backup.")
        }
        VaultFiles.excludeFromBackup(destination)
        VaultFiles.excludeFromBackup(VaultPaths(root: destination).blobsDirectory)
        return destination
    }

    // MARK: Copying

    private static func copy(_ files: [(url: URL, relativePath: String, size: Int64)], into root: URL,
                             progress: @Sendable (Double) -> Void) throws {
        let fm = FileManager.default
        let total = max(1, files.reduce(Int64(0)) { $0 + $1.size })
        var copied: Int64 = 0
        try fm.createDirectory(at: root, withIntermediateDirectories: true,
                               attributes: [.protectionKey: FileProtectionType.complete])
        for file in files {
            try Task.checkCancellation()
            let target = root.appendingPathComponent(file.relativePath, isDirectory: false)
            try fm.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true,
                                   attributes: [.protectionKey: FileProtectionType.complete])
            try fm.copyItem(at: file.url, to: target)
            VaultFiles.protectFile(at: target)
            copied += file.size
            progress(min(0.99, Double(copied) / Double(total)))
        }
    }
}
