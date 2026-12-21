import Foundation

public struct PixelSize: Equatable, Sendable {
    public var width: Int
    public var height: Int

    public init(width: Int, height: Int) {
        self.width = width
        self.height = height
    }

    /// Each side rounded down to a multiple of 64 (never below 64), as Draw Things wants.
    public var roundedTo64: PixelSize {
        PixelSize(width: max(64, width / 64 * 64), height: max(64, height / 64 * 64))
    }
}

/// Reads pixel dimensions from JPEG (SOF segment) or PNG (IHDR) headers without decoding.
public enum ImageSize {
    public enum Format: Equatable, Sendable { case jpeg, png }

    public static func format(_ data: Data) -> Format? {
        let head = [UInt8](data.prefix(8))
        if head.count >= 3, head[0] == 0xFF, head[1] == 0xD8, head[2] == 0xFF { return .jpeg }
        if head == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] { return .png }
        return nil
    }

    public static func of(_ data: Data) -> PixelSize? {
        switch format(data) {
        case .jpeg: return jpeg([UInt8](data))
        case .png: return png([UInt8](data.prefix(32)))
        case nil: return nil
        }
    }

    static func jpeg(_ b: [UInt8]) -> PixelSize? {
        guard b.count > 4, b[0] == 0xFF, b[1] == 0xD8 else { return nil }
        var i = 2
        while i + 1 < b.count {
            guard b[i] == 0xFF else { return nil }
            var marker = b[i + 1]
            i += 2
            while marker == 0xFF, i < b.count {     // fill bytes
                marker = b[i]
                i += 1
            }
            if marker == 0x01 || marker == 0xD8 || (0xD0...0xD7).contains(marker) { continue }  // no length
            if marker == 0xD9 || marker == 0xDA { return nil }    // end of image / start of scan before a frame header
            guard i + 1 < b.count else { return nil }
            let length = Int(b[i]) << 8 | Int(b[i + 1])
            guard length >= 2 else { return nil }
            let isFrameHeader = (0xC0...0xCF).contains(marker) && marker != 0xC4 && marker != 0xC8 && marker != 0xCC
            if isFrameHeader {
                guard i + 6 < b.count, length >= 7 else { return nil }
                let height = Int(b[i + 3]) << 8 | Int(b[i + 4])
                let width = Int(b[i + 5]) << 8 | Int(b[i + 6])
                guard width > 0, height > 0 else { return nil }
                return PixelSize(width: width, height: height)
            }
            i += length
        }
        return nil
    }

    static func png(_ b: [UInt8]) -> PixelSize? {
        guard b.count >= 24, b[12] == 0x49, b[13] == 0x48, b[14] == 0x44, b[15] == 0x52 else { return nil }  // "IHDR"
        func u32(_ o: Int) -> Int { Int(b[o]) << 24 | Int(b[o + 1]) << 16 | Int(b[o + 2]) << 8 | Int(b[o + 3]) }
        let width = u32(16), height = u32(20)
        guard width > 0, height > 0 else { return nil }
        return PixelSize(width: width, height: height)
    }
}
