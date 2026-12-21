import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

/// CoreGraphics / ImageIO helpers for previews and thumbnails. Thread-safe (no shared state).
enum VaultImageEncoding {
    static let jpegQuality: CGFloat = 0.82

    /// Options for `CGImageSourceCreateThumbnailAtIndex`: always decode, honour EXIF orientation, cap the long edge.
    static func thumbnailOptions(maxPixelSize: Int) -> CFDictionary {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelSize
        ]
        return options as CFDictionary
    }

    static func jpegData(from image: CGImage, quality: CGFloat = jpegQuality) -> Data? {
        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(output as CFMutableData,
                                                                 UTType.jpeg.identifier as CFString, 1, nil) else {
            return nil
        }
        let properties: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: quality]
        CGImageDestinationAddImage(destination, image, properties as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return output as Data
    }

    /// Returns `image` itself when it already fits.
    static func downscaled(_ image: CGImage, maxPixelSize: Int) -> CGImage? {
        let longest = max(image.width, image.height)
        guard longest > 0, maxPixelSize > 0 else { return nil }
        guard longest > maxPixelSize else { return image }
        let scale = Double(maxPixelSize) / Double(longest)
        let width = max(1, Int((Double(image.width) * scale).rounded()))
        let height = max(1, Int((Double(image.height) * scale).rounded()))
        return render(image, width: width, height: height)
    }

    /// Average colour as "#RRGGBB" (the image squeezed down to a few pixels, then averaged).
    static func averageColorHex(of image: CGImage) -> String? {
        let side = 4
        guard let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        var pixels = [UInt8](repeating: 0, count: side * side * 4)
        let drawn: Bool = pixels.withUnsafeMutableBytes { buffer -> Bool in
            guard let base = buffer.baseAddress,
                  let context = CGContext(data: base, width: side, height: side, bitsPerComponent: 8,
                                          bytesPerRow: side * 4, space: space,
                                          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
                return false
            }
            context.interpolationQuality = .medium
            context.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
            return true
        }
        guard drawn else { return nil }
        var red = 0, green = 0, blue = 0
        for pixel in 0..<(side * side) {
            red += Int(pixels[pixel * 4])
            green += Int(pixels[pixel * 4 + 1])
            blue += Int(pixels[pixel * 4 + 2])
        }
        let count = side * side
        return String(format: "#%02X%02X%02X", red / count, green / count, blue / count)
    }

    private static func render(_ image: CGImage, width: Int, height: Int) -> CGImage? {
        var spaces: [CGColorSpace] = []
        if let own = image.colorSpace, own.model == .rgb { spaces.append(own) }
        if let srgb = CGColorSpace(name: CGColorSpace.sRGB) { spaces.append(srgb) }
        spaces.append(CGColorSpaceCreateDeviceRGB())
        for space in spaces {
            guard let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                                          bytesPerRow: 0, space: space,
                                          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { continue }
            context.interpolationQuality = .high
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            if let result = context.makeImage() { return result }
        }
        return nil
    }
}
