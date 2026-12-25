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
        /// extra parts), its Live Photo motion is missing, or it is one shot of a burst. Deleting the asset from
        /// Photos would lose them, so such an asset is never offered for deletion. The text completes "kept in Photos: …".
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

    /// Reads the asset's resources and burst from Photos; `PhotosOriginalRule` decides what is exported and whether
    /// the original must stay in Photos.
    static func selectResources(for asset: PHAsset, preferUnedited: Bool) -> Selection? {
        guard asset.mediaType == .image || asset.mediaType == .video else { return nil }
        let resources = PHAssetResource.assetResources(for: asset)
        guard let choice = PhotosOriginalRule.select(
            from: resources.map { role(of: $0.type) },
            isVideo: asset.mediaType == .video,
            isLivePhoto: asset.mediaSubtypes.contains(.photoLive),
            preferUnedited: preferUnedited,
            burst: burst(of: asset)
        ) else { return nil }
        return Selection(
            main: resources[choice.main],
            paired: choice.paired.map { resources[$0] },
            keepInPhotosReason: choice.keepReason
        )
    }

    /// The picker shows a burst as one tile and hands over one asset, so the other shots are looked up here. An
    /// asset keeps its burst identifier after "Keep Only Favourites", so only the count tells whether others exist.
    private static func burst(of asset: PHAsset) -> PhotosOriginalRule.Burst {
        guard let identifier = asset.burstIdentifier else { return .none }
        // Limited access lists only the shots the owner allowed.
        guard PHPhotoLibrary.authorizationStatus(for: .readWrite) == .authorized else { return .unknownSize }
        let options = PHFetchOptions()
        options.includeAllBurstAssets = true
        let count = PHAsset.fetchAssets(withBurstIdentifier: identifier, options: options).count
        return count > 0 ? .shots(count) : .unknownSize
    }

    private static func role(of type: PHAssetResourceType) -> PhotosResourceRole {
        switch type {
        case .photo: return .photo
        case .video: return .video
        case .alternatePhoto: return .alternatePhoto
        case .pairedVideo: return .pairedVideo
        case .fullSizePhoto: return .fullSizePhoto
        case .fullSizeVideo: return .fullSizeVideo
        case .fullSizePairedVideo: return .fullSizePairedVideo
        case .adjustmentData: return .adjustmentData
        case .adjustmentBasePhoto: return .adjustmentBasePhoto
        case .adjustmentBasePairedVideo: return .adjustmentBasePairedVideo
        case .adjustmentBaseVideo: return .adjustmentBaseVideo
        default: return .other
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
