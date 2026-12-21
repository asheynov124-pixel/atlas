import XCTest
import CryptoKit
@testable import Sanctum

/// Pure-logic tests for the on-device intelligence feature. Vision and the language model are not
/// exercised here: distances are supplied by closures so grouping rules can be checked exactly.
@MainActor
final class IntelligenceTests: XCTestCase {
    // MARK: Helpers

    private let base = Date(timeIntervalSince1970: 1_700_000_000)

    private func candidate(_ id: UUID = UUID(), bytes: Int64 = 1_000, width: Int = 4032, height: Int = 3024,
                           at offset: TimeInterval = 0, favourite: Bool = false, albums: Int = 0,
                           sharpness: Float? = nil, allowsBurst: Bool = true) -> DuplicateCandidate {
        DuplicateCandidate(id: id, kind: .photo, byteSize: bytes, pixelWidth: width, pixelHeight: height,
                           createdAt: base.addingTimeInterval(offset), isFavorite: favourite,
                           albumCount: albums, sharpness: sharpness, allowsBurst: allowsBurst)
    }

    /// Symmetric distance table; pairs not listed are far apart.
    private func table(_ pairs: [(UUID, UUID, Float)]) -> (UUID, UUID) -> Float? {
        var map: [String: Float] = [:]
        for (a, b, d) in pairs {
            map[a.uuidString + b.uuidString] = d
            map[b.uuidString + a.uuidString] = d
        }
        return { lhs, rhs in lhs == rhs ? 0 : (map[lhs.uuidString + rhs.uuidString] ?? 1.5) }
    }

    private func item(_ tokens: [String], created: Date, caption: String? = nil,
                      uti: String = "public.jpeg", width: Int = 4032, height: Int = 3024) -> MediaItem {
        var item = MediaItem(id: UUID(), kind: .photo, createdAt: created, importedAt: created,
                             pixelWidth: width, pixelHeight: height, byteSize: 1, uti: uti, source: .files,
                             searchTokens: tokens, isSearchIndexed: true)
        item.caption = caption
        return item
    }

    // MARK: DuplicateFinder

    func testExactDuplicatesNeedSameSizeAndTinyDistance() {
        let a = candidate(bytes: 5_000)
        let b = candidate(bytes: 5_000, at: 86_400 * 30)     // a month apart: not a burst
        let c = candidate(bytes: 5_001, at: 86_400 * 60)     // different file size
        let distance = table([(a.id, b.id, 0.01), (a.id, c.id, 0.01), (b.id, c.id, 0.01)])

        let groups = DuplicateFinder.groups(candidates: [a, b, c], distance: distance)

        XCTAssertEqual(groups.count, 1)
        XCTAssertEqual(groups.first?.kind, .exact)
        XCTAssertEqual(Set(groups.first?.itemIDs ?? []), [a.id, b.id])
    }

    func testExactRejectsVisuallyDifferentSameSizeFiles() {
        let a = candidate(bytes: 5_000)
        let b = candidate(bytes: 5_000, at: 86_400)
        let groups = DuplicateFinder.groups(candidates: [a, b], distance: table([(a.id, b.id, 0.2)]))
        XCTAssertTrue(groups.isEmpty)
    }

    func testBurstsNeedCloseTimeAndModerateDistance() {
        let a = candidate(bytes: 1_000, at: 0)
        let b = candidate(bytes: 2_000, at: 30)
        let c = candidate(bytes: 3_000, at: 600)              // outside the two-minute window
        let distance = table([(a.id, b.id, 0.2), (a.id, c.id, 0.1), (b.id, c.id, 0.1)])

        let groups = DuplicateFinder.groups(candidates: [a, b, c], distance: distance)

        XCTAssertEqual(groups.count, 1)
        XCTAssertEqual(groups.first?.kind, .burst)
        XCTAssertEqual(Set(groups.first?.itemIDs ?? []), [a.id, b.id])
    }

    func testBurstsIgnoreDistantPairsAndDisallowedItems() {
        let a = candidate(at: 0)
        let b = candidate(bytes: 2_000, at: 10)
        let studio = candidate(bytes: 3_000, at: 20, allowsBurst: false)
        let distance = table([(a.id, b.id, 0.5), (a.id, studio.id, 0.1)])
        XCTAssertTrue(DuplicateFinder.groups(candidates: [a, b, studio], distance: distance).isEmpty)
    }

    func testKeeperIsListedFirstAndOthersExcludeIt() throws {
        let small = candidate(bytes: 1_000, width: 1000, height: 1000, at: 0)
        let large = candidate(bytes: 2_000, width: 4000, height: 3000, at: 5)
        let groups = DuplicateFinder.groups(candidates: [small, large],
                                            distance: table([(small.id, large.id, 0.1)]))
        let group = try XCTUnwrap(groups.first)
        XCTAssertEqual(group.keeperID, large.id)
        XCTAssertEqual(group.itemIDs.first, large.id)
        XCTAssertEqual(group.others, [small.id])
    }

    func testGroupingCancelsCleanly() {
        let a = candidate(at: 0), b = candidate(bytes: 2_000, at: 5)
        let groups = DuplicateFinder.groups(candidates: [a, b], distance: table([(a.id, b.id, 0.1)]),
                                            shouldCancel: { true })
        XCTAssertTrue(groups.isEmpty)
    }

    // MARK: bestOf

    func testBestOfPrefersFavourite() {
        let big = candidate(width: 4032, height: 3024, sharpness: 900)
        let favourite = candidate(width: 3000, height: 2000, favourite: true, sharpness: 400)
        XCTAssertEqual(DuplicateFinder.bestOf([big, favourite]), favourite.id)
    }

    func testBestOfPrefersMorePixelsThenSharper() {
        let small = candidate(width: 1200, height: 900, sharpness: 100)
        let large = candidate(width: 4032, height: 3024, sharpness: 100)
        XCTAssertEqual(DuplicateFinder.bestOf([small, large]), large.id)

        let blurry = candidate(width: 4032, height: 3024, sharpness: 10)
        let sharp = candidate(width: 4032, height: 3024, sharpness: 800)
        XCTAssertEqual(DuplicateFinder.bestOf([blurry, sharp]), sharp.id)
    }

    func testBestOfEmptyIsNil() {
        XCTAssertNil(DuplicateFinder.bestOf([]))
    }

    // MARK: SimilarFinder

    func testNearestOrdersByDistanceAndRespectsLimitAndCutoff() {
        let target = UUID(), near = UUID(), mid = UUID(), far = UUID()
        let distance = table([(target, near, 0.1), (target, mid, 0.4), (target, far, 0.9)])
        let result = SimilarFinder.nearest(to: target, among: [far, mid, near, target], limit: 5,
                                           distance: distance)
        XCTAssertEqual(result.map(\.id), [near, mid], "far is beyond the default cutoff; target excluded")

        let limited = SimilarFinder.nearest(to: target, among: [far, mid, near], limit: 1, distance: distance)
        XCTAssertEqual(limited.map(\.id), [near])
        XCTAssertTrue(SimilarFinder.nearest(to: target, among: [near], limit: 0, distance: distance).isEmpty)
    }

    // MARK: DisjointSets

    func testDisjointSetsUnion() {
        var sets = DisjointSets(count: 5)
        sets.union(0, 1)
        sets.union(3, 4)
        sets.union(1, 4)
        XCTAssertEqual(sets.find(0), sets.find(3))
        XCTAssertNotEqual(sets.find(0), sets.find(2))
    }

    // MARK: Sharpness

    func testLaplacianVarianceSeesEdges() throws {
        let side = 16
        let flat = [UInt8](repeating: 128, count: side * side)
        var checker = [UInt8](repeating: 0, count: side * side)
        for y in 0..<side {
            for x in 0..<side where (x + y) % 2 == 0 { checker[y * side + x] = 255 }
        }
        let flatScore = try XCTUnwrap(FeaturePrinter.laplacianVariance(pixels: flat, width: side, height: side))
        let checkerScore = try XCTUnwrap(FeaturePrinter.laplacianVariance(pixels: checker, width: side, height: side))
        XCTAssertEqual(flatScore, 0, accuracy: 0.0001)
        XCTAssertGreaterThan(checkerScore, 1_000)
    }

    func testLaplacianVarianceRejectsTinyOrShortInput() {
        XCTAssertNil(FeaturePrinter.laplacianVariance(pixels: [1, 2, 3, 4], width: 2, height: 2))
        XCTAssertNil(FeaturePrinter.laplacianVariance(pixels: [1, 2, 3], width: 3, height: 3))
    }

    // MARK: Text

    func testSanitizedKeywordsFoldsDedupsAndCaps() {
        let raw = ["Sunset Beach", "beach", "the", "a1b2", "Café", "x", "ocean", "waves", "sand", "dunes",
                   "gulls", "pier", "boats"]
        let words = IntelligenceText.sanitizedKeywords(raw, excluding: ["sand"], limit: 8)
        XCTAssertEqual(words.count, 8)
        XCTAssertEqual(words.first, "sunset")
        XCTAssertTrue(words.contains("cafe"), "diacritics are folded")
        XCTAssertFalse(words.contains("the"))
        XCTAssertFalse(words.contains("sand"), "existing tokens are excluded")
        XCTAssertFalse(words.contains { $0.contains("1") })
        XCTAssertEqual(Set(words).count, words.count)
    }

    func testSanitizedCaption() {
        XCTAssertEqual(IntelligenceText.sanitizedCaption("  \"A dog on the beach.\"\n"), "A dog on the beach.")
        XCTAssertNil(IntelligenceText.sanitizedCaption("  ?! "))
        let long = String(repeating: "word ", count: 60)
        let cut = IntelligenceText.sanitizedCaption(long, maxLength: 40)
        XCTAssertNotNil(cut)
        XCTAssertLessThanOrEqual(cut?.count ?? 0, 40)
        XCTAssertFalse(cut?.hasSuffix(" ") ?? true)
    }

    func testScreenshotDetection() {
        let shot = item([], created: base, uti: "public.png", width: 1179, height: 2556)
        let photo = item([], created: base)
        let tagged = item(["screenshot"], created: base)
        XCTAssertTrue(IntelligenceText.isScreenshot(shot))
        XCTAssertFalse(IntelligenceText.isScreenshot(photo))
        XCTAssertTrue(IntelligenceText.isScreenshot(tagged))
    }

    // MARK: Captioner

    func testSeasonsFlipInTheSouth() {
        XCTAssertEqual(Captioner.season(month: 7, southern: false), "summer")
        XCTAssertEqual(Captioner.season(month: 7, southern: true), "winter")
        XCTAssertEqual(Captioner.season(month: 1, southern: false), "winter")
        XCTAssertEqual(Captioner.season(month: 10, southern: true), "spring")
    }

    func testPromptCarriesOnlyTheFactsGiven() {
        let input = CaptionInput(kind: .photo, createdAt: base, tokens: ["dog", "beach"])
        let prompt = Captioner.prompt(for: input)
        XCTAssertTrue(prompt.contains("dog"))
        XCTAssertTrue(prompt.contains("beach"))
        XCTAssertFalse(Captioner.datePhrase(base, latitude: nil).contains("summer"))
        XCTAssertFalse(Captioner.datePhrase(base, latitude: 10).contains("winter"), "tropics get no season")
    }

    // MARK: Sidecar

    func testSidecarRoundTripsAndRejectsWrongKey() throws {
        let master = MasterKey.generate()
        let key = IntelligenceVault.key(for: master)
        let id = UUID()
        var sidecar = IntelligenceSidecar(featurePrintRevision: FeaturePrinter.revision)
        sidecar.prints[id] = Data([1, 2, 3, 4])
        sidecar.sharpness[id] = 42.5
        sidecar.captioned[id] = .languageModel

        let sealed = try IntelligenceVault.encode(sidecar, key: key)
        XCTAssertNil(sealed.range(of: Data([1, 2, 3, 4])), "prints are never stored in the clear")

        let decoded = try IntelligenceVault.decode(sealed, key: key)
        XCTAssertEqual(decoded.version, IntelligenceSidecar.currentVersion)
        XCTAssertEqual(decoded.featurePrintRevision, FeaturePrinter.revision)
        XCTAssertEqual(decoded.prints[id], Data([1, 2, 3, 4]))
        XCTAssertEqual(decoded.sharpness[id], 42.5)
        XCTAssertEqual(decoded.captioned[id], .languageModel)

        let otherKey = IntelligenceVault.key(for: MasterKey.generate())
        XCTAssertThrowsError(try IntelligenceVault.decode(sealed, key: otherKey))
    }

    func testSidecarKeyIsDeterministicPerMasterKey() {
        let master = MasterKey.generate()
        let one = IntelligenceVault.key(for: master).withUnsafeBytes { Data($0) }
        let two = IntelligenceVault.key(for: master).withUnsafeBytes { Data($0) }
        let other = IntelligenceVault.key(for: MasterKey.generate()).withUnsafeBytes { Data($0) }
        XCTAssertEqual(one, two)
        XCTAssertNotEqual(one, other)
        XCTAssertEqual(one.count, 32)
    }

    func testSidecarFileReadWriteAndMissingFile() throws {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("intelligence-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let url = IntelligenceVault.url(inSlotDirectory: folder)
        let key = IntelligenceVault.key(for: MasterKey.generate())

        XCTAssertNil(try IntelligenceVault.read(from: url, key: key))
        let sidecar = IntelligenceSidecar(featurePrintRevision: 2)
        try IntelligenceVault.write(sidecar, to: url, key: key)
        XCTAssertEqual(try IntelligenceVault.read(from: url, key: key)?.featurePrintRevision, 2)
        IntelligenceVault.remove(at: url)
        XCTAssertFalse(FileManager.default.fileExists(atPath: url.path))
    }

    // MARK: Semantic ranking

    func testRankExpandedFindsNeighbourMatchesAndSkipsLiteralOnes() {
        let coast = item(["coast", "sky"], created: base.addingTimeInterval(100))
        let shore = item(["shoreline"], created: base.addingTimeInterval(200))
        let literal = item(["beach"], created: base.addingTimeInterval(300))
        let unrelated = item(["kitchen"], created: base.addingTimeInterval(400))
        let groups = [SemanticSearch.ExpansionGroup(word: "beach", neighbours: ["coast", "shore"])]

        let ranked = SemanticSearch.rankExpanded([coast, shore, literal, unrelated], groups: groups,
                                                 literalMatches: [[literal.id]])

        XCTAssertEqual(ranked.items.map(\.id), [coast.id, shore.id], "exact neighbour first, prefix next")
        XCTAssertEqual(ranked.terms, ["coast", "shore"])
    }

    func testRankExpandedMatchesCaptionWords() {
        let captioned = item([], created: base, caption: "A puppy asleep on a sofa")
        let groups = [SemanticSearch.ExpansionGroup(word: "dog", neighbours: ["puppy"])]
        let ranked = SemanticSearch.rankExpanded([captioned], groups: groups, literalMatches: [[]])
        XCTAssertEqual(ranked.items.map(\.id), [captioned.id])
    }

    func testRankExpandedNeedsEveryWord() {
        let onlyCoast = item(["coast"], created: base)
        let groups = [SemanticSearch.ExpansionGroup(word: "beach", neighbours: ["coast"]),
                      SemanticSearch.ExpansionGroup(word: "sunset", neighbours: ["dusk"])]
        let ranked = SemanticSearch.rankExpanded([onlyCoast], groups: groups, literalMatches: [[], []])
        XCTAssertTrue(ranked.items.isEmpty)
        XCTAssertTrue(SemanticSearch.rankExpanded([onlyCoast], groups: [], literalMatches: []).items.isEmpty)
    }
}
