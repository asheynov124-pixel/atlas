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

    /// A screenshot, for captions: by its pixels, or because the search index says so. An index entry for a PNG
    /// proves nothing on its own (older indexes went by shape), so a PNG is always judged by its pixels.
    static func isScreenshot(_ item: MediaItem) -> Bool {
        if isDeviceScreenshot(item) { return true }
        guard !isMadeInApp(item), item.uti != "public.png" else { return false }
        return item.searchTokens.contains("screenshot")
    }

    /// An imported PNG with exactly the pixel size of an iPhone or iPad screen. The only rule Clean Up and the search
    /// index use: shape alone also fits generated art, scans and edited photos.
    static func isDeviceScreenshot(_ item: MediaItem) -> Bool {
        guard item.kind == .photo, item.uti == "public.png", !isMadeInApp(item) else { return false }
        let size = ScreenSize(short: min(item.pixelWidth, item.pixelHeight), long: max(item.pixelWidth, item.pixelHeight))
        return screenSizes.contains(size)
    }

    /// Studio results and edits, private camera shots and break-in photos are never screenshots.
    private static func isMadeInApp(_ item: MediaItem) -> Bool {
        if item.generation != nil { return true }
        switch item.source {
        case .studio, .camera, .intruder: return true
        case .photosLibrary, .files, .demo: return false
        }
    }

    private struct ScreenSize: Hashable {
        let short: Int
        let long: Int
    }

    /// Screenshot sizes in pixels, Display Zoom included. Left out: 768×1024 (the first iPads), a common size for
    /// pictures that are not screenshots.
    private static let screenSizes: Set<ScreenSize> = {
        let sizes: [(short: Int, long: Int)] = [
            // iPhone
            (640, 960), (640, 1136), (750, 1334), (750, 1624), (828, 1792), (960, 2079), (1125, 2001), (1125, 2436),
            (1170, 2532), (1179, 2556), (1206, 2622), (1242, 2208), (1242, 2688), (1260, 2736), (1284, 2778),
            (1290, 2796), (1320, 2868),
            // iPad
            (1488, 2266), (1536, 2048), (1620, 2160), (1640, 2360), (1668, 2224), (1668, 2388), (1668, 2420),
            (2048, 2732), (2064, 2752),
        ]
        return Set(sizes.map { ScreenSize(short: $0.short, long: $0.long) })
    }()
}
