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
        guard limit > 0 else { return [] }
        let vocabulary = SearchDateVocabulary()
        let excluded = vocabulary.allMonthNames
        var counts: [String: Int] = [:]
        for item in items {
            let tokens = unique(item.searchTokens.map(fold) + dynamicTokens(for: item, vocabulary: vocabulary))
            for token in tokens where token.count >= 3 && letterCount(token) > 0 && !excluded.contains(token) {
                counts[token, default: 0] += 1
            }
        }
        return counts
            .filter { $0.value >= 2 }
            .sorted { lhs, rhs in lhs.value != rhs.value ? lhs.value > rhs.value : lhs.key < rhs.key }
            .prefix(limit)
            .map(\.key)
    }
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
