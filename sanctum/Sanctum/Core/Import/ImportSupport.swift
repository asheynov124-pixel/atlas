import Foundation

/// Carries a value the compiler can't prove `Sendable` (PHPickerResult, NSItemProvider, UIImage) across a
/// concurrency boundary. Only used for values that are handed off once and never mutated afterwards.
struct ImportUncheckedBox<Value>: @unchecked Sendable {
    let value: Value
    init(_ value: Value) { self.value = value }
}

/// Reports a 0...1 fraction for one item. Called from arbitrary threads.
typealias ImportProgressHandler = @Sendable (Double) -> Void

enum SanctumImportError: LocalizedError {
    case unreadable
    case unsupportedType(String)
    case noOriginalResource
    case photosAccessDenied

    var errorDescription: String? {
        switch self {
        case .unreadable:
            return "It couldn't be read."
        case .unsupportedType(let name):
            return "\(name) isn't a photo, video or audio file."
        case .noOriginalResource:
            return "Photos has no original for it."
        case .photosAccessDenied:
            return "Sanctum needs access to Photos to remove the originals. You can allow it in Settings."
        }
    }
}

/// A plaintext file staged in the import temp area, ready to be sealed by the store.
struct ImportPreparedFile: Sendable {
    var fileURL: URL
    var metadata: ImportMetadata
    /// Plaintext bytes of the main file plus any paired Live Photo video.
    var bytes: Int64
    /// Shown in failure messages ("IMG_0042.HEIC").
    var displayName: String

    /// Deletes the staged plaintext. Only for failures: on success the store deletes its own sources.
    func discard() {
        ImportTempStorage.remove(fileURL)
        ImportTempStorage.remove(metadata.pairedVideoURL)
    }
}

/// The result of importing one picked item or file.
struct ImportItemOutcome: Sendable {
    var itemID: UUID? = nil
    var assetIdentifier: String? = nil
    var bytes: Int64 = 0
    var failure: String? = nil
    var wasCancelled = false

    static let cancelled = ImportItemOutcome(wasCancelled: true)

    static func failed(_ message: String) -> ImportItemOutcome {
        ImportItemOutcome(failure: message)
    }
}

/// `tmp/sanctum-import/`: short-lived plaintext for files on their way into the vault (Photos exports,
/// Files copies, private camera videos). The store deletes each source after sealing it; the folder is
/// wiped whenever a new `ImportCoordinator` is created (i.e. on every unlock).
enum ImportTempStorage {
    static var directory: URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("sanctum-import", isDirectory: true)
    }

    /// A unique, not-yet-existing file URL: `tmp/sanctum-import/<uuid>.<ext>`.
    static func newFileURL(pathExtension ext: String) -> URL {
        let folder = directory
        if !FileManager.default.fileExists(atPath: folder.path) {
            try? FileManager.default.createDirectory(
                at: folder,
                withIntermediateDirectories: true,
                attributes: [.protectionKey: FileProtectionType.completeUnlessOpen]
            )
        }
        let cleaned = ext.trimmingCharacters(in: CharacterSet(charactersIn: ".")).lowercased()
        return folder
            .appendingPathComponent(UUID().uuidString, isDirectory: false)
            .appendingPathExtension(cleaned.isEmpty ? "dat" : cleaned)
    }

    static func remove(_ url: URL?) {
        guard let url, FileManager.default.fileExists(atPath: url.path) else { return }
        try? FileManager.default.removeItem(at: url)
    }

    static func wipe() {
        try? FileManager.default.removeItem(at: directory)
    }

    static func fileSize(at url: URL) -> Int64 {
        guard let attributes = try? FileManager.default.attributesOfItem(atPath: url.path) else { return 0 }
        return (attributes[.size] as? NSNumber)?.int64Value ?? 0
    }
}
