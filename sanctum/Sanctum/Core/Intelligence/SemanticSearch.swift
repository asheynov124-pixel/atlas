import Foundation

/// Search that understands near-synonyms, on this iPhone.
///
/// 1. Direct matches come from `SearchIndexer.search` exactly as before and always rank first.
/// 2. Each query word is expanded with its nearest neighbours in Apple's on-device word embedding
///    (cosine distance < 0.9). An item that misses the literal query but matches, for every query word,
///    either that word or one of its neighbours is appended after the direct matches.
/// 3. Expanded matches rank by how many query words matched literally, then by how many neighbours
///    matched exactly (not just as a prefix), then newest first.
struct SemanticSearchResult: Sendable {
    var items: [MediaItem]
    /// How many of `items` (from the front) matched the query literally.
    var directCount: Int
    /// Neighbour words that contributed at least one extra item, for a "Also searched: …" hint.
    var expandedTerms: [String]

    static let empty = SemanticSearchResult(items: [], directCount: 0, expandedTerms: [])
}

@MainActor
enum SemanticSearch {
    nonisolated static let maxDistance: Double = 0.9
    nonisolated static let neighboursPerWord = 4
    /// Longer queries are specific enough; expanding every word only adds noise and cost.
    nonisolated static let maxExpandedWords = 4

    static func search(_ query: String, in items: [MediaItem]) -> SemanticSearchResult {
        let direct = SearchIndexer.search(query, in: items)
        let groups = expansionGroups(for: query)
        guard !groups.isEmpty, groups.contains(where: { !$0.neighbours.isEmpty }) else {
            return SemanticSearchResult(items: direct, directCount: direct.count, expandedTerms: [])
        }

        let directIDs = Set(direct.map(\.id))
        let remaining = items.filter { !directIDs.contains($0.id) }
        guard !remaining.isEmpty else {
            return SemanticSearchResult(items: direct, directCount: direct.count, expandedTerms: [])
        }

        // Literal matches per word keep the indexer's full semantics (dates, favourites, captions, …).
        let literalMatches: [Set<UUID>] = groups.map { group in
            Set(SearchIndexer.search(group.word, in: remaining).map(\.id))
        }
        let expanded = rankExpanded(remaining, groups: groups, literalMatches: literalMatches)
        return SemanticSearchResult(items: direct + expanded.items,
                                    directCount: direct.count,
                                    expandedTerms: expanded.terms)
    }

    /// Same result, but the word-embedding lookups (the slow part on a cold start) run off the main actor
    /// first; ranking stays on the main actor because `SearchIndexer.search` is main-actor isolated.
    static func search(_ query: String, among items: [MediaItem]) async -> SemanticSearchResult {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return .empty }
        _ = await Task.detached(priority: .userInitiated) {
            // Warms the embedding cache so the synchronous pass below is cheap.
            for word in IntelligenceText.unique(IntelligenceText.words(in: trimmed)).prefix(maxExpandedWords) {
                _ = SynonymExpander.shared.neighbours(of: word, maxCount: neighboursPerWord, maxDistance: maxDistance)
            }
        }.value
        return search(trimmed, in: items)
    }

    struct ExpansionGroup: Sendable, Equatable {
        var word: String
        var neighbours: [String]
    }

    nonisolated static func expansionGroups(for query: String) -> [ExpansionGroup] {
        let words = IntelligenceText.unique(IntelligenceText.words(in: query))
        guard !words.isEmpty else { return [] }
        return words.enumerated().map { offset, word in
            guard offset < maxExpandedWords, IntelligenceText.letterCount(word) == word.count, word.count >= 3 else {
                return ExpansionGroup(word: word, neighbours: [])
            }
            let neighbours = SynonymExpander.shared.neighbours(of: word, maxCount: neighboursPerWord, maxDistance: maxDistance)
            return ExpansionGroup(word: word, neighbours: neighbours)
        }
    }

    /// Pure ranking step (exposed for tests). `literalMatches[i]` holds the items that match `groups[i].word`
    /// through the normal index; neighbours are matched as prefixes of stored tokens and caption words.
    nonisolated static func rankExpanded(_ items: [MediaItem],
                                         groups: [ExpansionGroup],
                                         literalMatches: [Set<UUID>]) -> (items: [MediaItem], terms: [String]) {
        guard !groups.isEmpty, literalMatches.count == groups.count else { return ([], []) }
        var scored: [(item: MediaItem, literal: Int, exact: Int)] = []
        var usedTerms: [String] = []
        for item in items {
            var tokens = item.searchTokens.map(IntelligenceText.fold)
            if let caption = item.caption { tokens += IntelligenceText.words(in: caption) }
            let tokenSet = Set(tokens)
            var literal = 0
            var exact = 0
            var matchedAll = true
            var itemTerms: [String] = []
            for (index, group) in groups.enumerated() {
                if literalMatches[index].contains(item.id) {
                    literal += 1
                    continue
                }
                var matched = false
                for neighbour in group.neighbours {
                    if tokenSet.contains(neighbour) {
                        matched = true
                        exact += 1
                        itemTerms.append(neighbour)
                        break
                    }
                    if tokens.contains(where: { $0.hasPrefix(neighbour) }) {
                        matched = true
                        itemTerms.append(neighbour)
                        break
                    }
                }
                if !matched {
                    matchedAll = false
                    break
                }
            }
            // At least one word must have come from a neighbour, or the literal search already had it.
            guard matchedAll, literal < groups.count else { continue }
            scored.append((item, literal, exact))
            for term in itemTerms where !usedTerms.contains(term) { usedTerms.append(term) }
        }
        scored.sort { lhs, rhs in
            if lhs.literal != rhs.literal { return lhs.literal > rhs.literal }
            if lhs.exact != rhs.exact { return lhs.exact > rhs.exact }
            if lhs.item.createdAt != rhs.item.createdAt { return lhs.item.createdAt > rhs.item.createdAt }
            return lhs.item.id.uuidString < rhs.item.id.uuidString
        }
        return (scored.map(\.item), usedTerms)
    }
}
