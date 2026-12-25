import Foundation
import AVFoundation
import CoreGraphics
import ImageIO

/// Everything derived from a plaintext file before it is sealed.
struct MediaAnalysis: Sendable {
    var pixelWidth: Int = 0
    var pixelHeight: Int = 0
    var duration: Double? = nil
    var captureDate: Date? = nil
    var location: GeoPoint? = nil
    var previewJPEG: Data? = nil
    var thumbnailJPEG: Data? = nil
    var placeholderHex: String? = nil
}

struct VaultSealResult: Sendable {
    /// Plaintext length of the original.
    var byteSize: Int64
    /// Ciphertext bytes written for every variant of the item.
    var ciphertextBytes: Int64
}

/// Heavy, nonisolated media work. Call from a detached task, never from the main actor.
enum MediaProcessor {
    static let previewMaxPixelSize = 2048
    static let thumbnailMaxPixelSize = 512

    static func analyze(fileAt url: URL, metadata: ImportMetadata) async throws -> MediaAnalysis {
        var analysis: MediaAnalysis
        switch metadata.kind {
        case .photo, .livePhoto, .gif:
            analysis = try analyzeImage(at: url)
        case .video:
            analysis = try await analyzeVideo(at: url)
        case .audio:
            analysis = try await analyzeAudio(at: url)
        }
        if metadata.kind == .livePhoto, let paired = metadata.pairedVideoURL {
            let asset = AVURLAsset(url: paired)
            if let duration = try? await asset.load(.duration), duration.isNumeric, duration.seconds > 0 {
                analysis.duration = duration.seconds
            }
        }
        return analysis
    }

    // MARK: Stills

    static func analyzeImage(at url: URL) throws -> MediaAnalysis {
        let sourceOptions: [CFString: Any] = [kCGImageSourceShouldCache: false]
        guard let source = CGImageSourceCreateWithURL(url as CFURL, sourceOptions as CFDictionary),
              CGImageSourceGetCount(source) > 0 else {
            throw VaultStoreError.unsupportedMedia("This image format can't be read.")
        }
        let info = MediaMetadataReader.imageInfo(from: source)
        guard let preview = CGImageSourceCreateThumbnailAtIndex(
            source, 0, VaultImageEncoding.thumbnailOptions(maxPixelSize: previewMaxPixelSize)) else {
            throw VaultStoreError.unsupportedMedia("This image can't be decoded.")
        }
        var analysis = MediaAnalysis()
        analysis.pixelWidth = info.pixelWidth > 0 ? info.pixelWidth : preview.width
        analysis.pixelHeight = info.pixelHeight > 0 ? info.pixelHeight : preview.height
        analysis.captureDate = info.captureDate
        analysis.location = info.location
        applyRenditions(from: preview, to: &analysis)
        return analysis
    }

    // MARK: Video and audio

    static func analyzeVideo(at url: URL) async throws -> MediaAnalysis {
        let asset = AVURLAsset(url: url)
        var analysis = MediaAnalysis()
        let duration: CMTime
        do {
            duration = try await asset.load(.duration)
        } catch {
            throw VaultStoreError.unsupportedMedia("This video can't be read.")
        }
        if duration.isNumeric, duration.seconds.isFinite { analysis.duration = duration.seconds }

        if let tracks = try? await asset.loadTracks(withMediaType: .video), let track = tracks.first,
           let loaded = try? await track.load(.naturalSize, .preferredTransform) {
            let displayed = CGRect(origin: .zero, size: loaded.0).applying(loaded.1)
            analysis.pixelWidth = Int(abs(displayed.width).rounded())
            analysis.pixelHeight = Int(abs(displayed.height).rounded())
        }
        analysis.captureDate = await creationDate(of: asset)
        analysis.location = await location(of: asset)

        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: previewMaxPixelSize, height: previewMaxPixelSize)
        let tolerance = CMTime(seconds: 0.1, preferredTimescale: 600)
        generator.requestedTimeToleranceBefore = tolerance
        generator.requestedTimeToleranceAfter = tolerance
        let frameSeconds = min(0.1, max(0, (analysis.duration ?? 0.2) / 2))
        if let frame = try? await generator.image(at: CMTime(seconds: frameSeconds, preferredTimescale: 600)) {
            if analysis.pixelWidth == 0 || analysis.pixelHeight == 0 {
                analysis.pixelWidth = frame.image.width
                analysis.pixelHeight = frame.image.height
            }
            applyRenditions(from: frame.image, to: &analysis)
        }
        return analysis
    }

    static func analyzeAudio(at url: URL) async throws -> MediaAnalysis {
        let asset = AVURLAsset(url: url)
        var analysis = MediaAnalysis()
        do {
            let duration = try await asset.load(.duration)
            if duration.isNumeric, duration.seconds.isFinite { analysis.duration = duration.seconds }
        } catch {
            throw VaultStoreError.unsupportedMedia("This audio file can't be read.")
        }
        analysis.captureDate = await creationDate(of: asset)
        return analysis
    }

    private static func creationDate(of asset: AVURLAsset) async -> Date? {
        guard let item = try? await asset.load(.creationDate) else { return nil }
        return try? await item.load(.dateValue)
    }

    private static func location(of asset: AVURLAsset) async -> GeoPoint? {
        guard let metadata = try? await asset.load(.metadata) else { return nil }
        let candidates = AVMetadataItem.metadataItems(from: metadata, filteredByIdentifier: .quickTimeMetadataLocationISO6709)
            + metadata.filter { $0.commonKey == .commonKeyLocation }
        for item in candidates {
            if let value = try? await item.load(.stringValue), let point = MediaMetadataReader.parseISO6709(value) {
                return point
            }
        }
        return nil
    }

    // MARK: Renditions

    /// Preview JPEG (≤ 2048), thumbnail JPEG (≤ 512) and placeholder colour from an upright frame.
    private static func applyRenditions(from image: CGImage, to analysis: inout MediaAnalysis) {
        let preview = VaultImageEncoding.downscaled(image, maxPixelSize: previewMaxPixelSize) ?? image
        analysis.previewJPEG = VaultImageEncoding.jpegData(from: preview)
        let thumbnail = VaultImageEncoding.downscaled(preview, maxPixelSize: thumbnailMaxPixelSize) ?? preview
        analysis.thumbnailJPEG = VaultImageEncoding.jpegData(from: thumbnail)
        analysis.placeholderHex = VaultImageEncoding.averageColorHex(of: thumbnail)
    }

    // MARK: Sealing

    /// Encrypts the original (streaming), the paired Live Photo motion and the renditions.
    /// On failure every blob written for `id` is removed again.
    static func seal(id: UUID, original: URL, pairedVideo: URL?, analysis: MediaAnalysis,
                     paths: VaultPaths, masterKey: MasterKey) throws -> VaultSealResult {
        let folder = paths.blobURL(for: id, variant: .original).deletingLastPathComponent()
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true,
                                                    attributes: [.protectionKey: FileProtectionType.complete])
        } catch {
            throw VaultStoreError.io("Could not create a blob folder.")
        }
        do {
            let length = try SNC1.encryptFile(at: original, to: paths.blobURL(for: id, variant: .original),
                                              key: masterKey.blobKey(for: id, variant: .original))
            if let pairedVideo {
                try SNC1.encryptFile(at: pairedVideo, to: paths.blobURL(for: id, variant: .livePhotoVideo),
                                     key: masterKey.blobKey(for: id, variant: .livePhotoVideo))
            }
            try sealRenditions(id: id, analysis: analysis, paths: paths, masterKey: masterKey)
            let ciphertext = BlobVariant.allCases.reduce(Int64(0)) { total, variant in
                total + (VaultFiles.fileSize(at: paths.blobURL(for: id, variant: variant)) ?? 0)
            }
            return VaultSealResult(byteSize: length, ciphertextBytes: ciphertext)
        } catch {
            VaultFiles.removeBlobs(of: id, paths: paths)
            throw error
        }
    }

    /// Encrypts the preview and thumbnail, replacing any that are there.
    static func sealRenditions(id: UUID, analysis: MediaAnalysis, paths: VaultPaths, masterKey: MasterKey) throws {
        if let preview = analysis.previewJPEG {
            try SNC1.encrypt(preview, to: paths.blobURL(for: id, variant: .preview),
                             key: masterKey.blobKey(for: id, variant: .preview))
        }
        if let thumbnail = analysis.thumbnailJPEG {
            try SNC1.encrypt(thumbnail, to: paths.blobURL(for: id, variant: .thumbnail),
                             key: masterKey.blobKey(for: id, variant: .thumbnail))
        }
    }

    /// Ciphertext bytes of an item's preview and thumbnail.
    static func renditionBytes(of id: UUID, paths: VaultPaths) -> Int64 {
        [BlobVariant.preview, BlobVariant.thumbnail].reduce(Int64(0)) { total, variant in
            total + (VaultFiles.fileSize(at: paths.blobURL(for: id, variant: variant)) ?? 0)
        }
    }
}
