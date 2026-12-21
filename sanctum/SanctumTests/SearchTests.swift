import XCTest
@testable import Sanctum

@MainActor
final class SearchTests: XCTestCase {
    private func date(_ year: Int, _ month: Int, _ day: Int) -> Date {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone.current
        return calendar.date(from: DateComponents(year: year, month: month, day: day, hour: 12)) ?? Date()
    }

    private func item(_ tokens: [String], created: Date, kind: MediaKind = .photo,
                      uti: String = "public.jpeg", width: Int = 4032, height: Int = 3024) -> MediaItem {
        MediaItem(id: UUID(), kind: kind, createdAt: created, importedAt: created,
                  pixelWidth: width, pixelHeight: height, byteSize: 1, uti: uti, source: .files,
                  searchTokens: tokens, isSearchIndexed: true)
    }

    func testEveryWordMustPrefixMatchAndExactMatchesRankFirst() {
        let a = item(["dog", "beach"], created: date(2020, 3, 1))
        let b = item(["dogs", "beach"], created: date(2022, 3, 1))
        let c = item(["dog"], created: date(2021, 3, 1))
        let items = [a, b, c]

        XCTAssertEqual(SearchIndexer.search("dog beach", in: items).map(\.id), [a.id, b.id])
        XCTAssertEqual(SearchIndexer.search("do", in: items).map(\.id), [b.id, c.id, a.id], "no exact match → newest first")
        XCTAssertEqual(SearchIndexer.search("Dög", in: items).map(\.id), [c.id, a.id, b.id], "case and accents are folded")
        XCTAssertTrue(SearchIndexer.search("cat", in: items).isEmpty)
        XCTAssertTrue(SearchIndexer.search("dog cat", in: items).isEmpty)
        XCTAssertTrue(SearchIndexer.search("   ", in: items).isEmpty)
    }

    func testDerivedTokensMatchKindFavouriteAndDate() {
        var favourite = item([], created: date(2023, 1, 15))
        favourite.isFavorite = true
        let video = item([], created: date(2024, 6, 2), kind: .video)
        let items = [favourite, video]

        XCTAssertEqual(SearchIndexer.search("video", in: items).map(\.id), [video.id])
        XCTAssertEqual(SearchIndexer.search("favorite", in: items).map(\.id), [favourite.id])
        XCTAssertEqual(SearchIndexer.search("january 2023", in: items).map(\.id), [favourite.id])
        XCTAssertEqual(SearchIndexer.search("2024", in: items).map(\.id), [video.id])
    }

    func testSuggestionsAreFrequentTokensWithoutDates() {
        let items = [
            item(["beach", "dog"], created: date(2023, 1, 1)),
            item(["beach", "sunset"], created: date(2023, 1, 2)),
            item(["beach", "dog"], created: date(2023, 1, 3))
        ]
        let suggestions = SearchIndexer.suggestions(from: items)
        XCTAssertEqual(suggestions.first, "beach")
        XCTAssertTrue(suggestions.contains("dog"))
        XCTAssertFalse(suggestions.contains("sunset"), "tokens seen once are not suggested")
        XCTAssertFalse(suggestions.contains("2023"))
        XCTAssertFalse(suggestions.contains("january"))
        XCTAssertEqual(SearchIndexer.suggestions(from: items, limit: 1), ["beach"])
    }

    func testStoredTokensAndHelpers() {
        let screenshot = item([], created: date(2024, 1, 1), uti: "public.png", width: 1179, height: 2556)
        XCTAssertTrue(SearchTokenizer.isScreenshot(screenshot))
        XCTAssertFalse(SearchTokenizer.isScreenshot(item([], created: date(2024, 1, 1))))

        XCTAssertEqual(VisionTagger.label(from: "outdoor/sky_blue"), "sky blue")

        let vision = VisionTokens(labels: ["golden retriever"], textWords: ["menu"], faceCount: 1, isSelfieLike: false)
        let tokens = SearchTokenizer.storedTokens(for: item([], created: date(2024, 1, 1), kind: .video), vision: vision)
        for expected in ["golden", "retriever", "people", "video", "menu"] {
            XCTAssertTrue(tokens.contains(expected), "missing \(expected)")
        }
        XCTAssertEqual(tokens.count, Set(tokens).count, "tokens are unique")
    }
}
