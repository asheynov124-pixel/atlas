import Foundation
import ImageIO
import UIKit

/// Off-main-thread image decoding for the viewer (call from a detached task).
enum ViewerImageDecoder {
    /// Decodes `data` with ImageIO, honouring EXIF orientation, with the long edge capped at `maxPixelSize`.
    static func downsample(_ data: Data, maxPixelSize: Int) -> UIImage? {
        let sourceOptions = [kCGImageSourceShouldCache: false] as CFDictionary
        guard let source = CGImageSourceCreateWithData(data as CFData, sourceOptions) else { return nil }
        let options = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelSize
        ] as [CFString: Any] as CFDictionary
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options) else { return nil }
        return UIImage(cgImage: image)
    }

    /// An animated `UIImage` for GIFs (frames downsampled, frame count capped), or a still for single frames.
    static func animatedImage(_ data: Data, maxPixelSize: Int = 1400, maxFrames: Int = 240) -> UIImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let count = CGImageSourceGetCount(source)
        guard count > 1 else { return downsample(data, maxPixelSize: maxPixelSize) }

        let options = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelSize
        ] as [CFString: Any] as CFDictionary

        let stride = max(1, Int((Double(count) / Double(maxFrames)).rounded(.up)))
        var frames: [UIImage] = []
        var totalDuration: Double = 0
        var index = 0
        while index < count {
            if let frame = CGImageSourceCreateThumbnailAtIndex(source, index, options) {
                frames.append(UIImage(cgImage: frame))
                totalDuration += frameDuration(source, at: index) * Double(stride)
            }
            index += stride
        }
        guard !frames.isEmpty else { return nil }
        return UIImage.animatedImage(with: frames, duration: totalDuration > 0 ? totalDuration : Double(frames.count) * 0.1)
    }

    private static func frameDuration(_ source: CGImageSource, at index: Int) -> Double {
        guard let properties = CGImageSourceCopyPropertiesAtIndex(source, index, nil) as? [String: Any],
              let gif = properties[kCGImagePropertyGIFDictionary as String] as? [String: Any] else { return 0.1 }
        let unclamped = (gif[kCGImagePropertyGIFUnclampedDelayTime as String] as? NSNumber)?.doubleValue
        let clamped = (gif[kCGImagePropertyGIFDelayTime as String] as? NSNumber)?.doubleValue
        let value = unclamped ?? clamped ?? 0.1
        return value < 0.011 ? 0.1 : value
    }
}
