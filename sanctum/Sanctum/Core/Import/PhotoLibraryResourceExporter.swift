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
        /// Non-nil when the asset has resources this selection leaves out (the other version of an edit, a RAW,
        /// extra parts) or its Live Photo motion is missing. Deleting the asset from Photos would lose them, so
        /// such an asset is never offered for deletion. The text completes "kept in Photos: …".
        var keepInPhotosReason: String? = nil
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
            displayName: filename.isEmpty ? (kind == .video ? "A video" : "A photo") : filename,
            keepInPhotosReason: selection.keepInPhotosReason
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
            var selection = Selection(main: main, paired: nil)
            selection.keepInPhotosReason = keepReason(resources: resources, main: main, paired: nil,
                                                      missingMotion: false)
            return selection

        case .image:
            let order: [PHAssetResourceType] = preferUnedited
                ? [.photo, .fullSizePhoto, .alternatePhoto]
                : [.fullSizePhoto, .photo, .alternatePhoto]
            guard let main = first(order) else { return nil }
            var paired: PHAssetResource? = nil
            let isLive = asset.mediaSubtypes.contains(.photoLive)
            if isLive {
                let stillIsEdited = main.type == .fullSizePhoto
                paired = first(stillIsEdited ? [.fullSizePairedVideo, .pairedVideo] : [.pairedVideo, .fullSizePairedVideo])
            }
            var selection = Selection(main: main, paired: paired)
            selection.keepInPhotosReason = keepReason(resources: resources, main: main, paired: paired,
                                                      missingMotion: isLive && paired == nil)
            return selection

        default:
            return nil
        }
    }

    /// Resource types that only exist because the asset was edited in Photos.
    private static let editResourceTypes: Set<PHAssetResourceType> = [
        .fullSizePhoto, .fullSizeVideo, .fullSizePairedVideo, .adjustmentData,
        .adjustmentBasePhoto, .adjustmentBasePairedVideo, .adjustmentBaseVideo
    ]

    /// Deleting a PHAsset removes every resource it has, so the asset is deletable only when the vault gets all
    /// of them. Safest rule (DL-4): every resource must be the exported still/video or its paired motion.
    /// An edited asset always stays in Photos: the vault keeps one version (the edit, or the unedited original
    /// with `preferUnedited`) and Photos keeps the other together with the edit history.
    static func keepReason(resources: [PHAssetResource], main: PHAssetResource, paired: PHAssetResource?,
                           missingMotion: Bool) -> String? {
        let leftOut = resources.filter { resource in resource !== main && resource !== paired }
        if resources.contains(where: { editResourceTypes.contains($0.type) }) {
            let kept = editResourceTypes.contains(main.type) ? "the edited version" : "the unedited original"
            return "it's edited in Photos, and Sanctum stored only \(kept)"
        }
        if leftOut.contains(where: { $0.type == .alternatePhoto }) {
            return "it has a RAW file Sanctum doesn't store"
        }
        if missingMotion {
            return "its Live Photo motion couldn't be found"
        }
        if !leftOut.isEmpty {
            return "it has parts Sanctum doesn't store"
        }
        return nil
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
