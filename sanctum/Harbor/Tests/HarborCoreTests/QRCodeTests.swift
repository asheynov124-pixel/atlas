import XCTest
@testable import HarborCore

final class QRCodeTests: XCTestCase {
    func testCapacitiesAtLevelM() {
        let expected = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213]
        XCTAssertEqual((1...10).map(QRCode.byteCapacity), expected)
    }

    func testFormatAndVersionBits() {
        // ISO/IEC 18004 Table C.1: level M, mask 0 → 101010000010010.
        XCTAssertEqual(QRCode.formatBits(mask: 0), 0b101010000010010)
        XCTAssertEqual(QRCode.formatBits(mask: 5), 0b100000011001110)
        // Table D.1: version 7 → 000111110010010100.
        XCTAssertEqual(QRCode.versionBits(7), 0b000111110010010100)
        XCTAssertEqual(QRCode.versionBits(10), 0b001010010011010011)
    }

    func testReedSolomonKnownAnswer() {
        // The "HELLO WORLD" 1-M example (Thonky): data codewords → 10 EC codewords.
        let data: [UInt8] = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17]
        let ec = QRCode.reedSolomonRemainder(data, divisor: QRCode.reedSolomonDivisor(degree: 10))
        XCTAssertEqual(ec, [196, 35, 39, 119, 235, 215, 231, 226, 93, 23])
    }

    func testMatchesReferenceVersion1() throws {
        let qr = try QRCode.encode(text: QRReference.shortText, forcedMask: QRReference.shortMask)
        XCTAssertEqual(qr.version, QRReference.shortVersion)
        XCTAssertEqual(qr.rows, QRReference.shortRows)
    }

    func testMatchesReferenceVersion8() throws {
        let qr = try QRCode.encode(text: QRReference.pairingText, forcedMask: QRReference.pairingMask)
        XCTAssertEqual(qr.version, QRReference.pairingVersion)
        XCTAssertEqual(qr.rows.count, QRReference.pairingRows.count)
        for (index, (mine, reference)) in zip(qr.rows, QRReference.pairingRows).enumerated() {
            XCTAssertEqual(mine, reference, "row \(index)")
        }
    }

    func testAutomaticMaskIsTheLowestPenalty() throws {
        let chosen = try QRCode.encode(text: QRReference.pairingText)
        let penalties = try (0..<8).map { try QRCode.encode(text: QRReference.pairingText, forcedMask: $0).penaltyScore() }
        XCTAssertEqual(chosen.penaltyScore(), penalties.min())
        XCTAssertEqual(chosen.mask, penalties.firstIndex(of: penalties.min()!))
    }

    func testTooLong() {
        XCTAssertThrowsError(try QRCode.encode(bytes: [UInt8](repeating: 0x41, count: 214)))
        XCTAssertNoThrow(try QRCode.encode(bytes: [UInt8](repeating: 0x41, count: 213)))
    }

    func testTerminalRendering() throws {
        let qr = try QRCode.encode(text: "hi")
        let text = TerminalQR.render(qr, border: 2, ansi: false)
        let lines = text.split(separator: "\n", omittingEmptySubsequences: false).filter { !$0.isEmpty }
        // 21 modules + 2×2 border = 25 rows → 13 text lines of 25 columns.
        XCTAssertEqual(lines.count, 13)
        XCTAssertTrue(lines.allSatisfy { $0.count == 25 })
        XCTAssertEqual(lines.first.map(String.init), String(repeating: "\u{2588}", count: 25))
    }
}
