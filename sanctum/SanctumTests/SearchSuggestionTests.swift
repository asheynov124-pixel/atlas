import XCTest
@testable import Sanctum

/// Search suggestion chips: scene labels, not metadata; one chip per word family; at most `limit`.
@MainActor // SearchIndexer is main-actor isolated.
final class SearchSuggestionTests: XCTestCase {
    private func item(_ tokens: [String], filename: String? = nil, favourite: Bool = false,
                      kind: MediaKind = .photo, source: MediaSource = .files) -> MediaItem {
        let created = Date(timeIntervalSince1970: 1_700_000_000)
        return MediaItem(id: UUID(), kind: kind, createdAt: created, importedAt: created,
                         pixelWidth: 4032, pixelHeight: 3024, byteSize: 1, originalFilename: filename,
                         uti: "public.jpeg", source: source, isFavorite: favourite,
                         searchTokens: tokens, isSearchIndexed: true)
    }

    func testFilenameKindSourceAndFavouriteTokensNeverBecomeChips() {
        let items = [
            item(["photo", "beach", "img", "demo"], filename: "IMG_0042.jpg", favourite: true, source: .studio),
            item(["photo", "beach", "studio", "generated"], filename: "demo-photo-3.jpg", favourite: true, source: .studio),
            item(["video", "beach", "favourite", "favourites", "favorite", "favorites"], kind: .video),
            item(["video", "2023", "img0042", "favourite"], kind: .video),
        ]
        let chips = SearchIndexer.suggestions(from: items)
        XCTAssertEqual(chips, ["beach"])
    }

    func testPluralsAndSpellingsCollapseToOneChip() {
        let items = [
            item(["dogs", "colour", "people", "person", "face"]),
            item(["dog", "color", "people", "person", "face", "beaches"]),
            item(["dog", "beach", "trees"]),
            item(["tree", "glass"]),
            item(["glass", "city"]),
            item(["cities", "faces"]),
        ]
        let chips = SearchIndexer.suggestions(from: items)
        XCTAssertEqual(chips.filter { $0.hasPrefix("dog") }, ["dog"])
        XCTAssertEqual(chips.filter { $0.hasPrefix("colo") }, ["color"])
        XCTAssertTrue(chips.contains("people"))
        XCTAssertFalse(chips.contains("person"))
        XCTAssertFalse(chips.contains("face"))
        XCTAssertTrue(chips.contains("beach"))
        XCTAssertTrue(chips.contains("tree"))
        XCTAssertTrue(chips.contains("glass"), "glass is not a plural")
        XCTAssertTrue(chips.contains("city"))
        XCTAssertEqual(chips.count, Set(chips).count)
    }

    /// Tapping a chip searches its displayed spelling; every item counted toward the chip must come back.
    func testChipSpellingFindsEveryMemberOfItsWordFamily() {
        let colour = item(["colour"]), color = item(["color"]), cities = item(["cities"]), face = item(["face"])
        let people = item(["people"])
        let items = [colour, color, cities, face, people]
        let colorIDs = Set(SearchTokenizer.rank("color", in: items).map(\.id))
        XCTAssertEqual(colorIDs, [colour.id, color.id])
        XCTAssertEqual(SearchTokenizer.rank("city", in: items).map(\.id), [cities.id])
        XCTAssertEqual(Set(SearchTokenizer.rank("people", in: items).map(\.id)), [face.id, people.id])
    }

    func testChipsThatFindTheSameItemsAreOneAndTheEarlierTokenWins() {
        let items = [
            item(["beach", "coast", "dog"]),
            item(["beach", "coast"]),
            item(["dog"]),
        ]
        let chips = SearchIndexer.suggestions(from: items)
        XCTAssertTrue(chips.contains("beach"))
        XCTAssertFalse(chips.contains("coast"), "finds exactly the same photos as beach")
        XCTAssertTrue(chips.contains("dog"))
    }

    func testStudioPromptWordsAreNotChipsAndTheLimitHolds() {
        var made = item(["portrait", "neon", "sky"], source: .studio)
        made.generation = GenerationMeta(providerID: "test", model: "m", prompt: "neon portrait")
        var twin = made
        twin.id = UUID()
        let chips = SearchIndexer.suggestions(from: [made, twin])
        XCTAssertEqual(chips, ["sky"])

        // Each label on two photos (no two labels on the same pair), sky and tree on more.
        let labels = ["sky", "tree", "cloud", "grass", "road", "car", "lake", "boat", "bird", "snow", "sand"]
        var many = labels.indices.map { index in item([labels[index], labels[(index + 1) % labels.count]]) }
        many += [item(["sky"]), item(["sky"]), item(["sky"]), item(["tree"]), item(["tree"])]
        let limited = SearchIndexer.suggestions(from: many, limit: 8)
        XCTAssertEqual(limited.count, 8)
        XCTAssertEqual(Array(limited.prefix(2)), ["sky", "tree"], "most items first")
        XCTAssertTrue(SearchIndexer.suggestions(from: many, limit: 0).isEmpty)
    }

    func testCanonicalKeys() {
        XCTAssertEqual(SearchSuggestions.canonicalKey("puppies"), "puppy")
        XCTAssertEqual(SearchSuggestions.canonicalKey("boxes"), "box")
        XCTAssertEqual(SearchSuggestions.canonicalKey("horses"), "horse")
        XCTAssertEqual(SearchSuggestions.canonicalKey("bus"), "bus")
        XCTAssertEqual(SearchSuggestions.canonicalKey("grey"), "gray")
        XCTAssertEqual(SearchSuggestions.canonicalKey("children"), "child")
        XCTAssertEqual(SearchSuggestions.canonicalKey("tennis"), "tennis")
    }
}
