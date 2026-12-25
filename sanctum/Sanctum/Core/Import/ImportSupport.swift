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
    /// The vault index could not be saved and verified on disk, so nothing may be deleted from Photos.
    case vaultNotSaved
    /// Some imported items have no complete encrypted copy in the vault (count).
    case vaultCopiesMissing(Int)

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
        case .vaultNotSaved:
            return "Sanctum couldn't confirm the vault was saved, so nothing was deleted from Photos. Free up some space on your iPhone and try again."
        case .vaultCopiesMissing(let count):
            return count == 1
                ? "Sanctum couldn't find the encrypted copy of 1 item, so nothing was deleted from Photos."
                : "Sanctum couldn't find the encrypted copies of \(count) items, so nothing was deleted from Photos."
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
    /// Set when the staged file does not hold everything the Photos asset has (an edit plus its original,
    /// a RAW, missing Live Photo motion): the asset must then stay in Photos. Explains why, for the summary.
    var keepInPhotosReason: String? = nil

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
    /// For an item secured from Photos whose original is not deletable: "IMG_1.HEIC: it's edited …".
    var keptInPhotosNote: String? = nil

    static let cancelled = ImportItemOutcome(wasCancelled: true)

    static func failed(_ message: String) -> ImportItemOutcome {
        ImportItemOutcome(failure: message)
    }
}

/// `tmp/sanctum-import/`: short-lived plaintext for files on their way into the vault (Photos exports,
/// Files copies, private camera videos). The store deletes each source after sealing it; the folder is
/// wiped at launch (`VaultStore.wipeAllPlaintextTemp()`), on every store load and on lock (`VaultStore.tearDown()`),
/// and whenever a new `ImportCoordinator` is created. It stays `.completeUnlessOpen` (not `.complete`) so an
/// export or recording already writing keeps working if the device locks; closed files are unreadable while locked.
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

    /// Also clears what a share extension that was killed left in the App Group: the app can reach that folder, and
    /// nothing else would clear it until the next share.
    static func wipe() {
        try? FileManager.default.removeItem(at: directory)
        if let shared = AppGroup.shareScratchDirectory { ShareScratch.wipeAbandoned(in: shared) }
    }

    static func fileSize(at url: URL) -> Int64 {
        guard let attributes = try? FileManager.default.attributesOfItem(atPath: url.path) else { return 0 }
        return (attributes[.size] as? NSNumber)?.int64Value ?? 0
    }
}
