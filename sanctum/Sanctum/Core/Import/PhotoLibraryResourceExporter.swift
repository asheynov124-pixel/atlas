import Foundation
import Photos
import CoreLocation
import UniformTypeIdentifiers

/// Pulls the original resources of a PHAsset (full-size edits, Live Photo pairs, RAW, iCloud originals)
/// into the import temp area with PHAssetResourceManager.
enum PhotoLibraryResourceExporter {
    struct Selection {
        let main: PHAssetResource
        let paired: PHAssetResource?
    }

    /// Returns nil when the asset can't be fetched (no or limited library access), so the caller can
    /// fall back to the picker's item provider. Throws when the asset exists but can't be exported.
    static func export(
        localIdentifier: String,
        preferUnedited: Bool,
        progress: @escaping ImportProgressHandler
    ) async throws -> ImportPreparedFile? {
        let fetch = PHAsset.fetchAssets(withLocalIdentifiers: [localIdentifier], options: nil)
        guard let asset = fetch.firstObject else { return nil }
        guard let selection = selectResources(for: asset, preferUnedited: preferUnedited) else {
            throw SanctumImportError.noOriginalResource
        }

        let mainURL = ImportTempStorage.newFileURL(pathExtension: fileExtension(for: selection.main))
        let pairedURL = selection.paired.map { ImportTempStorage.newFileURL(pathExtension: fileExtension(for: $0)) }
        // The still of a Live Photo is the smaller part; give the motion the larger share of the bar.
        let mainShare = selection.paired == nil ? 1.0 : 0.4

        do {
            try await write(selection.main, to: mainURL) { fraction in
                progress(fraction * mainShare)
            }
            if let paired = selection.paired, let pairedURL {
                try await write(paired, to: pairedURL) { fraction in
                    progress(mainShare + fraction * (1 - mainShare))
                }
            }
        } catch {
            ImportTempStorage.remove(mainURL)
            ImportTempStorage.remove(pairedURL)
            throw error
        }

        let uti = selection.main.uniformTypeIdentifier
        let kind: MediaKind
        if asset.mediaType == .video {
            kind = .video
        } else if pairedURL != nil {
            kind = .livePhoto
        } else if uti == UTType.gif.identifier {
            kind = .gif
        } else {
            kind = .photo
        }

        let filename = selection.main.originalFilename
        let location = asset.location.map {
            GeoPoint(latitude: $0.coordinate.latitude, longitude: $0.coordinate.longitude)
        }
        let metadata = ImportMetadata(
            kind: kind,
            uti: uti,
            source: .photosLibrary,
            createdAt: asset.creationDate ?? Date(),
            originalFilename: filename.isEmpty ? nil : filename,
            location: location,
            pairedVideoURL: pairedURL
        )
        var bytes = ImportTempStorage.fileSize(at: mainURL)
        if let pairedURL { bytes += ImportTempStorage.fileSize(at: pairedURL) }

        return ImportPreparedFile(
            fileURL: mainURL,
            metadata: metadata,
            bytes: bytes,
            displayName: filename.isEmpty ? (kind == .video ? "A video" : "A photo") : filename
        )
    }

    /// Chooses which resources to keep:
    /// - photos: the current full-size edit, else the original, else the RAW (`.alternatePhoto`) when it is the only one;
    /// - Live Photos: plus the motion that matches the chosen still;
    /// - videos: the full-size edit, else the original.
    /// With `preferUnedited`, originals win over edits.
    static func selectResources(for asset: PHAsset, preferUnedited: Bool) -> Selection? {
        let resources = PHAssetResource.assetResources(for: asset)
        func first(_ types: [PHAssetResourceType]) -> PHAssetResource? {
            for type in types {
                if let match = resources.first(where: { $0.type == type }) { return match }
            }
            return nil
        }

        switch asset.mediaType {
        case .video:
            let order: [PHAssetResourceType] = preferUnedited ? [.video, .fullSizeVideo] : [.fullSizeVideo, .video]
            guard let main = first(order) else { return nil }
            return Selection(main: main, paired: nil)

        case .image:
            let order: [PHAssetResourceType] = preferUnedited
                ? [.photo, .fullSizePhoto, .alternatePhoto]
                : [.fullSizePhoto, .photo, .alternatePhoto]
            guard let main = first(order) else { return nil }
            var paired: PHAssetResource? = nil
            if asset.mediaSubtypes.contains(.photoLive) {
                let stillIsEdited = main.type == .fullSizePhoto
                paired = first(stillIsEdited ? [.fullSizePairedVideo, .pairedVideo] : [.pairedVideo, .fullSizePairedVideo])
            }
            return Selection(main: main, paired: paired)

        default:
            return nil
        }
    }

    static func fileExtension(for resource: PHAssetResource) -> String {
        if let ext = UTType(resource.uniformTypeIdentifier)?.preferredFilenameExtension {
            return ext
        }
        let ext = (resource.originalFilename as NSString).pathExtension
        return ext.isEmpty ? "dat" : ext.lowercased()
    }

    /// Writes one resource to `url` (which must not exist yet), downloading from iCloud if needed.
    private static func write(
        _ resource: PHAssetResource,
        to url: URL,
        progress: @escaping ImportProgressHandler
    ) async throws {
        let options = PHAssetResourceRequestOptions()
        options.isNetworkAccessAllowed = true
        options.progressHandler = { fraction in
            progress(fraction)
        }
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            PHAssetResourceManager.default().writeData(for: resource, toFile: url, options: options) { error in
                if let error {
                    continuation.resume(throwing: error)
                } else {
                    continuation.resume()
                }
            }
        }
        progress(1)
    }
}
