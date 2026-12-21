import Foundation
import Vision
import ImageIO
import CoreGraphics

/// What one pass over an item's preview produces. Plain data, safe to hand between tasks.
struct ImageFingerprint: Sendable {
    /// NSKeyedArchiver-encoded `VNFeaturePrintObservation`, or nil when Vision failed.
    var archivedPrint: Data?
    /// Laplacian variance of a 256 px grayscale render, or nil when the image could not be drawn.
    var sharpness: Float?
}

/// Nonisolated Vision + CoreGraphics work. Call off the main actor; every function is synchronous and
/// self-contained (a fresh request handler per call), so concurrent calls from different tasks are safe.
enum FeaturePrinter {
    /// Pinned so prints made on different OS versions stay comparable. Revision 2 (iOS 17+) produces
    /// normalised prints whose distances fall roughly in 0…2.
    static let revision: Int = VNGenerateImageFeaturePrintRequestRevision2
    static let analysisMaxPixel = 512
    static let sharpnessSide = 256

    static func fingerprint(imageData: Data) -> ImageFingerprint {
        guard let image = downsampledImage(from: imageData, maxPixel: analysisMaxPixel) else { return ImageFingerprint() }
        return fingerprint(image: image)
    }

    static func fingerprint(image: CGImage) -> ImageFingerprint {
        var result = ImageFingerprint()
        if let observation = featurePrint(for: image) {
            result.archivedPrint = archive(observation)
        }
        result.sharpness = sharpness(of: image)
        return result
    }

    // MARK: Decoding

    /// Decodes straight to a small, upright CGImage (never the full-size bitmap).
    static func downsampledImage(from data: Data, maxPixel: Int) -> CGImage? {
        let sourceOptions = [kCGImageSourceShouldCache: false] as CFDictionary
        guard let source = CGImageSourceCreateWithData(data as CFData, sourceOptions) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixel
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }

    // MARK: Feature prints

    static func featurePrint(for image: CGImage) -> VNFeaturePrintObservation? {
        let request = VNGenerateImageFeaturePrintRequest()
        request.revision = revision
        let handler = VNImageRequestHandler(cgImage: image, orientation: .up, options: [:])
        do {
            try handler.perform([request])
        } catch {
            return nil
        }
        return request.results?.first
    }

    static func archive(_ observation: VNFeaturePrintObservation) -> Data? {
        try? NSKeyedArchiver.archivedData(withRootObject: observation, requiringSecureCoding: true)
    }

    static func unarchive(_ data: Data) -> VNFeaturePrintObservation? {
        guard let observation = try? NSKeyedUnarchiver.unarchivedObject(ofClass: VNFeaturePrintObservation.self, from: data) else {
            return nil
        }
        return observation
    }

    /// Vision's own distance between two prints of the same revision; nil if they cannot be compared.
    static func distance(_ lhs: VNFeaturePrintObservation, _ rhs: VNFeaturePrintObservation) -> Float? {
        var value: Float = 0
        do {
            try lhs.computeDistance(&value, to: rhs)
        } catch {
            return nil
        }
        return value.isFinite ? value : nil
    }

    // MARK: Sharpness

    /// Renders `image` into an 8-bit grayscale bitmap (long edge `side`) and returns the variance of its
    /// 4-neighbour Laplacian. Blurry frames have little high-frequency energy, so a lower value.
    static func sharpness(of image: CGImage, side: Int = sharpnessSide) -> Float? {
        guard image.width > 0, image.height > 0 else { return nil }
        let scale = min(1.0, Double(side) / Double(max(image.width, image.height)))
        let width = max(3, Int((Double(image.width) * scale).rounded()))
        let height = max(3, Int((Double(image.height) * scale).rounded()))
        var pixels = [UInt8](repeating: 0, count: width * height)
        let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
            guard let base = buffer.baseAddress,
                  let context = CGContext(data: base,
                                          width: width,
                                          height: height,
                                          bitsPerComponent: 8,
                                          bytesPerRow: width,
                                          space: CGColorSpaceCreateDeviceGray(),
                                          bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
            context.interpolationQuality = .medium
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        guard drawn else { return nil }
        return laplacianVariance(pixels: pixels, width: width, height: height)
    }

    /// Variance of the 3×3 Laplacian [0 1 0; 1 −4 1; 0 1 0] over the interior pixels.
    static func laplacianVariance(pixels: [UInt8], width: Int, height: Int) -> Float? {
        guard width >= 3, height >= 3, pixels.count >= width * height else { return nil }
        var sum: Double = 0
        var sumOfSquares: Double = 0
        var count = 0
        for y in 1..<(height - 1) {
            let row = y * width
            for x in 1..<(width - 1) {
                let index = row + x
                let centre = Double(pixels[index])
                let value = Double(pixels[index - width]) + Double(pixels[index + width])
                    + Double(pixels[index - 1]) + Double(pixels[index + 1]) - 4 * centre
                sum += value
                sumOfSquares += value * value
                count += 1
            }
        }
        guard count > 0 else { return nil }
        let mean = sum / Double(count)
        return Float(max(0, sumOfSquares / Double(count) - mean * mean))
    }
}
