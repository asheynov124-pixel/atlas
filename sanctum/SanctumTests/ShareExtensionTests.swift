// Unit tests for the share extension's pure logic. ShareItemClassifier.swift is compiled into this
// test bundle directly (see docs/integration/INTEGRATION-share-extension.md, step 5); InboxSeal comes from the app.

import XCTest
import CryptoKit
import UniformTypeIdentifiers
@testable import Sanctum

final class ShareItemClassifierTests: XCTestCase {

    func testPrefersOriginalHEICOverJPEG() {
        let choice = ShareItemClassifier.choose(registeredTypeIdentifiers: ["public.heic", "public.jpeg"])
        XCTAssertEqual(choice, ShareItemChoice(typeIdentifier: "public.heic", kind: "photo"))
    }

    func testJPEGBeforeOtherImageTypes() {
        let choice = ShareItemClassifier.choose(registeredTypeIdentifiers: ["public.tiff", "public.jpeg"])
        XCTAssertEqual(choice, ShareItemChoice(typeIdentifier: "public.jpeg", kind: "photo"))
    }

    func testFallsBackToAnyImage() {
        let choice = ShareItemClassifier.choose(registeredTypeIdentifiers: ["public.tiff"])
        XCTAssertEqual(choice, ShareItemChoice(typeIdentifier: "public.tiff", kind: "photo"))
    }

    func testGIFKeepsAnimation() {
        let choice = ShareItemClassifier.choose(registeredTypeIdentifiers: ["com.compuserve.gif", "public.png"])
        XCTAssertEqual(choice, ShareItemChoice(typeIdentifier: "com.compuserve.gif", kind: "gif"))
    }

    func testMovieWhenMovieLeads() {
        let choice = ShareItemClassifier.choose(registeredTypeIdentifiers: ["com.apple.quicktime-movie", "public.jpeg"])
        XCTAssertEqual(choice, ShareItemChoice(typeIdentifier: "com.apple.quicktime-movie", kind: "video"))
    }

    func testStillWhenImageLeads() {
        // A Live Photo offers its still first; the vault keeps the still.
        let choice = ShareItemClassifier.choose(registeredTypeIdentifiers: ["public.heic", "com.apple.quicktime-movie"])
        XCTAssertEqual(choice?.kind, "photo")
    }

    func testAudio() {
        let choice = ShareItemClassifier.choose(registeredTypeIdentifiers: ["com.apple.m4a-audio"])
        XCTAssertEqual(choice?.kind, "audio")
    }

    func testGenericFileIsDecidedLater() {
        let choice = ShareItemClassifier.choose(registeredTypeIdentifiers: ["com.adobe.pdf"])
        XCTAssertEqual(choice, ShareItemChoice(typeIdentifier: "com.adobe.pdf", kind: nil))
        let urlOnly = ShareItemClassifier.choose(registeredTypeIdentifiers: ["public.file-url"])
        XCTAssertEqual(urlOnly, ShareItemChoice(typeIdentifier: UTType.data.identifier, kind: nil))
    }

    func testPlainTextIsNotKept() {
        XCTAssertNil(ShareItemClassifier.choose(registeredTypeIdentifiers: ["public.plain-text"]))
        XCTAssertNil(ShareItemClassifier.choose(registeredTypeIdentifiers: []))
    }

    func testClassifyByExtension() {
        XCTAssertEqual(ShareItemClassifier.classify(fileExtension: "mov")?.kind, "video")
        XCTAssertEqual(ShareItemClassifier.classify(fileExtension: "JPG")?.kind, "photo")
        XCTAssertEqual(ShareItemClassifier.classify(fileExtension: "gif")?.kind, "gif")
        XCTAssertEqual(ShareItemClassifier.classify(fileExtension: "m4a")?.kind, "audio")
        XCTAssertNil(ShareItemClassifier.classify(fileExtension: "pdf"))
        XCTAssertNil(ShareItemClassifier.classify(fileExtension: ""))
    }

    func testVideoSizeLimit() {
        let mb: Int64 = 1024 * 1024
        XCTAssertEqual(ShareItemClassifier.verdict(kind: "video", byteSize: 399 * mb, availableMemory: 0), .ok)
        XCTAssertEqual(ShareItemClassifier.verdict(kind: "video", byteSize: 401 * mb, availableMemory: 0), .tooLarge)
        XCTAssertEqual(ShareItemClassifier.verdict(kind: "photo", byteSize: 513 * mb, availableMemory: 0), .tooLarge)
    }

    func testMemoryBudget() {
        let mb: Int64 = 1024 * 1024
        let available = Int(100 * mb)
        XCTAssertEqual(ShareItemClassifier.verdict(kind: "photo", byteSize: 20 * mb, availableMemory: available), .ok)
        XCTAssertEqual(ShareItemClassifier.verdict(kind: "video", byteSize: 60 * mb, availableMemory: available), .tooLarge)
    }

    func testFilename() {
        XCTAssertEqual(ShareItemClassifier.filename(suggestedName: "IMG_0042", loadedName: "x.HEIC", uti: "public.heic"), "IMG_0042.HEIC")
        XCTAssertEqual(ShareItemClassifier.filename(suggestedName: "Trip.mov", loadedName: "tmp.mov", uti: "com.apple.quicktime-movie"), "Trip.mov")
        XCTAssertEqual(ShareItemClassifier.filename(suggestedName: nil, loadedName: "song.m4a", uti: "com.apple.m4a-audio"), "song.m4a")
        XCTAssertNil(ShareItemClassifier.filename(suggestedName: "  ", loadedName: "", uti: "public.data"))
    }

    func testSummary() {
        XCTAssertEqual(ShareItemClassifier.summary(kinds: ["photo", "gif", "video"]), "2 photos · 1 video")
        XCTAssertEqual(ShareItemClassifier.summary(kinds: [nil]), "1 file")
        XCTAssertEqual(ShareItemClassifier.summary(kinds: []), "Nothing selected")
    }
}

/// What a shared copy leaves out, and what the finished card says.
final class ShareCopyTests: XCTestCase {
    private func leftOut(_ types: [String]) -> ShareLeftOut? {
        ShareItemClassifier.leftOut(registeredTypeIdentifiers: types,
                                    choice: ShareItemClassifier.choose(registeredTypeIdentifiers: types))
    }

    func testLivePhotoIsSealedWithoutOnePart() {
        XCTAssertEqual(leftOut(["public.heic", "com.apple.quicktime-movie"]), .motion)
        XCTAssertEqual(leftOut(["com.apple.live-photo", "public.heic"]), .motion)
        XCTAssertEqual(leftOut(["com.apple.quicktime-movie", "public.jpeg"]), .still)
        XCTAssertEqual(leftOut(["com.apple.live-photo", "com.apple.quicktime-movie"]), .still)
    }

    func testRAWBesideAnotherPictureIsLeftOut() {
        XCTAssertEqual(leftOut(["public.jpeg", "com.adobe.raw-image"]), .raw)
    }

    func testSingleFilesLeaveNothingOut() {
        XCTAssertNil(leftOut(["public.heic", "public.jpeg"]))
        XCTAssertNil(leftOut(["com.apple.quicktime-movie"]))
        XCTAssertNil(leftOut(["com.compuserve.gif", "public.mpeg-4"]))
        XCTAssertNil(leftOut(["com.apple.m4a-audio"]))
        XCTAssertNil(leftOut([]))
    }

    func testLivePhotoWithoutAnyFileIsNotTaken() {
        XCTAssertNil(ShareItemClassifier.choose(registeredTypeIdentifiers: ["com.apple.live-photo"]))
        XCTAssertEqual(ShareItemClassifier.choose(registeredTypeIdentifiers: ["com.apple.live-photo", "com.apple.quicktime-movie"]),
                       ShareItemChoice(typeIdentifier: "com.apple.quicktime-movie", kind: "video"))
    }

    func testCardNeverSuggestsDeletingOrPromisesWhereItAppears() {
        var tally = ShareTally(sealed: 3, tooLarge: 1, unsupported: 1, unreadable: 1, failed: 1)
        for part in [ShareLeftOut.motion, .still, .raw] { tally.countLeftOut(part) }
        let words = ([ShareCopy.finishedTitle(tally)] + ShareCopy.notes(tally).map(\.text)).joined(separator: " ").lowercased()
        for phrase in ["delete", "unlock", "appear"] {
            XCTAssertFalse(words.contains(phrase), phrase)
        }
        XCTAssertTrue(words.contains("the originals stay where they were"))
    }

    func testCardNamesWhatIsMissing() {
        var tally = ShareTally(sealed: 1)
        tally.countLeftOut(.motion)
        XCTAssertTrue(ShareCopy.notes(tally).contains { $0.tone == .incomplete && $0.text.contains("motion") })

        let unreadable = ShareTally(unreadable: 1)
        XCTAssertEqual(ShareCopy.finishedTitle(unreadable), "Nothing was sealed")
        XCTAssertEqual(ShareCopy.notes(unreadable).map(\.tone), [.problem])
        XCTAssertTrue(ShareCopy.notes(unreadable)[0].text.contains("Keep the original"))
    }
}

/// What the extension writes must open in the app with the slot's inbox private key.
final class ShareDropRoundTripTests: XCTestCase {
    func testSealedDropOpensWithHeader() throws {
        let privateKey = Curve25519.KeyAgreement.PrivateKey()
        let payload = Data((0..<4096).map { UInt8(truncatingIfNeeded: $0 &* 31) })
        let header = InboxHeader(kind: "photo", uti: "public.heic", source: "files",
                                 createdAt: Date(timeIntervalSince1970: 1_766_000_000), filename: "IMG_0042.HEIC")

        let sealed = try InboxSeal.seal(payload: payload, header: header,
                                        recipientPublicKey: privateKey.publicKey.rawRepresentation)
        XCTAssertEqual(sealed.prefix(4), InboxSeal.magic)

        let opened = try InboxSeal.open(sealed, privateKey: privateKey)
        XCTAssertEqual(opened.payload, payload)
        XCTAssertEqual(opened.header.kind, "photo")
        XCTAssertEqual(opened.header.source, "files")
        XCTAssertEqual(opened.header.filename, "IMG_0042.HEIC")
        XCTAssertEqual(opened.header.createdAt.timeIntervalSince1970, 1_766_000_000, accuracy: 1)
        XCTAssertNotNil(MediaKind(rawValue: opened.header.kind))
        XCTAssertNotNil(MediaSource(rawValue: opened.header.source))
    }
}
