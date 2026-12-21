import Foundation
import ImageIO

/// What ImageIO tells us about a still image.
struct VaultImageInfo: Sendable {
    var pixelWidth: Int
    var pixelHeight: Int
    var captureDate: Date?
    var location: GeoPoint?
}

enum MediaMetadataReader {
    /// Orientation-corrected pixel size, EXIF DateTimeOriginal and GPS of the first image in `source`.
    static func imageInfo(from source: CGImageSource) -> VaultImageInfo {
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] ?? [:]
        var width = number(properties[kCGImagePropertyPixelWidth]).map { Int($0) } ?? 0
        var height = number(properties[kCGImagePropertyPixelHeight]).map { Int($0) } ?? 0
        // EXIF orientations 5–8 are rotated by 90°, so the displayed size is transposed.
        if let orientation = number(properties[kCGImagePropertyOrientation]).map({ Int($0) }), (5...8).contains(orientation) {
            swap(&width, &height)
        }
        return VaultImageInfo(pixelWidth: width, pixelHeight: height,
                         captureDate: captureDate(from: properties),
                         location: location(from: properties))
    }

    private static func captureDate(from properties: [CFString: Any]) -> Date? {
        if let exif = properties[kCGImagePropertyExifDictionary] as? [CFString: Any] {
            let offset = exif[kCGImagePropertyExifOffsetTimeOriginal] as? String
            if let original = exif[kCGImagePropertyExifDateTimeOriginal] as? String,
               let date = parseExifDate(original, offset: offset) {
                return date
            }
            if let digitized = exif[kCGImagePropertyExifDateTimeDigitized] as? String,
               let date = parseExifDate(digitized, offset: offset) {
                return date
            }
        }
        if let tiff = properties[kCGImagePropertyTIFFDictionary] as? [CFString: Any],
           let stamp = tiff[kCGImagePropertyTIFFDateTime] as? String {
            return parseExifDate(stamp, offset: nil)
        }
        return nil
    }

    private static func location(from properties: [CFString: Any]) -> GeoPoint? {
        guard let gps = properties[kCGImagePropertyGPSDictionary] as? [CFString: Any],
              var latitude = number(gps[kCGImagePropertyGPSLatitude]),
              var longitude = number(gps[kCGImagePropertyGPSLongitude]) else { return nil }
        if let ref = gps[kCGImagePropertyGPSLatitudeRef] as? String, ref.uppercased().hasPrefix("S") { latitude = -abs(latitude) }
        if let ref = gps[kCGImagePropertyGPSLongitudeRef] as? String, ref.uppercased().hasPrefix("W") { longitude = -abs(longitude) }
        return validPoint(latitude: latitude, longitude: longitude)
    }

    /// "yyyy:MM:dd HH:mm:ss", in the EXIF offset's time zone when present (e.g. "+02:00"), else the device's.
    static func parseExifDate(_ string: String, offset: String?) -> Date? {
        let trimmed = string.trimmingCharacters(in: CharacterSet.whitespacesAndNewlines.union(.controlCharacters))
        guard !trimmed.isEmpty else { return nil }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.timeZone = offset.flatMap(timeZone(fromOffset:)) ?? TimeZone.current
        for format in ["yyyy:MM:dd HH:mm:ss", "yyyy-MM-dd HH:mm:ss", "yyyy:MM:dd HH:mm"] {
            formatter.dateFormat = format
            if let date = formatter.date(from: trimmed) { return date }
        }
        return nil
    }

    static func timeZone(fromOffset offset: String) -> TimeZone? {
        let trimmed = offset.trimmingCharacters(in: CharacterSet.whitespacesAndNewlines.union(.controlCharacters))
        guard let sign = trimmed.first, sign == "+" || sign == "-" else { return nil }
        let parts = trimmed.dropFirst().split(separator: ":")
        guard let hours = parts.first.flatMap({ Int($0) }) else { return nil }
        let minutes = parts.count > 1 ? (Int(parts[1]) ?? 0) : 0
        let seconds = (hours * 3600 + minutes * 60) * (sign == "-" ? -1 : 1)
        return TimeZone(secondsFromGMT: seconds)
    }

    /// Parses the leading coordinates of an ISO 6709 string such as "+37.3318-122.0312+010.000/".
    static func parseISO6709(_ string: String) -> GeoPoint? {
        let characters = Array(string.trimmingCharacters(in: .whitespacesAndNewlines))
        guard let first = characters.first, first == "+" || first == "-" else { return nil }
        func nextSign(after index: Int) -> Int? {
            var i = index + 1
            while i < characters.count {
                let c = characters[i]
                if c == "+" || c == "-" || c == "/" { return i }
                i += 1
            }
            return nil
        }
        guard let lonStart = nextSign(after: 0), characters[lonStart] != "/" else { return nil }
        let lonEnd = nextSign(after: lonStart) ?? characters.count
        guard let latitude = Double(String(characters[0..<lonStart])),
              let longitude = Double(String(characters[lonStart..<lonEnd])) else { return nil }
        return validPoint(latitude: latitude, longitude: longitude)
    }

    private static func validPoint(latitude: Double, longitude: Double) -> GeoPoint? {
        guard latitude.isFinite, longitude.isFinite,
              (-90...90).contains(latitude), (-180...180).contains(longitude),
              !(latitude == 0 && longitude == 0) else { return nil }
        return GeoPoint(latitude: latitude, longitude: longitude)
    }

    private static func number(_ value: Any?) -> Double? {
        if let number = value as? NSNumber { return number.doubleValue }
        if let string = value as? String { return Double(string) }
        return nil
    }
}
