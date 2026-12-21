import XCTest
import CryptoKit
@testable import Sanctum

final class CryptoTests: XCTestCase {
    private let chunkSize = 4096
    private var directory: URL!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("CryptoTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: directory)
    }

    // MARK: - Helpers

    private func newURL() -> URL { directory.appendingPathComponent(UUID().uuidString + ".snc") }

    private var fiveAndAHalfChunks: Int { chunkSize * 5 + chunkSize / 2 }

    /// Writes `data` through SNC1Writer in uneven pieces so buffering across chunk boundaries is exercised.
    private func writeBlob(_ data: Data, key: SymmetricKey, pieceSize: Int = 1000) throws -> URL {
        let url = newURL()
        let writer = try SNC1Writer(destination: url, key: key, chunkSize: chunkSize)
        var offset = 0
        while offset < data.count {
            let end = min(offset + pieceSize, data.count)
            try writer.append(data.subdata(in: offset..<end))
            offset = end
        }
        XCTAssertEqual(try writer.finish(), Int64(data.count))
        return url
    }

    private func recordRange(_ index: Int, totalPlaintext: Int) -> Range<Int> {
        let record = chunkSize + 16
        let start = 16 + index * record
        let chunkCount = max(1, (totalPlaintext + chunkSize - 1) / chunkSize)
        let isLast = index == chunkCount - 1
        let length = isLast ? (totalPlaintext - index * chunkSize) + 16 : record
        return start..<(start + length)
    }

    private func assertRejected(_ blob: Data, key: SymmetricKey,
                                file: StaticString = #filePath, line: UInt = #line) throws {
        let url = newURL()
        try blob.write(to: url)
        XCTAssertThrowsError(try SNC1Reader(source: url, key: key).readAll(), file: file, line: line)
        XCTAssertThrowsError(try SNC1.open(blob, key: key), file: file, line: line)
    }

    // MARK: - Round trips

    func testRoundTripAtChunkBoundaries() throws {
        let key = SymmetricKey(size: .bits256)
        for size in [0, 1, chunkSize, chunkSize + 1, fiveAndAHalfChunks] {
            let data = KeyDerivation.randomBytes(size)
            let url = try writeBlob(data, key: key)
            let reader = try SNC1Reader(source: url, key: key)
            XCTAssertEqual(reader.plaintextLength, Int64(size), "size \(size)")
            XCTAssertEqual(try reader.readAll(), data, "size \(size)")

            let chunkCount = max(1, (size + chunkSize - 1) / chunkSize)
            let fileSize = try FileManager.default.attributesOfItem(atPath: url.path)[.size] as? Int
            XCTAssertEqual(fileSize, 16 + size + chunkCount * 16, "size \(size)")
        }
    }

    func testSingleLargeAppendAndHeaderLayout() throws {
        let key = SymmetricKey(size: .bits256)
        let data = KeyDerivation.randomBytes(fiveAndAHalfChunks)
        let url = try writeBlob(data, key: key, pieceSize: data.count)
        XCTAssertEqual(try SNC1.decrypt(at: url, key: key), data)

        let header = [UInt8](try Data(contentsOf: url).prefix(16))
        XCTAssertEqual(Array(header[0..<4]), Array("SNC1".utf8))
        XCTAssertEqual(header[4], 1)
        XCTAssertEqual(header[5], 12)       // log2(4096)
        XCTAssertEqual(header[6], 0)
        XCTAssertEqual(header[7], 0)
    }

    func testDefaultChunkSizeFileRoundTrip() throws {
        let key = SymmetricKey(size: .bits256)
        let data = KeyDerivation.randomBytes((1 << 20) * 2 + 17)
        let plainURL = directory.appendingPathComponent("plain.bin")
        let encryptedURL = newURL()
        let decryptedURL = directory.appendingPathComponent("decrypted.bin")
        try data.write(to: plainURL)

        XCTAssertEqual(try SNC1.encryptFile(at: plainURL, to: encryptedURL, key: key), Int64(data.count))
        try SNC1.decryptFile(at: encryptedURL, to: decryptedURL, key: key)
        XCTAssertEqual(try Data(contentsOf: decryptedURL), data)

        let smallURL = newURL()
        try SNC1.encrypt(Data("hello".utf8), to: smallURL, key: key)
        XCTAssertEqual(try SNC1.decrypt(at: smallURL, key: key), Data("hello".utf8))
    }

    // MARK: - Random access

    func testRandomAccessAcrossChunkBoundaries() throws {
        let key = SymmetricKey(size: .bits256)
        let data = KeyDerivation.randomBytes(fiveAndAHalfChunks)
        let reader = try SNC1Reader(source: try writeBlob(data, key: key), key: key)
        let total = data.count

        let ranges: [(offset: Int, length: Int)] = [
            (0, 10), (chunkSize - 5, 10), (chunkSize, 1), (2 * chunkSize - 1, 2),
            (chunkSize - 1, 2 * chunkSize + 2), (5 * chunkSize - 3, 100), (total - 1, 10),
            (0, total), (17, total),
        ]
        for range in ranges {
            let end = min(range.offset + range.length, total)
            let expected = data.subdata(in: range.offset..<end)
            XCTAssertEqual(try reader.read(offset: Int64(range.offset), length: range.length), expected,
                           "offset \(range.offset) length \(range.length)")
        }
        XCTAssertEqual(try reader.read(offset: Int64(total), length: 10), Data())
        XCTAssertEqual(try reader.read(offset: Int64(total + 100), length: 5), Data())
        XCTAssertEqual(try reader.read(offset: 3, length: 0), Data())
        XCTAssertThrowsError(try reader.read(offset: -1, length: 4))
    }

    func testConcurrentReads() throws {
        let key = SymmetricKey(size: .bits256)
        let data = KeyDerivation.randomBytes(fiveAndAHalfChunks)
        let reader = try SNC1Reader(source: try writeBlob(data, key: key), key: key)
        let total = data.count
        let lock = NSLock()
        var failures = 0

        DispatchQueue.concurrentPerform(iterations: 200) { iteration in
            let offset = (iteration * 997) % total
            let length = 1 + (iteration * 1_301) % (2 * chunkSize)
            let end = min(offset + length, total)
            let matches = (try? reader.read(offset: Int64(offset), length: length)) == data.subdata(in: offset..<end)
            if !matches { lock.withLock { failures += 1 } }
        }
        XCTAssertEqual(failures, 0)
    }

    // MARK: - Tamper detection

    func testFlippedByteFailsAuthentication() throws {
        let key = SymmetricKey(size: .bits256)
        let size = fiveAndAHalfChunks
        let blob = try Data(contentsOf: try writeBlob(KeyDerivation.randomBytes(size), key: key))

        var flippedCiphertext = blob
        flippedCiphertext[recordRange(2, totalPlaintext: size).lowerBound + 100] ^= 0x01
        try assertRejected(flippedCiphertext, key: key)
        XCTAssertThrowsError(try SNC1.open(flippedCiphertext, key: key)) { error in
            XCTAssertEqual(error as? SanctumCryptoError, .authenticationFailed)
        }

        var flippedTag = blob
        flippedTag[recordRange(0, totalPlaintext: size).upperBound - 1] ^= 0x80
        try assertRejected(flippedTag, key: key)

        var flippedNoncePrefix = blob
        flippedNoncePrefix[10] ^= 0x01
        try assertRejected(flippedNoncePrefix, key: key)

        var badMagic = blob
        badMagic[0] = UInt8(ascii: "X")
        XCTAssertThrowsError(try SNC1.open(badMagic, key: key)) { error in
            XCTAssertEqual(error as? SanctumCryptoError, .badHeader)
        }

        var badVersion = blob
        badVersion[4] = 2
        XCTAssertThrowsError(try SNC1.open(badVersion, key: key)) { error in
            XCTAssertEqual(error as? SanctumCryptoError, .unsupportedVersion)
        }

        try assertRejected(blob, key: SymmetricKey(size: .bits256))   // wrong key
    }

    func testRemovingAWholeChunkFails() throws {
        let key = SymmetricKey(size: .bits256)
        let size = fiveAndAHalfChunks
        let blob = try Data(contentsOf: try writeBlob(KeyDerivation.randomBytes(size), key: key))

        var missingMiddle = blob
        missingMiddle.removeSubrange(recordRange(1, totalPlaintext: size))
        try assertRejected(missingMiddle, key: key)

        var truncatedBytes = blob
        truncatedBytes.removeLast(5)
        try assertRejected(truncatedBytes, key: key)

        try assertRejected(blob.prefix(10), key: key)
        try assertRejected(blob.prefix(20), key: key)
    }

    func testSwappedChunksFail() throws {
        let key = SymmetricKey(size: .bits256)
        let size = fiveAndAHalfChunks
        let blob = try Data(contentsOf: try writeBlob(KeyDerivation.randomBytes(size), key: key))
        let first = recordRange(1, totalPlaintext: size)
        let second = recordRange(2, totalPlaintext: size)

        var swapped = Data(blob[..<first.lowerBound])
        swapped.append(blob[second])
        swapped.append(blob[first])
        swapped.append(blob[second.upperBound...])
        XCTAssertEqual(swapped.count, blob.count)
        try assertRejected(swapped, key: key)
    }

    func testDroppingTheFinalChunkFails() throws {
        let key = SymmetricKey(size: .bits256)

        // Partial final chunk: the previous full chunk would wrongly become final.
        let size = fiveAndAHalfChunks
        let blob = try Data(contentsOf: try writeBlob(KeyDerivation.randomBytes(size), key: key))
        try assertRejected(blob.prefix(recordRange(5, totalPlaintext: size).lowerBound), key: key)

        // Exact multiple of the chunk size: drop the last full chunk.
        let exact = chunkSize * 4
        let exactBlob = try Data(contentsOf: try writeBlob(KeyDerivation.randomBytes(exact), key: key))
        try assertRejected(exactBlob.prefix(recordRange(3, totalPlaintext: exact).lowerBound), key: key)
    }

    // MARK: - In-memory seal / open

    func testSealOpen() throws {
        let key = SymmetricKey(size: .bits256)
        for size in [0, 1, 1 << 20, (1 << 20) + 5] {
            let data = KeyDerivation.randomBytes(size)
            let sealed = try SNC1.seal(data, key: key)
            XCTAssertEqual(try SNC1.open(sealed, key: key), data, "size \(size)")

            // The in-memory format is the file format.
            let url = newURL()
            try sealed.write(to: url)
            XCTAssertEqual(try SNC1.decrypt(at: url, key: key), data, "size \(size)")
        }
        let sealed = try SNC1.seal(Data("index".utf8), key: key)
        XCTAssertThrowsError(try SNC1.open(sealed, key: SymmetricKey(size: .bits256)))
        XCTAssertNotEqual(sealed, try SNC1.seal(Data("index".utf8), key: key))   // fresh nonce prefix each time
    }

    func testBlobKeysAreDistinctAndDeterministic() throws {
        let masterKey = MasterKey.generate()
        let item = UUID()
        func bytes(_ key: SymmetricKey) -> Data { key.withUnsafeBytes { Data($0) } }

        XCTAssertEqual(bytes(masterKey.blobKey(for: item, variant: .original)),
                       bytes(masterKey.blobKey(for: item, variant: .original)))
        XCTAssertNotEqual(bytes(masterKey.blobKey(for: item, variant: .original)),
                          bytes(masterKey.blobKey(for: item, variant: .thumbnail)))
        XCTAssertNotEqual(bytes(masterKey.blobKey(for: item, variant: .original)),
                          bytes(masterKey.blobKey(for: UUID(), variant: .original)))
        XCTAssertNotEqual(bytes(masterKey.indexKey), bytes(masterKey.key))

        let restored = try MasterKey(rawRepresentation: masterKey.rawRepresentation)
        XCTAssertEqual(bytes(restored.indexKey), bytes(masterKey.indexKey))
        XCTAssertThrowsError(try MasterKey(rawRepresentation: Data(count: 16)))
    }

    // MARK: - Recovery key

    func testRecoveryKeyRoundTrip() throws {
        for _ in 0..<50 {
            let key = RecoveryKey.generate()
            let display = key.displayString
            XCTAssertEqual(display.count, 34)   // 28 characters + 6 dashes
            XCTAssertEqual(display.split(separator: "-").count, 7)
            XCTAssertEqual(RecoveryKey(displayString: display), key)
            XCTAssertEqual(RecoveryKey(displayString: display.lowercased().replacingOccurrences(of: "-", with: " ")), key)
            XCTAssertEqual(RecoveryKey(displayString: display.replacingOccurrences(of: "-", with: "")), key)
        }
    }

    func testRecoveryKeyKnownEncoding() throws {
        let zeros = RecoveryKey(secret: Data(count: 16))
        XCTAssertEqual(zeros.displayString, "0000-0000-0000-0000-0000-0000-00VQ")

        let ones = RecoveryKey(secret: Data([0x08, 0x42, 0x10, 0x84, 0x21, 0x08, 0x42, 0x10,
                                             0x84, 0x21, 0x08, 0x42, 0x10, 0x84, 0x21, 0x08]))
        XCTAssertEqual(ones.displayString, "1111-1111-1111-1111-1111-1111-10Y6")

        let counting = RecoveryKey(secret: Data(0..<16))
        XCTAssertEqual(counting.displayString, "000G-40R4-0M30-E209-185G-R38E-1WPE")
    }

    func testRecoveryKeyLenientCharacters() throws {
        let zeros = RecoveryKey(secret: Data(count: 16))
        XCTAssertEqual(RecoveryKey(displayString: "oooo-OOOO-0o0O-0000-0000-0000-00vq"), zeros)

        let ones = RecoveryKey(secret: Data([0x08, 0x42, 0x10, 0x84, 0x21, 0x08, 0x42, 0x10,
                                             0x84, 0x21, 0x08, 0x42, 0x10, 0x84, 0x21, 0x08]))
        XCTAssertEqual(RecoveryKey(displayString: "IIII-llll-1iLl-1111-1111-1111-1OY6"), ones)
        XCTAssertEqual(RecoveryKey(displayString: "  iiiillll1111 1111 1111 1111 1oy6 "), ones)
    }

    func testRecoveryKeyRejectsBadInput() throws {
        let display = RecoveryKey(secret: Data(0..<16)).displayString   // 000G-40R4-0M30-E209-185G-R38E-1WPE
        XCTAssertNil(RecoveryKey(displayString: "Z" + String(display.dropFirst())))   // data char changed
        XCTAssertNil(RecoveryKey(displayString: String(display.dropLast()) + "Z"))    // checksum char changed
        XCTAssertNil(RecoveryKey(displayString: String(display.dropLast())))          // too short
        XCTAssertNil(RecoveryKey(displayString: display + "0"))                       // too long
        XCTAssertNil(RecoveryKey(displayString: "U" + String(display.dropFirst())))   // not in the alphabet
        XCTAssertNil(RecoveryKey(displayString: ""))
        // Last data character carries 2 padding bits that must be zero ("1" sets one of them).
        XCTAssertNil(RecoveryKey(displayString: "0000-0000-0000-0000-0000-0000-01VQ"))
    }

    func testRecoveryWrappingKeyIsStable() throws {
        let key = RecoveryKey.generate()
        let again = try XCTUnwrap(RecoveryKey(displayString: key.displayString))
        let a = key.wrappingKey.withUnsafeBytes { Data($0) }
        let b = again.wrappingKey.withUnsafeBytes { Data($0) }
        XCTAssertEqual(a, b)
        XCTAssertEqual(a.count, 32)
    }

    // MARK: - Key derivation

    func testPBKDF2KnownAnswer() throws {
        // RFC 7914 §11: PBKDF2-HMAC-SHA256, P = "passwd", S = "salt", c = 1, dkLen = 64.
        let key = try KeyDerivation.pbkdf2(password: "passwd", salt: Data("salt".utf8), iterations: 1, length: 64)
        let hex = key.withUnsafeBytes { Data($0) }.map { String(format: "%02x", $0) }.joined()
        XCTAssertEqual(hex, "55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc"
                          + "49ca9cccf179b645991664b39d77ef317c71b845b1e30bd509112041d3a19783")
        XCTAssertThrowsError(try KeyDerivation.pbkdf2(password: "x", salt: Data(), iterations: 0))
    }

    func testCalibrationAndRandomBytes() {
        XCTAssertGreaterThanOrEqual(KeyDerivation.calibratedIterations(targetSeconds: 0.01), 310_000)
        XCTAssertEqual(KeyDerivation.randomBytes(0).count, 0)
        XCTAssertEqual(KeyDerivation.randomBytes(32).count, 32)
        XCTAssertNotEqual(KeyDerivation.randomBytes(32), KeyDerivation.randomBytes(32))
    }

    // MARK: - Break-in photo sealing

    func testIntruderSealRoundTrip() throws {
        let recipient = Curve25519.KeyAgreement.PrivateKey()
        let jpeg = KeyDerivation.randomBytes(5000)
        let date = Date(timeIntervalSince1970: 1_800_000_000.25)
        let sealed = try IntruderSeal.seal(jpeg: jpeg, date: date, recipientPublicKey: recipient.publicKey.rawRepresentation)

        let opened = try IntruderSeal.open(sealed, privateKey: recipient)
        XCTAssertEqual(opened.jpeg, jpeg)
        XCTAssertEqual(opened.date.timeIntervalSince1970, date.timeIntervalSince1970, accuracy: 0.001)

        XCTAssertThrowsError(try IntruderSeal.open(sealed, privateKey: Curve25519.KeyAgreement.PrivateKey()))
        var tampered = sealed
        tampered[tampered.count - 1] ^= 0x01
        XCTAssertThrowsError(try IntruderSeal.open(tampered, privateKey: recipient))
    }
}
