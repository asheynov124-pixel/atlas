import Foundation

/// A small QR code encoder: byte mode, error correction level M, versions 1–10 (up to 213 bytes),
/// which is plenty for a pairing line. Follows ISO/IEC 18004; structure after Project Nayuki's
/// reference encoder. Coordinates are (x = column, y = row); `true` = dark module.
public struct QRCode: Equatable, Sendable {
    public enum EncodeError: Error, Equatable { case dataTooLong }

    public let version: Int
    public let mask: Int
    public var size: Int { version * 4 + 17 }
    private var modules: [[Bool]]
    private var isFunction: [[Bool]]

    public func isDark(x: Int, y: Int) -> Bool {
        guard x >= 0, y >= 0, x < size, y < size else { return false }
        return modules[y][x]
    }

    /// Rows as strings of "#" (dark) and "." (light), for tests and debugging.
    public var rows: [String] {
        modules.map { row in String(row.map { $0 ? "#" : "." }) }
    }

    // MARK: Tables (level M)

    /// (error-correction codewords per block, [(block count, data codewords per block)])
    static let blockTable: [(ec: Int, groups: [(count: Int, data: Int)])] = [
        (0, []),
        (10, [(1, 16)]), (16, [(1, 28)]), (26, [(1, 44)]), (18, [(2, 32)]), (24, [(2, 43)]),
        (16, [(4, 27)]), (18, [(4, 31)]), (22, [(2, 38), (2, 39)]), (22, [(3, 36), (2, 37)]),
        (26, [(4, 43), (1, 44)]),
    ]

    static let alignmentPositions: [[Int]] = [
        [], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
    ]

    public static let maxVersion = 10

    static func dataCodewords(_ version: Int) -> Int {
        blockTable[version].groups.reduce(0) { $0 + $1.count * $1.data }
    }

    static func characterCountBits(_ version: Int) -> Int { version <= 9 ? 8 : 16 }

    /// The largest byte payload that fits `version` at level M.
    public static func byteCapacity(_ version: Int) -> Int {
        (dataCodewords(version) * 8 - 4 - characterCountBits(version)) / 8
    }

    // MARK: Encoding

    public static func encode(text: String, forcedMask: Int? = nil) throws -> QRCode {
        try encode(bytes: Array(text.utf8), forcedMask: forcedMask)
    }

    public static func encode(bytes: [UInt8], minVersion: Int = 1, forcedMask: Int? = nil) throws -> QRCode {
        guard let version = (max(1, minVersion)...maxVersion).first(where: { bytes.count <= byteCapacity($0) }) else {
            throw EncodeError.dataTooLong
        }
        let capacityBits = dataCodewords(version) * 8
        var bits: [Bool] = []
        bits.reserveCapacity(capacityBits)
        func append(_ value: Int, _ count: Int) {
            for i in stride(from: count - 1, through: 0, by: -1) { bits.append((value >> i) & 1 == 1) }
        }
        append(0b0100, 4)                                   // byte mode
        append(bytes.count, characterCountBits(version))
        for byte in bytes { append(Int(byte), 8) }
        append(0, min(4, capacityBits - bits.count))        // terminator
        append(0, (8 - bits.count % 8) % 8)                 // byte align
        var pad = 0xEC
        while bits.count < capacityBits {
            append(pad, 8)
            pad = pad == 0xEC ? 0x11 : 0xEC
        }
        var data: [UInt8] = []
        data.reserveCapacity(capacityBits / 8)
        for i in stride(from: 0, to: bits.count, by: 8) {
            var byte: UInt8 = 0
            for j in 0..<8 where bits[i + j] { byte |= 1 << (7 - j) }
            data.append(byte)
        }

        let codewords = addErrorCorrectionAndInterleave(data, version: version)
        var qr = QRCode(version: version)
        qr.drawFunctionPatterns()
        qr.drawCodewords(codewords)

        var chosen = forcedMask ?? 0
        if forcedMask == nil {
            var best = Int.max
            for candidate in 0..<8 {
                var trial = qr
                trial.applyMask(candidate)
                trial.drawFormatBits(candidate)
                let score = trial.penaltyScore()
                if score < best {
                    best = score
                    chosen = candidate
                }
            }
        }
        qr.applyMask(chosen)
        qr.drawFormatBits(chosen)
        return QRCode(version: version, mask: chosen, modules: qr.modules, isFunction: qr.isFunction)
    }

    private init(version: Int) {
        self.version = version
        self.mask = 0
        let size = version * 4 + 17
        modules = Array(repeating: Array(repeating: false, count: size), count: size)
        isFunction = modules
    }

    private init(version: Int, mask: Int, modules: [[Bool]], isFunction: [[Bool]]) {
        self.version = version
        self.mask = mask
        self.modules = modules
        self.isFunction = isFunction
    }

    // MARK: Error correction

    static func addErrorCorrectionAndInterleave(_ data: [UInt8], version: Int) -> [UInt8] {
        let entry = blockTable[version]
        let divisor = reedSolomonDivisor(degree: entry.ec)
        var dataBlocks: [[UInt8]] = []
        var ecBlocks: [[UInt8]] = []
        var offset = 0
        for group in entry.groups {
            for _ in 0..<group.count {
                let block = Array(data[offset..<(offset + group.data)])
                offset += group.data
                dataBlocks.append(block)
                ecBlocks.append(reedSolomonRemainder(block, divisor: divisor))
            }
        }
        var result: [UInt8] = []
        let longest = dataBlocks.map(\.count).max() ?? 0
        for i in 0..<longest {
            for block in dataBlocks where i < block.count { result.append(block[i]) }
        }
        for i in 0..<entry.ec {
            for block in ecBlocks { result.append(block[i]) }
        }
        return result
    }

    static func gfMultiply(_ x: UInt8, _ y: UInt8) -> UInt8 {
        var z = 0
        for i in stride(from: 7, through: 0, by: -1) {
            z = (z << 1) ^ ((z >> 7) * 0x11D)
            z ^= ((Int(y) >> i) & 1) * Int(x)
        }
        return UInt8(z & 0xFF)
    }

    static func reedSolomonDivisor(degree: Int) -> [UInt8] {
        var result = [UInt8](repeating: 0, count: degree)
        result[degree - 1] = 1
        var root: UInt8 = 1
        for _ in 0..<degree {
            for j in 0..<degree {
                result[j] = gfMultiply(result[j], root)
                if j + 1 < degree { result[j] ^= result[j + 1] }
            }
            root = gfMultiply(root, 0x02)
        }
        return result
    }

    static func reedSolomonRemainder(_ data: [UInt8], divisor: [UInt8]) -> [UInt8] {
        var result = [UInt8](repeating: 0, count: divisor.count)
        for byte in data {
            let factor = byte ^ result.removeFirst()
            result.append(0)
            for i in 0..<divisor.count { result[i] ^= gfMultiply(divisor[i], factor) }
        }
        return result
    }

    // MARK: Function patterns

    private mutating func setFunction(_ x: Int, _ y: Int, _ dark: Bool) {
        modules[y][x] = dark
        isFunction[y][x] = true
    }

    private mutating func drawFunctionPatterns() {
        for i in 0..<size {
            setFunction(6, i, i % 2 == 0)
            setFunction(i, 6, i % 2 == 0)
        }
        drawFinder(3, 3)
        drawFinder(size - 4, 3)
        drawFinder(3, size - 4)

        let positions = QRCode.alignmentPositions[version]
        let count = positions.count
        for i in 0..<count {
            for j in 0..<count {
                if (i == 0 && j == 0) || (i == 0 && j == count - 1) || (i == count - 1 && j == 0) { continue }
                drawAlignment(positions[i], positions[j])
            }
        }
        drawFormatBits(0)   // reserve the area; redrawn after masking
        drawVersion()
    }

    private mutating func drawFinder(_ x: Int, _ y: Int) {
        for dy in -4...4 {
            for dx in -4...4 {
                let distance = max(abs(dx), abs(dy))
                let xx = x + dx, yy = y + dy
                if xx >= 0, xx < size, yy >= 0, yy < size {
                    setFunction(xx, yy, distance != 2 && distance != 4)
                }
            }
        }
    }

    private mutating func drawAlignment(_ x: Int, _ y: Int) {
        for dy in -2...2 {
            for dx in -2...2 {
                setFunction(x + dx, y + dy, max(abs(dx), abs(dy)) != 1)
            }
        }
    }

    /// The 15 format bits for level M (format indicator 00) and `mask`.
    static func formatBits(mask: Int) -> Int {
        let data = (0 << 3) | mask
        var remainder = data
        for _ in 0..<10 { remainder = (remainder << 1) ^ ((remainder >> 9) * 0x537) }
        return ((data << 10) | remainder) ^ 0x5412
    }

    private mutating func drawFormatBits(_ mask: Int) {
        let bits = QRCode.formatBits(mask: mask)
        func bit(_ i: Int) -> Bool { (bits >> i) & 1 == 1 }
        for i in 0...5 { setFunction(8, i, bit(i)) }
        setFunction(8, 7, bit(6))
        setFunction(8, 8, bit(7))
        setFunction(7, 8, bit(8))
        for i in 9..<15 { setFunction(14 - i, 8, bit(i)) }
        for i in 0..<8 { setFunction(size - 1 - i, 8, bit(i)) }
        for i in 8..<15 { setFunction(8, size - 15 + i, bit(i)) }
        setFunction(8, size - 8, true)   // the dark module
    }

    static func versionBits(_ version: Int) -> Int {
        var remainder = version
        for _ in 0..<12 { remainder = (remainder << 1) ^ ((remainder >> 11) * 0x1F25) }
        return (version << 12) | remainder
    }

    private mutating func drawVersion() {
        guard version >= 7 else { return }
        let bits = QRCode.versionBits(version)
        for i in 0..<18 {
            let dark = (bits >> i) & 1 == 1
            let a = size - 11 + i % 3, b = i / 3
            setFunction(a, b, dark)
            setFunction(b, a, dark)
        }
    }

    // MARK: Data placement and masking

    private mutating func drawCodewords(_ codewords: [UInt8]) {
        var bitIndex = 0
        let totalBits = codewords.count * 8
        var right = size - 1
        while right >= 1 {
            if right == 6 { right = 5 }
            for vertical in 0..<size {
                for j in 0..<2 {
                    let x = right - j
                    let upward = ((right + 1) & 2) == 0
                    let y = upward ? size - 1 - vertical : vertical
                    if !isFunction[y][x] && bitIndex < totalBits {
                        modules[y][x] = (codewords[bitIndex >> 3] >> (7 - UInt8(bitIndex & 7))) & 1 == 1
                        bitIndex += 1
                    }
                    // Remainder bits (versions 2–6) stay light.
                }
            }
            right -= 2
        }
    }

    static func maskBit(_ mask: Int, x: Int, y: Int) -> Bool {
        switch mask {
        case 0: return (x + y) % 2 == 0
        case 1: return y % 2 == 0
        case 2: return x % 3 == 0
        case 3: return (x + y) % 3 == 0
        case 4: return (x / 3 + y / 2) % 2 == 0
        case 5: return x * y % 2 + x * y % 3 == 0
        case 6: return (x * y % 2 + x * y % 3) % 2 == 0
        default: return ((x + y) % 2 + x * y % 3) % 2 == 0
        }
    }

    private mutating func applyMask(_ mask: Int) {
        for y in 0..<size {
            for x in 0..<size where !isFunction[y][x] && QRCode.maskBit(mask, x: x, y: y) {
                modules[y][x].toggle()
            }
        }
    }

    /// The four penalty rules of ISO/IEC 18004 §8.8.2.
    func penaltyScore() -> Int {
        var score = 0
        let n = size
        func line(_ i: Int, _ horizontal: Bool) -> [Bool] {
            horizontal ? modules[i] : (0..<n).map { modules[$0][i] }
        }
        let finderLike: [Bool] = [true, false, true, true, true, false, true, false, false, false, false]
        let finderLikeReversed = Array(finderLike.reversed())
        for horizontal in [true, false] {
            for i in 0..<n {
                let cells = line(i, horizontal)
                var run = 1
                for k in 1..<n {
                    if cells[k] == cells[k - 1] {
                        run += 1
                    } else {
                        if run >= 5 { score += 3 + (run - 5) }
                        run = 1
                    }
                }
                if run >= 5 { score += 3 + (run - 5) }
                if n >= 11 {
                    for k in 0...(n - 11) {
                        let window = Array(cells[k..<(k + 11)])
                        if window == finderLike || window == finderLikeReversed { score += 40 }
                    }
                }
            }
        }
        for y in 0..<(n - 1) {
            for x in 0..<(n - 1) {
                let c = modules[y][x]
                if c == modules[y][x + 1] && c == modules[y + 1][x] && c == modules[y + 1][x + 1] { score += 3 }
            }
        }
        let dark = modules.reduce(0) { $0 + $1.filter { $0 }.count }
        let total = n * n
        let deviation = abs(dark * 100 / total - 50)
        score += (deviation / 5) * 10
        return score
    }
}
