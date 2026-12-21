// Image helpers for the Multiverse: decode results for display and encode photos for providers.
// Callable from any thread; nothing here writes to disk.

import Foundation
import UIKit
import ImageIO
import UniformTypeIdentifiers

/// Carries decoded images across a task boundary. Images are immutable once made, so sharing them is safe.
struct MultiverseImageBox: @unchecked Sendable {
    let images: [UIImage?]
}

enum MultiverseImaging {
    /// Downsampled, orientation-corrected display copy (long edge ≤ `maxPixel`), decoded immediately.
    static func displayImage(from data: Data, maxPixel: Int = 1600) -> UIImage? {
        let sourceOptions = [kCGImageSourceShouldCache: false] as CFDictionary
        guard let source = CGImageSourceCreateWithData(data as CFData, sourceOptions) else { return nil }
        let thumbnailOptions: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixel,
        ]
        guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbnailOptions as CFDictionary) else {
            return nil
        }
        return UIImage(cgImage: cgImage)
    }

    /// Upright JPEG no larger than `maxPixel` on the long edge. Re-rendering drops EXIF and GPS.
    static func uprightJPEG(_ image: UIImage, maxPixel: CGFloat = 2048, quality: CGFloat = 0.9) -> Data? {
        let pixelWidth = image.size.width * image.scale
        let pixelHeight = image.size.height * image.scale
        guard pixelWidth > 0, pixelHeight > 0 else { return nil }
        let factor = min(1, maxPixel / max(pixelWidth, pixelHeight))
        let target = CGSize(width: max(1, (pixelWidth * factor).rounded()),
                            height: max(1, (pixelHeight * factor).rounded()))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let rendered = UIGraphicsImageRenderer(size: target, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: target))
        }
        return rendered.jpegData(compressionQuality: quality)
    }

    /// `uprightJPEG` off the main thread.
    static func uprightJPEGAsync(_ image: UIImage) async -> Data? {
        let box = MultiverseImageBox(images: [image])
        return await Task.detached(priority: .userInitiated) { () -> Data? in
            guard let first = box.images.first, let image = first else { return nil }
            return MultiverseImaging.uprightJPEG(image)
        }.value
    }

    /// Bytes to hand a provider as the next generation's input: the result's own PNG/JPEG when it is one
    /// (no re-encoding loss), otherwise an upright JPEG of the display copy.
    static func inputData(for output: StudioOutput, displayImage: UIImage?) -> Data? {
        if output.uti.conforms(to: .jpeg) || output.uti.conforms(to: .png) {
            return output.data
        }
        if let displayImage { return uprightJPEG(displayImage) }
        if let decoded = UIImage(data: output.data) { return uprightJPEG(decoded) }
        return nil
    }

    /// Outputs a Multiverse card can show (stills only).
    static func isStill(_ kind: MediaKind) -> Bool {
        kind == .photo || kind == .livePhoto || kind == .gif
    }
}
