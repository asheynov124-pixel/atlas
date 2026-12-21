import Foundation
import NaturalLanguage
#if canImport(FoundationModels)
import FoundationModels
#endif

/// The facts a caption may be built from. Only metadata and the item's own on-device Vision tokens:
/// pixels never reach the language model (the iOS 26 on-device model is text-only; image attachments
/// arrive with iOS 27 and are deliberately not used here).
struct CaptionInput: Sendable {
    var kind: MediaKind
    var createdAt: Date
    var tokens: [String]
    var isScreenshot: Bool
    var durationSeconds: Double?
    /// Latitude only matters for picking the season's hemisphere. Never shown or sent anywhere.
    var latitude: Double?

    init(kind: MediaKind, createdAt: Date, tokens: [String], isScreenshot: Bool = false,
         durationSeconds: Double? = nil, latitude: Double? = nil) {
        self.kind = kind
        self.createdAt = createdAt
        self.tokens = tokens
        self.isScreenshot = isScreenshot
        self.durationSeconds = durationSeconds
        self.latitude = latitude
    }

    init(item: MediaItem) {
        self.init(kind: item.kind,
                  createdAt: item.createdAt,
                  tokens: item.searchTokens,
                  isScreenshot: IntelligenceText.isScreenshot(item),
                  durationSeconds: item.duration,
                  latitude: item.location?.latitude)
    }
}

struct CaptionResult: Sendable, Equatable {
    var caption: String?
    var keywords: [String]
    var source: IntelligenceSidecar.CaptionSource
}

/// Turns an item's Vision tokens and dates into search synonyms (always) and a short natural-language
/// caption (only with Apple Intelligence). Everything runs on this iPhone.
enum Captioner {
    static let keywordCount = 8
    /// Embedding neighbours persisted into an item's tokens must be close; query-time expansion is looser.
    static let storedSynonymMaxDistance: Double = 0.7

    /// True when Apple's on-device language model can run right now (iOS 26+, Apple Intelligence on,
    /// model downloaded).
    static var isLanguageModelAvailable: Bool {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            return LanguageModelCaptioner.isAvailable
        }
        #endif
        return false
    }

    static func caption(_ input: CaptionInput, preferLanguageModel: Bool) async -> CaptionResult {
        let existing = Set(input.tokens.map(IntelligenceText.fold))
        #if canImport(FoundationModels)
        if preferLanguageModel, !contentTokens(input).isEmpty {
            if #available(iOS 26.0, *) {
                if LanguageModelCaptioner.isAvailable,
                   let generated = await LanguageModelCaptioner.generate(prompt: prompt(for: input)) {
                    let keywords = IntelligenceText.sanitizedKeywords(generated.keywords, excluding: existing,
                                                                      limit: keywordCount)
                    let caption = IntelligenceText.sanitizedCaption(generated.caption)
                    if caption != nil || !keywords.isEmpty {
                        return CaptionResult(caption: caption, keywords: keywords, source: .languageModel)
                    }
                }
            }
        }
        #endif
        return CaptionResult(caption: nil, keywords: embeddingKeywords(for: input, excluding: existing), source: .embedding)
    }

    // MARK: Fallback: word-embedding synonyms

    static func embeddingKeywords(for input: CaptionInput, excluding existing: Set<String>) -> [String] {
        var raw: [String] = []
        for token in contentTokens(input).prefix(10) {
            raw += SynonymExpander.shared.neighbours(of: token, maxCount: 3, maxDistance: storedSynonymMaxDistance)
        }
        return IntelligenceText.sanitizedKeywords(raw, excluding: existing, limit: keywordCount)
    }

    /// Tokens that describe content (not the derived kind / date words the index adds itself).
    static func contentTokens(_ input: CaptionInput) -> [String] {
        let derived: Set<String> = ["photo", "video", "live", "livephoto", "gif", "animated", "audio", "sound",
                                    "screenshot", "selfie", "people", "person", "face"]
        return IntelligenceText.unique(input.tokens.map(IntelligenceText.fold)).filter { token in
            token.count >= 3
                && IntelligenceText.letterCount(token) == token.count
                && !derived.contains(token)
                && !IntelligenceText.stopwords.contains(token)
        }
    }

    // MARK: Prompt

    static let instructions = """
    You write short, plain captions and search keywords for items in a person's private photo library. \
    Use only the facts you are given. Never invent names, places, events, relationships or text. \
    Never mention cameras, phones, files or the library. No emoji, no hashtags, no quotation marks.
    """

    static func prompt(for input: CaptionInput) -> String {
        var lines: [String] = ["Facts about one item:"]
        lines.append("- Type: \(kindPhrase(input))")
        lines.append("- Taken: \(datePhrase(input.createdAt, latitude: input.latitude))")
        let content = contentTokens(input).prefix(24)
        if !content.isEmpty {
            lines.append("- Recognised on the device: \(content.joined(separator: ", "))")
        }
        if input.tokens.contains("people") || input.tokens.contains("face") {
            lines.append("- Contains one or more people")
        }
        if input.tokens.contains("selfie") {
            lines.append("- Looks like a selfie")
        }
        lines.append("Write a caption of at most 12 words, and \(keywordCount) single-word search keywords "
                     + "(synonyms and closely related terms for what it shows, lowercase English).")
        return lines.joined(separator: "\n")
    }

    static func kindPhrase(_ input: CaptionInput) -> String {
        if input.isScreenshot { return "screenshot" }
        switch input.kind {
        case .photo: return "photo"
        case .livePhoto: return "live photo"
        case .gif: return "animated image"
        case .audio: return "audio recording"
        case .video:
            if let seconds = input.durationSeconds, seconds.isFinite, seconds > 0 {
                return "video, \(Int(seconds.rounded())) seconds"
            }
            return "video"
        }
    }

    static func datePhrase(_ date: Date, latitude: Double?) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone.current
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.calendar = calendar
        formatter.timeZone = TimeZone.current
        formatter.dateFormat = "EEEE d MMMM yyyy"
        let hour = calendar.component(.hour, from: date)
        let partOfDay: String
        switch hour {
        case 5..<12: partOfDay = "morning"
        case 12..<17: partOfDay = "afternoon"
        case 17..<21: partOfDay = "evening"
        default: partOfDay = "night"
        }
        var phrase = "\(formatter.string(from: date)), \(partOfDay)"
        if let latitude, abs(latitude) > 23.5 {
            phrase += ", \(season(month: calendar.component(.month, from: date), southern: latitude < 0))"
        }
        return phrase
    }

    static func season(month: Int, southern: Bool) -> String {
        let northern: String
        switch month {
        case 3, 4, 5: northern = "spring"
        case 6, 7, 8: northern = "summer"
        case 9, 10, 11: northern = "autumn"
        default: northern = "winter"
        }
        guard southern else { return northern }
        switch northern {
        case "spring": return "autumn"
        case "summer": return "winter"
        case "autumn": return "spring"
        default: return "summer"
        }
    }
}

// MARK: - Apple Intelligence (iOS 26+)

#if canImport(FoundationModels)
@available(iOS 26.0, *)
@Generable
struct GeneratedCaption {
    @Guide(description: "One short, plain caption of at most 12 words describing what the item shows. No names, no places, no emoji.")
    var caption: String

    @Guide(description: "Single lowercase English words someone might type to find this item: synonyms and closely related terms for what it shows.", .count(8))
    var keywords: [String]
}

@available(iOS 26.0, *)
enum LanguageModelCaptioner {
    static var isAvailable: Bool {
        if case .available = SystemLanguageModel.default.availability { return true }
        return false
    }

    /// One fresh single-turn session per item keeps the context window tiny and items independent.
    /// Returns nil on any failure (guardrails, context, cancellation, model unloaded).
    static func generate(prompt: String) async -> (caption: String, keywords: [String])? {
        guard isAvailable, !Task.isCancelled else { return nil }
        let session = LanguageModelSession(instructions: Captioner.instructions)
        do {
            let response = try await session.respond(to: prompt, generating: GeneratedCaption.self)
            return (caption: response.content.caption, keywords: response.content.keywords)
        } catch {
            return nil
        }
    }
}
#endif

// MARK: - Word embedding

/// Nearest neighbours in Apple's on-device English word embedding, cached. Thread-safe.
final class SynonymExpander: @unchecked Sendable {
    static let shared = SynonymExpander()

    private let lock = NSLock()
    private var embedding: NLEmbedding?
    private var didLoad = false
    private var cache: [String: [String]] = [:]
    private static let cacheLimit = 4000

    /// Up to `maxCount` folded single-word neighbours of `word` closer than `maxDistance` (cosine).
    func neighbours(of word: String, maxCount: Int = 4, maxDistance: Double = 0.9) -> [String] {
        let folded = IntelligenceText.fold(word)
        guard folded.count >= 3, maxCount > 0 else { return [] }
        lock.lock()
        defer { lock.unlock() }
        let key = "\(folded)|\(maxCount)|\(maxDistance)"
        if let cached = cache[key] { return cached }
        if !didLoad {
            embedding = NLEmbedding.wordEmbedding(for: .english)
            didLoad = true
        }
        var result: [String] = []
        if let embedding, embedding.contains(folded) {
            // Ask for a few extra: plurals and the word itself are filtered out below.
            for (candidate, distance) in embedding.neighbors(for: folded, maximumCount: maxCount + 3) {
                guard distance < maxDistance else { continue }
                let neighbour = IntelligenceText.fold(candidate)
                guard neighbour != folded,
                      neighbour.count >= 3,
                      IntelligenceText.letterCount(neighbour) == neighbour.count,
                      !IntelligenceText.stopwords.contains(neighbour),
                      !result.contains(neighbour) else { continue }
                result.append(neighbour)
                if result.count >= maxCount { break }
            }
        }
        if cache.count >= Self.cacheLimit { cache.removeAll(keepingCapacity: true) }
        cache[key] = result
        return result
    }

    /// Drops the loaded model and cache (call on lock; queries may contain private words).
    func purge() {
        lock.lock()
        defer { lock.unlock() }
        cache.removeAll()
        embedding = nil
        didLoad = false
    }
}
