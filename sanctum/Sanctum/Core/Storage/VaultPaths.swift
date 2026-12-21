import Foundation
import os

/// File layout of one vault slot (see StorageContracts.swift for the full picture).
struct VaultPaths: Sendable {
    let root: URL

    var indexURL: URL { root.appendingPathComponent("index.snc", isDirectory: false) }
    var keysURL: URL { root.appendingPathComponent("keys.json", isDirectory: false) }
    var blobsDirectory: URL { root.appendingPathComponent("blobs", isDirectory: true) }

    /// `<root>/blobs/<2 hex>/<uuid>.<variant>.snc` (uuid lowercased).
    func blobURL(for id: UUID, variant: BlobVariant) -> URL {
        let name = id.uuidString.lowercased()
        return blobsDirectory
            .appendingPathComponent(String(name.prefix(2)), isDirectory: true)
            .appendingPathComponent("\(name).\(variant.rawValue).snc", isDirectory: false)
    }

    /// Short-lived plaintext area shared by every slot: `<tmp>/sanctum-plain/`.
    static var plaintextRoot: URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("sanctum-plain", isDirectory: true)
    }

    static func plaintextDirectory(for id: UUID) -> URL {
        plaintextRoot.appendingPathComponent(id.uuidString.lowercased(), isDirectory: true)
    }
}

/// Small, synchronous file-system helpers. Safe to call from any thread.
enum VaultFiles {
    static let logger = Logger(subsystem: "app.sanctum", category: "storage")

    /// Creates the slot and blob folders and excludes them from iCloud / Finder backups.
    static func prepareDirectories(_ paths: VaultPaths) throws {
        let fm = FileManager.default
        do {
            try fm.createDirectory(at: paths.root, withIntermediateDirectories: true,
                                   attributes: [.protectionKey: FileProtectionType.complete])
            try fm.createDirectory(at: paths.blobsDirectory, withIntermediateDirectories: true,
                                   attributes: [.protectionKey: FileProtectionType.complete])
        } catch {
            throw VaultStoreError.io("Could not create the vault folder.")
        }
        excludeFromBackup(paths.root)
        excludeFromBackup(paths.blobsDirectory)
    }

    static func excludeFromBackup(_ url: URL) {
        var target = url
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        do {
            try target.setResourceValues(values)
        } catch {
            logger.error("Could not exclude a vault folder from backup: \(error.localizedDescription, privacy: .public)")
        }
    }

    static func protectFile(at url: URL) {
        try? FileManager.default.setAttributes([.protectionKey: FileProtectionType.complete], ofItemAtPath: url.path)
    }

    /// Writes `data` next to `url`, then swaps it in, so a crash never leaves a half-written file.
    static func atomicWrite(_ data: Data, to url: URL) throws {
        let fm = FileManager.default
        let temp = url.deletingLastPathComponent()
            .appendingPathComponent(".\(url.lastPathComponent).\(UUID().uuidString).tmp", isDirectory: false)
        do {
            try data.write(to: temp, options: [.completeFileProtection])
            if fm.fileExists(atPath: url.path) {
                _ = try fm.replaceItemAt(url, withItemAt: temp, backupItemName: nil, options: [])
            } else {
                try fm.moveItem(at: temp, to: url)
            }
        } catch {
            try? fm.removeItem(at: temp)
            throw VaultStoreError.io("Could not write \(url.lastPathComponent).")
        }
    }

    static func fileSize(at url: URL) -> Int64? {
        guard let values = try? url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey]),
              values.isRegularFile == true,
              let size = values.fileSize else { return nil }
        return Int64(size)
    }

    /// Sum of regular-file sizes below `url` (or the size of `url` itself if it is a file).
    static func totalSize(of url: URL) -> Int64 {
        if let size = fileSize(at: url) { return size }
        let keys: [URLResourceKey] = [.fileSizeKey, .isRegularFileKey]
        guard let enumerator = FileManager.default.enumerator(at: url, includingPropertiesForKeys: keys) else { return 0 }
        var total: Int64 = 0
        for case let fileURL as URL in enumerator {
            guard let values = try? fileURL.resourceValues(forKeys: Set(keys)),
                  values.isRegularFile == true,
                  let size = values.fileSize else { continue }
            total += Int64(size)
        }
        return total
    }

    /// Every regular file below `directory`, with paths relative to it.
    static func regularFiles(in directory: URL) -> [(url: URL, relativePath: String, size: Int64)] {
        let keys: [URLResourceKey] = [.fileSizeKey, .isRegularFileKey]
        guard let enumerator = FileManager.default.enumerator(at: directory, includingPropertiesForKeys: keys) else { return [] }
        let basePath = directory.standardizedFileURL.resolvingSymlinksInPath().path
        var result: [(url: URL, relativePath: String, size: Int64)] = []
        for case let fileURL as URL in enumerator {
            guard let values = try? fileURL.resourceValues(forKeys: Set(keys)), values.isRegularFile == true else { continue }
            let path = fileURL.standardizedFileURL.resolvingSymlinksInPath().path
            guard path.hasPrefix(basePath) else { continue }
            var relative = String(path.dropFirst(basePath.count))
            while relative.hasPrefix("/") { relative.removeFirst() }
            guard !relative.isEmpty else { continue }
            result.append((url: fileURL, relativePath: relative, size: Int64(values.fileSize ?? 0)))
        }
        return result
    }

    static func isInTemporaryDirectory(_ url: URL) -> Bool {
        let tmp = FileManager.default.temporaryDirectory.standardizedFileURL.resolvingSymlinksInPath().path
        let path = url.standardizedFileURL.resolvingSymlinksInPath().path
        return path.hasPrefix(tmp.hasSuffix("/") ? tmp : tmp + "/")
    }

    /// Deletes a plaintext source file, but only if it lives in our temporary directory.
    static func removeIfTemporary(_ url: URL?) {
        guard let url, url.isFileURL, isInTemporaryDirectory(url) else { return }
        try? FileManager.default.removeItem(at: url)
    }

    static func wipePlaintextArea() {
        let root = VaultPaths.plaintextRoot
        if FileManager.default.fileExists(atPath: root.path) {
            try? FileManager.default.removeItem(at: root)
        }
    }

    /// Removes every blob of an item. Returns the ciphertext bytes freed.
    @discardableResult
    static func removeBlobs(of id: UUID, paths: VaultPaths) -> Int64 {
        var freed: Int64 = 0
        for variant in BlobVariant.allCases {
            let url = paths.blobURL(for: id, variant: variant)
            guard let size = fileSize(at: url) else { continue }
            do {
                try FileManager.default.removeItem(at: url)
                freed += size
            } catch {
                logger.error("Could not delete a blob: \(error.localizedDescription, privacy: .public)")
            }
        }
        return freed
    }
}
