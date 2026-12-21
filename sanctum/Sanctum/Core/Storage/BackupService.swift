import Foundation
import CryptoKit

enum BackupError: Error, Equatable {
    /// The folder is not a Sanctum backup (missing keys.json / index.snc).
    case invalidPackage
    /// The backup has no recovery envelope, or the recovery key does not open it.
    case wrongRecoveryKey
    /// The index could not be decrypted with the recovered master key.
    case corruptIndex
    /// A primary vault already exists; restoring would overwrite it.
    case destinationExists
    case io(String)
}

/// Encrypted, portable backups (.sanctumbackup = a folder package / zip of keys.json + index.snc + blobs).
/// Restorable on any device with the Recovery Key.
///
/// A backup is a straight copy of the slot's ciphertext: keys.json, index.snc and blobs/. Nothing is
/// re-encrypted and no plaintext is ever written.
enum BackupService {
    static let packageExtension = "sanctumbackup"

    static func exportBackup(of store: VaultStore, to directory: URL, progress: @escaping @Sendable (Double) -> Void) async throws -> URL {
        await store.flush()
        let slotDirectory = await MainActor.run { store.session.directory }
        return try await Task.detached(priority: .userInitiated) {
            try BackupService.copyPackage(from: slotDirectory, into: directory, progress: progress)
        }.value
    }

    /// Validates the package with the recovery key, then installs it as the primary slot (replacing nothing if one exists → throws).
    static func restoreBackup(from url: URL, recoveryKey: RecoveryKey, into rootDirectory: URL) async throws {
        try await Task.detached(priority: .userInitiated) {
            let source = VaultPaths(root: url)
            try BackupService.validate(source, recoveryKey: recoveryKey)
            try BackupService.install(source, into: rootDirectory)
        }.value
    }

    // MARK: Export

    private static func copyPackage(from slotDirectory: URL, into directory: URL,
                                    progress: @Sendable (Double) -> Void) throws -> URL {
        let fm = FileManager.default
        let source = VaultPaths(root: slotDirectory)
        guard fm.fileExists(atPath: source.keysURL.path), fm.fileExists(atPath: source.indexURL.path) else {
            throw BackupError.invalidPackage
        }

        let package = uniquePackageURL(in: directory)
        let staging = directory.appendingPathComponent(".\(UUID().uuidString).partial", isDirectory: true)
        let files: [(url: URL, relativePath: String, size: Int64)] = [(url: source.keysURL, relativePath: "keys.json", size: VaultFiles.fileSize(at: source.keysURL) ?? 0),
                     (url: source.indexURL, relativePath: "index.snc", size: VaultFiles.fileSize(at: source.indexURL) ?? 0)]
            + VaultFiles.regularFiles(in: source.blobsDirectory).map {
                (url: $0.url, relativePath: "blobs/" + $0.relativePath, size: $0.size)
            }
        do {
            try fm.createDirectory(at: directory, withIntermediateDirectories: true)
            try copy(files, into: staging, progress: progress)
            try fm.moveItem(at: staging, to: package)
        } catch {
            try? fm.removeItem(at: staging)
            if let error = error as? BackupError { throw error }
            throw BackupError.io("Could not write the backup.")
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

    private struct RecoveryEnvelopeFile: Decodable {
        var recovery: KeyEnvelope?
    }

    /// Unwraps the master key with the recovery key and decrypts the index; throws if either fails.
    private static func validate(_ source: VaultPaths, recoveryKey: RecoveryKey) throws {
        let keyData: Data
        let indexData: Data
        do {
            keyData = try Data(contentsOf: source.keysURL)
            indexData = try Data(contentsOf: source.indexURL)
        } catch {
            throw BackupError.invalidPackage
        }
        guard let envelope = (try? JSONDecoder().decode(RecoveryEnvelopeFile.self, from: keyData))?.recovery else {
            throw BackupError.wrongRecoveryKey
        }
        let masterKey: MasterKey
        do {
            let box = try AES.GCM.SealedBox(combined: envelope.sealedMasterKey)
            let raw = try AES.GCM.open(box, using: recoveryKey.wrappingKey)
            masterKey = try MasterKey(rawRepresentation: raw)
        } catch {
            throw BackupError.wrongRecoveryKey
        }
        do {
            _ = try IndexCodec.decode(indexData, key: masterKey.indexKey)
        } catch {
            throw BackupError.corruptIndex
        }
    }

    private static func install(_ source: VaultPaths, into rootDirectory: URL) throws {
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
