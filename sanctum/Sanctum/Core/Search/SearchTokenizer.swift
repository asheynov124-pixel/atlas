import Foundation

/// Pure, nonisolated search logic: tokenising, derived tokens, matching and ranking.
enum SearchTokenizer {
    /// Lowercased, accent- and width-insensitive form used for both tokens and queries.
    static func fold(_ text: String) -> String {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil).lowercased()
    }

    /// Splits on anything that is not a letter or digit.
    static func words(in text: String) -> [String] {
        text.components(separatedBy: CharacterSet.alphanumerics.inverted)
            .filter { !$0.isEmpty }
            .map(fold)
    }

    static func letterCount(_ word: String) -> Int {
        word.unicodeScalars.reduce(0) { $0 + (CharacterSet.letters.contains($1) ? 1 : 0) }
    }

    static func unique(_ tokens: [String]) -> [String] {
        var seen = Set<String>()
        return tokens.filter { !$0.isEmpty && seen.insert($0).inserted }
    }

    // MARK: Tokens

    /// What the indexer persists: Vision output plus facts that never change for an item.
    static func storedTokens(for item: MediaItem, vision: VisionTokens) -> [String] {
        var tokens: [String] = []
        for label in vision.labels { tokens += words(in: label) }
        if vision.faceCount > 0 { tokens += ["people", "person", "face"] }
        if vision.isSelfieLike { tokens.append("selfie") }
        if isScreenshot(item) { tokens.append("screenshot") }
        tokens += kindTokens(for: item)
        if let prompt = item.generation?.prompt {
            tokens += words(in: prompt).filter { letterCount($0) >= 3 }
        }
        tokens += vision.textWords
        return unique(tokens)
    }

    /// Tokens computed at query time so they stay correct (favourite state, captions, dates).
    static func dynamicTokens(for item: MediaItem, vocabulary: SearchDateVocabulary) -> [String] {
        var tokens = kindTokens(for: item)
        if item.isFavorite { tokens += ["favorite", "favorites", "favourite", "favourites"] }
        switch item.source {
        case .studio: tokens += ["studio", "generated", "ai"]
        case .intruder: tokens += ["intruder", "breakin"]
        case .camera: tokens.append("camera")
        default: break
        }
        if let prompt = item.generation?.prompt {
            tokens += words(in: prompt).filter { letterCount($0) >= 3 }
        }
        if let caption = item.caption { tokens += words(in: caption) }
        if let filename = item.originalFilename {
            tokens += words(in: (filename as NSString).deletingPathExtension)
        }
        tokens += vocabulary.tokens(for: item.createdAt)
        return tokens
    }

    static func kindTokens(for item: MediaItem) -> [String] {
        switch item.kind {
        case .photo: return ["photo"]
        case .livePhoto: return ["live", "livephoto", "photo"]
        case .video: return ["video"]
        case .gif: return ["gif", "animated"]
        case .audio: return ["audio", "sound"]
        }
    }

    /// PNG with the aspect ratio of an iPhone or iPad screen.
    static func isScreenshot(_ item: MediaItem) -> Bool {
        guard item.uti == "public.png", item.pixelWidth > 0, item.pixelHeight > 0 else { return false }
        let long = Double(max(item.pixelWidth, item.pixelHeight))
        let short = Double(min(item.pixelWidth, item.pixelHeight))
        let ratio = long / short
        // 19.5:9 iPhones, 16:9 iPhones, 3:2 classic iPhone, iPad 4:3, iPad Air / Pro.
        let screenRatios: [Double] = [2.1667, 2.1641, 1.7778, 1.5, 1.3333, 1.4317, 1.4390, 1.4400]
        return screenRatios.contains { abs($0 - ratio) < 0.012 }
    }

    // MARK: Search

    static func rank(_ query: String, in items: [MediaItem]) -> [MediaItem] {
        let queryWords = unique(words(in: query))
        guard !queryWords.isEmpty else { return [] }
        let vocabulary = SearchDateVocabulary()
        var matches: [(item: MediaItem, exact: Int)] = []
        for item in items {
            let tokens = unique(item.searchTokens.map(fold) + dynamicTokens(for: item, vocabulary: vocabulary))
            var exact = 0
            var allMatched = true
            for word in queryWords {
                var matched = false
                for token in tokens where token.hasPrefix(word) {
                    matched = true
                    if token == word {
                        exact += 1
                        break
                    }
                }
                // A suggestion chip shows one spelling for a word family ("color" for colour/colours, singular for
                // plurals), so also match tokens of the same family that the prefix test misses.
                if !matched, word.count >= 3 {
                    let family = SearchSuggestions.canonicalKey(word)
                    if tokens.contains(where: { SearchSuggestions.canonicalKey($0) == family }) {
                        matched = true
                        exact += 1
                    }
                }
                if !matched {
                    allMatched = false
                    break
                }
            }
            if allMatched { matches.append((item, exact)) }
        }
        matches.sort { lhs, rhs in
            if lhs.exact != rhs.exact { return lhs.exact > rhs.exact }
            return lhs.item.createdAt > rhs.item.createdAt
        }
        return matches.map(\.item)
    }

    static func suggestions(from items: [MediaItem], limit: Int) -> [String] {
        SearchSuggestions.make(from: items, limit: limit)
    }
}

/// Search suggestion chips: what is in the photos, not how they got into the vault.
///
/// - Only stored index tokens count (Vision scene labels, recognised text, on-device synonyms). Query-time
///   metadata (kind, favourite, source, filename, caption, dates) never becomes a chip, and neither do a Studio
///   item's own prompt words.
/// - Plurals and US/UK spellings collapse to one chip ("dog"/"dogs", "colour"/"color", "person"/"people").
/// - Chips that would find exactly the same items are one chip (a label and its synonyms).
/// - Ranked by how many items a chip finds, then by how early the token sits in the items' token lists
///   (Vision labels come first, in confidence order). A chip must find at least two items.
enum SearchSuggestions {
    static func make(from items: [MediaItem], limit: Int) -> [String] {
        guard limit > 0 else { return [] }
        let months = SearchDateVocabulary().allMonthNames

        struct Candidate {
            var itemIDs = Set<UUID>()
            var spellings: [String: Int] = [:]
            var positionSum = 0
        }
        var candidates: [String: Candidate] = [:]

        for item in items {
            var own = Set<String>()
            if let prompt = item.generation?.prompt { own.formUnion(SearchTokenizer.words(in: prompt)) }
            if let filename = item.originalFilename { own.formUnion(SearchTokenizer.words(in: filename)) }

            var seen = Set<String>()
            for (position, token) in SearchTokenizer.unique(item.searchTokens.map(SearchTokenizer.fold)).enumerated() {
                guard isSuggestible(token), !months.contains(token), !own.contains(token) else { continue }
                let key = canonicalKey(token)
                guard !excludedKeys.contains(key) else { continue }
                var candidate = candidates[key] ?? Candidate()
                candidate.spellings[token, default: 0] += 1
                if seen.insert(key).inserted {
                    candidate.itemIDs.insert(item.id)
                    candidate.positionSum += position
                }
                candidates[key] = candidate
            }
        }

        let ranked = candidates
            .filter { $0.value.itemIDs.count >= 2 }
            .map { (key: $0.key, candidate: $0.value,
                    meanPosition: Double($0.value.positionSum) / Double($0.value.itemIDs.count)) }
            .sorted { lhs, rhs in
                if lhs.candidate.itemIDs.count != rhs.candidate.itemIDs.count {
                    return lhs.candidate.itemIDs.count > rhs.candidate.itemIDs.count
                }
                if lhs.meanPosition != rhs.meanPosition { return lhs.meanPosition < rhs.meanPosition }
                return lhs.key < rhs.key
            }

        var result: [String] = []
        var coveredSets = Set<Set<UUID>>()
        for entry in ranked where result.count < limit {
            guard coveredSets.insert(entry.candidate.itemIDs).inserted else { continue }
            result.append(displaySpelling(key: entry.key, spellings: entry.candidate.spellings))
        }
        return result
    }

    /// One key per word family: US spelling, singular.
    static func canonicalKey(_ token: String) -> String {
        if let alias = aliases[token] { return alias }
        let singular = singularized(token)
        return aliases[singular] ?? singular
    }

    static func singularized(_ word: String) -> String {
        guard word.count > 3, !invariantWords.contains(word) else { return word }
        if word.hasSuffix("ies"), word.count > 4 { return String(word.dropLast(3)) + "y" }
        for suffix in ["sses", "shes", "ches", "xes", "zes"] where word.hasSuffix(suffix) {
            return String(word.dropLast(2))
        }
        if word.hasSuffix("ss") || word.hasSuffix("us") || word.hasSuffix("is") { return word }
        if word.hasSuffix("s") { return String(word.dropLast()) }
        return word
    }

    /// The spelling shown on the chip (and typed into the query when tapped): the key itself when the vault
    /// uses it, else the shortest spelling that prefixes every other one, else the most common.
    private static func displaySpelling(key: String, spellings: [String: Int]) -> String {
        if spellings[key] != nil { return key }
        let forms = spellings.keys.sorted { $0.count != $1.count ? $0.count < $1.count : $0 < $1 }
        if let prefix = forms.first(where: { form in forms.allSatisfy { $0.hasPrefix(form) } }) { return prefix }
        return forms.max { lhs, rhs in
            let left = spellings[lhs] ?? 0, right = spellings[rhs] ?? 0
            if left != right { return left < right }
            return lhs.count > rhs.count
        } ?? key
    }

    /// At least three letters and no digits: years, counters and "img_0042" never make chips.
    private static func isSuggestible(_ token: String) -> Bool {
        token.count >= 3
            && SearchTokenizer.letterCount(token) == token.unicodeScalars.count
    }

    /// Item kinds, sources, filename stems, favourite in every spelling, and words too generic to search for.
    private static let excludedKeys: Set<String> = [
        // Kind and source (the filter menu and Collections cover these).
        "photo", "livephoto", "live", "video", "gif", "animated", "audio", "sound",
        "studio", "generated", "ai", "camera", "intruder", "breakin", "demo", "sample",
        "favorite",
        // Filename stems from cameras and phones.
        "img", "image", "pic", "picture", "dsc", "dscn", "dscf", "pxl", "mvimg", "copy", "edited", "export",
        // Vision's catch-all parents.
        "structure", "material", "textile", "conveyance", "processed", "object",
        // Common words in recognised text.
        "the", "and", "with", "for", "from", "this", "that", "your", "you", "are", "was", "not", "but", "all",
    ]

    private static let aliases: [String: String] = [
        "colour": "color", "colours": "color", "grey": "gray", "harbour": "harbor", "theatre": "theater",
        "centre": "center", "jewellery": "jewelry", "aeroplane": "airplane", "neighbourhood": "neighborhood",
        "tyre": "tire", "favourite": "favorite", "favourites": "favorite", "favorites": "favorite",
        "person": "people", "persons": "people", "face": "people", "faces": "people",
        "children": "child", "men": "man", "women": "woman", "mice": "mouse", "teeth": "tooth", "feet": "foot",
    ]

    /// Words that end in "s" but are not plurals.
    private static let invariantWords: Set<String> = [
        "glass", "grass", "dress", "class", "bus", "news", "series", "species", "lens", "jeans", "glasses",
        "christmas", "tennis", "cactus", "canvas", "atlas", "iris", "texas", "paris",
    ]
}

/// Month names (device language and English) and years for date tokens.
struct SearchDateVocabulary {
    private let calendar: Calendar
    private let localMonths: [String]
    private let englishMonths: [String]

    init() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone.current
        calendar.locale = Locale.current
        self.calendar = calendar
        localMonths = calendar.standaloneMonthSymbols.map(SearchTokenizer.fold)
        var english = Calendar(identifier: .gregorian)
        english.locale = Locale(identifier: "en_US_POSIX")
        englishMonths = english.standaloneMonthSymbols.map(SearchTokenizer.fold)
    }

    var allMonthNames: Set<String> {
        Set(localMonths.flatMap(SearchTokenizer.words) + englishMonths)
    }

    func tokens(for date: Date) -> [String] {
        let month = calendar.component(.month, from: date)
        let year = calendar.component(.year, from: date)
        var tokens = [String(year)]
        if localMonths.indices.contains(month - 1) { tokens += SearchTokenizer.words(in: localMonths[month - 1]) }
        if englishMonths.indices.contains(month - 1) { tokens.append(englishMonths[month - 1]) }
        return tokens
    }
}
