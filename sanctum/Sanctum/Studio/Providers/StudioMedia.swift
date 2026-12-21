// Media helpers shared by providers: file-type sniffing, base64, and preparing input photos.
// Input photos are always re-encoded before they leave the phone, which bakes in the EXIF
// orientation and drops all metadata (GPS location, camera serials, capture dates).

import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

enum StudioMedia {
    // MARK: - Types

    /// Recognises PNG, JPEG, GIF, WebP, HEIC, MP4, QuickTime, MP3 and WAV from magic bytes.
    static func sniffType(_ data: Data) -> UTType? {
        let bytes = [UInt8](data.prefix(16))
        guard bytes.count >= 4 else { return nil }
        func ascii(_ range: Range<Int>) -> String {
            guard range.upperBound <= bytes.count else { return "" }
            return String(decoding: bytes[range], as: UTF8.self)
        }

        if bytes.starts(with: [0x89, 0x50, 0x4E, 0x47]) { return .png }
        if bytes.starts(with: [0xFF, 0xD8, 0xFF]) { return .jpeg }
        if ascii(0..<4) == "GIF8" { return .gif }
        if ascii(0..<4) == "RIFF" {
            switch ascii(8..<12) {
            case "WEBP": return .webP
            case "WAVE": return .wav
            default: return nil
            }
        }
        if ascii(4..<8) == "ftyp" {
            let brand = ascii(8..<12)
            if ["heic", "heix", "hevc", "heim", "heis", "mif1", "msf1"].contains(brand) { return .heic }
            if brand == "qt  " { return .quickTimeMovie }
            return .mpeg4Movie
        }
        if ascii(0..<3) == "ID3" { return .mp3 }
        if bytes[0] == 0xFF, bytes[1] & 0xE0 == 0xE0 { return .mp3 }
        return nil
    }

    /// Best type for downloaded bytes: magic bytes first, then the declared MIME type, then `fallback`.
    static func type(of data: Data, mimeType: String?, fallback: UTType) -> UTType {
        if let sniffed = sniffType(data) { return sniffed }
        if let mime = mimeType?.split(separator: ";").first.map({ String($0).trimmingCharacters(in: .whitespaces) }),
           let declared = UTType(mimeType: mime) {
            return declared
        }
        return fallback
    }

    static func mimeType(of data: Data) -> String {
        mimeType(for: sniffType(data) ?? .jpeg)
    }

    static func mimeType(for type: UTType) -> String {
        type.preferredMIMEType ?? "application/octet-stream"
    }

    static func fileExtension(for type: UTType) -> String {
        type.preferredFilenameExtension ?? "bin"
    }

    // MARK: - Base64

    /// Accepts plain base64 or a `data:...;base64,` URI.
    static func decodeBase64(_ text: String) -> Data? {
        var payload = Substring(text)
        if payload.hasPrefix("data:"), let comma = payload.firstIndex(of: ",") {
            payload = payload[payload.index(after: comma)...]
        }
        return Data(base64Encoded: String(payload), options: .ignoreUnknownCharacters)
    }

    static func dataURI(_ data: Data) -> String {
        "data:\(mimeType(of: data));base64,\(data.base64EncodedString())"
    }

    // MARK: - Outputs

    static func imageOutput(_ data: Data, mimeType: String? = nil, seed: Int? = nil, revisedPrompt: String? = nil) -> StudioOutput {
        let type = Self.type(of: data, mimeType: mimeType, fallback: .png)
        let kind: MediaKind = type.conforms(to: .gif) ? .gif : .photo
        return StudioOutput(data: data, uti: type, kind: kind, revisedPrompt: revisedPrompt, seed: seed)
    }

    static func videoOutput(_ data: Data, mimeType: String? = nil, seed: Int? = nil) -> StudioOutput {
        StudioOutput(data: data, uti: type(of: data, mimeType: mimeType, fallback: .mpeg4Movie), kind: .video, seed: seed)
    }

    static func audioOutput(_ data: Data, mimeType: String? = nil, seed: Int? = nil) -> StudioOutput {
        StudioOutput(data: data, uti: type(of: data, mimeType: mimeType, fallback: .mp3), kind: .audio, seed: seed)
    }

    // MARK: - Preparing input photos

    /// Pixel size after EXIF orientation is applied.
    static func orientedPixelSize(_ data: Data) -> (width: Int, height: Int)? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = StudioJSON.int(properties[kCGImagePropertyPixelWidth]),
              let height = StudioJSON.int(properties[kCGImagePropertyPixelHeight]),
              width > 0, height > 0 else { return nil }
        let orientation = StudioJSON.int(properties[kCGImagePropertyOrientation]) ?? 1
        // Orientations 5...8 rotate by 90°.
        return orientation >= 5 ? (height, width) : (width, height)
    }

    /// Upright, metadata-free JPEG (or PNG when the image has transparency) with the long edge
    /// at most `maxPixel`. Returns the input unchanged only if it can't be decoded at all.
    static func preparedImage(_ data: Data, maxPixel: Int = 2048) -> Data {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return data }
        let longEdge = orientedPixelSize(data).map { max($0.width, $0.height) } ?? maxPixel
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: min(maxPixel, longEdge),
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return data }
        let type: UTType = hasAlpha(image) ? .png : .jpeg
        return encode(image, as: type) ?? data
    }

    /// Scales and centre-crops to exactly `width`×`height` (aspect fill) and returns PNG bytes.
    static func filledImage(_ data: Data, width: Int, height: Int) -> Data? {
        guard width > 0, height > 0,
              let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let longEdge = orientedPixelSize(data).map { max($0.width, $0.height) } ?? max(width, height)
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: longEdge,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              image.width > 0, image.height > 0,
              let colorSpace = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(
                  data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                  space: colorSpace, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
              ) else { return nil }

        let scale = max(Double(width) / Double(image.width), Double(height) / Double(image.height))
        let drawWidth = Double(image.width) * scale
        let drawHeight = Double(image.height) * scale
        let rect = CGRect(
            x: (Double(width) - drawWidth) / 2,
            y: (Double(height) - drawHeight) / 2,
            width: drawWidth,
            height: drawHeight
        )
        context.interpolationQuality = .high
        context.draw(image, in: rect)
        guard let filled = context.makeImage() else { return nil }
        return encode(filled, as: .png)
    }

    static func encode(_ image: CGImage, as type: UTType, quality: Double = 0.92) -> Data? {
        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(output as CFMutableData, type.identifier as CFString, 1, nil) else {
            return nil
        }
        let properties: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: quality]
        CGImageDestinationAddImage(destination, image, properties as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return output as Data
    }

    private static func hasAlpha(_ image: CGImage) -> Bool {
        switch image.alphaInfo {
        case .none, .noneSkipFirst, .noneSkipLast: return false
        default: return true
        }
    }
}
