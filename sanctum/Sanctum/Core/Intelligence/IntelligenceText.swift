import Foundation

/// Pure text helpers for the intelligence features. They mirror the search tokenizer's folding
/// (case-, diacritic- and width-insensitive, split on non-alphanumerics) so expanded terms line up
/// with stored search tokens, without depending on the tokenizer's internals.
enum IntelligenceText {
    static func fold(_ text: String) -> String {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil).lowercased()
    }

    static func words(in text: String) -> [String] {
        text.components(separatedBy: CharacterSet.alphanumerics.inverted)
            .filter { !$0.isEmpty }
            .map(fold)
    }

    static func letterCount(_ word: String) -> Int {
        word.unicodeScalars.reduce(0) { $0 + (CharacterSet.letters.contains($1) ? 1 : 0) }
    }

    /// Order-preserving de-duplication; drops empty strings.
    static func unique(_ tokens: [String]) -> [String] {
        var seen = Set<String>()
        return tokens.filter { !$0.isEmpty && seen.insert($0).inserted }
    }

    /// Words that never help a search ("the", "photo of", …).
    static let stopwords: Set<String> = [
        "the", "and", "for", "with", "from", "that", "this", "into", "onto", "over", "under", "near",
        "some", "very", "just", "your", "you", "are", "was", "were", "has", "have", "its", "their",
        "image", "picture", "photo", "photograph", "shot", "scene", "view", "object", "thing", "things",
        "unknown", "none", "other", "something", "someone"
    ]

    /// Normalises model- or embedding-suggested keywords into storable search tokens:
    /// folded, single words of 3–24 letters, no stopwords, no digits-only, de-duplicated, capped.
    static func sanitizedKeywords(_ raw: [String], excluding existing: Set<String> = [], limit: Int = 8) -> [String] {
        var result: [String] = []
        var seen = existing
        for phrase in raw {
            for word in words(in: phrase) {
                guard word.count >= 3, word.count <= 24,
                      letterCount(word) == word.count,
                      !stopwords.contains(word),
                      seen.insert(word).inserted else { continue }
                result.append(word)
                if result.count >= limit { return result }
            }
        }
        return result
    }

    /// One plain sentence, at most `maxLength` characters, no line breaks, no wrapping quotes.
    static func sanitizedCaption(_ raw: String, maxLength: Int = 120) -> String? {
        var text = raw.replacingOccurrences(of: "\n", with: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let quotes = CharacterSet(charactersIn: "\"'“”‘’")
        text = text.trimmingCharacters(in: quotes).trimmingCharacters(in: .whitespacesAndNewlines)
        while text.contains("  ") { text = text.replacingOccurrences(of: "  ", with: " ") }
        guard letterCount(text) >= 3 else { return nil }
        if text.count > maxLength {
            let cut = text.prefix(maxLength)
            if let space = cut.lastIndex(of: " ") {
                text = String(cut[..<space])
            } else {
                text = String(cut)
            }
        }
        return text
    }

    /// PNG with the aspect ratio of an iPhone or iPad screen (same rule the search index uses).
    static func isScreenshot(_ item: MediaItem) -> Bool {
        if item.searchTokens.contains("screenshot") { return true }
        guard item.uti == "public.png", item.pixelWidth > 0, item.pixelHeight > 0 else { return false }
        let long = Double(max(item.pixelWidth, item.pixelHeight))
        let short = Double(min(item.pixelWidth, item.pixelHeight))
        let ratio = long / short
        let screenRatios: [Double] = [2.1667, 2.1641, 1.7778, 1.5, 1.3333, 1.4317, 1.4390, 1.4400]
        return screenRatios.contains { abs($0 - ratio) < 0.012 }
    }
}
