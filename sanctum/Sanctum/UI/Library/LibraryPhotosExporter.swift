import Foundation
import Photos

/// Copies vault items back into the system photo library (add-only access), only when the user asks.
@MainActor
enum LibraryPhotosExporter {
    enum ExportError: LocalizedError {
        case accessDenied
        case nothingExportable

        var errorDescription: String? {
            switch self {
            case .accessDenied: return "Allow Sanctum to add photos in Settings › Privacy › Photos."
            case .nothingExportable: return "These items can’t be saved to Photos."
            }
        }
    }

    /// Returns the number of items written to Photos.
    static func export(_ items: [MediaItem], from store: VaultStore) async throws -> Int {
        let exportable = items.filter { $0.kind != .audio }
        guard !exportable.isEmpty else { throw ExportError.nothingExportable }

        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized || status == .limited else { throw ExportError.accessDenied }

        var exported = 0
        var lastError: Error?
        for item in exportable {
            // The vault locked: nothing more leaves it.
            if store.isClosed { break }
            do {
                try await export(item, from: store)
                exported += 1
            } catch {
                lastError = error
            }
        }
        if exported == 0, let lastError { throw lastError }
        return exported
    }

    /// Every plaintext copy made here is deleted once Photos has its own copy or refused it (PRIV-7): Photos
    /// imports the file during `performChanges`, so nothing needs it afterwards.
    private static func export(_ item: MediaItem, from store: VaultStore) async throws {
        let original = try await store.temporaryPlaintextURL(for: item.id, variant: .original)
        var copies = [original]
        defer { store.discardTemporaryPlaintext(copies) }
        switch item.kind {
        case .video:
            try await PHPhotoLibrary.shared().performChanges {
                _ = PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: original)
            }
        case .livePhoto:
            if let motion = try? await store.temporaryPlaintextURL(for: item.id, variant: .livePhotoVideo) {
                copies.append(motion)
                do {
                    try await PHPhotoLibrary.shared().performChanges {
                        let request = PHAssetCreationRequest.forAsset()
                        request.addResource(with: .photo, fileURL: original, options: nil)
                        request.addResource(with: .pairedVideo, fileURL: motion, options: nil)
                    }
                    return
                } catch {
                    // The pair was rejected (e.g. mismatched identifiers): fall back to the still.
                }
            }
            try await exportStill(original)
        case .photo, .gif:
            try await exportStill(original)
        case .audio:
            throw ExportError.nothingExportable
        }
    }

    private static func exportStill(_ url: URL) async throws {
        try await PHPhotoLibrary.shared().performChanges {
            _ = PHAssetChangeRequest.creationRequestForAssetFromImage(atFileURL: url)
        }
    }
}
