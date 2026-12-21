import Foundation
import UniformTypeIdentifiers
import ImageIO
import AVFoundation

/// Maps file types to vault media kinds.
enum ImportMediaClassifier {
    static func kind(for type: UTType) -> MediaKind? {
        if type.conforms(to: .gif) { return .gif }
        if type.conforms(to: .movie) || type.conforms(to: .video) { return .video }
        if type.conforms(to: .audio) { return .audio }
        if type.conforms(to: .image) { return .photo }
        return nil
    }

    /// Type from the file extension, falling back to the type the file system reports.
    static func type(forFileAt url: URL) -> UTType? {
        if !url.pathExtension.isEmpty, let type = UTType(filenameExtension: url.pathExtension),
           kind(for: type) != nil {
            return type
        }
        return (try? url.resourceValues(forKeys: [.contentTypeKey]))?.contentType
    }
}

/// Reads the capture date and GPS position embedded in a staged file (EXIF for images,
/// QuickTime creation date for videos). Used when there is no PHAsset to ask.
enum ImportCaptureInfoReader {
    struct Info: Sendable {
        var date: Date? = nil
        var location: GeoPoint? = nil
    }

    static func read(from url: URL, kind: MediaKind) async -> Info {
        switch kind {
        case .photo, .livePhoto, .gif:
            return imageInfo(at: url)
        case .video:
            return await videoInfo(at: url)
        case .audio:
            return Info()
        }
    }

    private static func imageInfo(at url: URL) -> Info {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [String: Any] else {
            return Info()
        }
        var info = Info()

        let exif = properties[kCGImagePropertyExifDictionary as String] as? [String: Any]
        let tiff = properties[kCGImagePropertyTIFFDictionary as String] as? [String: Any]
        let dateString = (exif?[kCGImagePropertyExifDateTimeOriginal as String] as? String)
            ?? (tiff?[kCGImagePropertyTIFFDateTime as String] as? String)
        if let dateString {
            info.date = parseExifDate(dateString)
        }

        if let gps = properties[kCGImagePropertyGPSDictionary as String] as? [String: Any],
           let latitude = (gps[kCGImagePropertyGPSLatitude as String] as? NSNumber)?.doubleValue,
           let longitude = (gps[kCGImagePropertyGPSLongitude as String] as? NSNumber)?.doubleValue {
            let latitudeRef = gps[kCGImagePropertyGPSLatitudeRef as String] as? String
            let longitudeRef = gps[kCGImagePropertyGPSLongitudeRef as String] as? String
            info.location = GeoPoint(
                latitude: latitudeRef == "S" ? -latitude : latitude,
                longitude: longitudeRef == "W" ? -longitude : longitude
            )
        }
        return info
    }

    private static func videoInfo(at url: URL) async -> Info {
        let asset = AVURLAsset(url: url)
        var info = Info()
        if let item = try? await asset.load(.creationDate) {
            info.date = try? await item.load(.dateValue)
        }
        return info
    }

    /// EXIF dates look like "2024:06:01 18:42:07" and carry no time zone; they are local time.
    private static func parseExifDate(_ string: String) -> Date? {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone.current
        formatter.dateFormat = "yyyy:MM:dd HH:mm:ss"
        return formatter.date(from: string)
    }
}
