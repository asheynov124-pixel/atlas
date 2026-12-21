// SHARED CONTRACT (signatures) — implementation owned by the storage-media agent.
// All analysis is on-device (Vision). Nothing leaves the phone.
//
// Implementation: Vision work in VisionTagger.swift, tokenising / ranking in SearchTokenizer.swift.

import Foundation
import Observation

@MainActor
@Observable
final class SearchIndexer {
    private let store: VaultStore
    @ObservationIgnored private var cancelRequested = false
    private static let batchSize = 8

    init(store: VaultStore) {
        self.store = store
    }

    private(set) var isIndexing: Bool = false
    private(set) var indexedCount: Int = 0

    /// Labels (VNClassifyImageRequest, confidence >= 0.3), recognised text (VNRecognizeTextRequest, fast),
    /// "people"/"selfie" via face detection, "screenshot", "video", year/month names. Writes searchTokens.
    func indexPendingItems() async {
        guard !isIndexing, store.isLoaded, store.settings.searchIndexingEnabled else { return }
        isIndexing = true
        cancelRequested = false
        defer { isIndexing = false }

        indexedCount = store.allItems.filter(\.isSearchIndexed).count
        let pending = store.allItems.filter { !$0.isSearchIndexed && !$0.isTrashed }.map(\.id)

        for start in stride(from: 0, to: pending.count, by: Self.batchSize) {
            if cancelRequested || Task.isCancelled { break }
            let batch = pending[start..<min(start + Self.batchSize, pending.count)]

            var inputs: [(id: UUID, imageData: Data?)] = []
            for id in batch {
                guard let item = store.item(id: id), !item.isSearchIndexed else { continue }
                let data = await imageData(for: item)
                inputs.append((id: id, imageData: data))
            }
            if cancelRequested || Task.isCancelled { break }
            let snapshot = inputs

            let results: [(id: UUID, vision: VisionTokens)] = await Task.detached(priority: .utility) {
                snapshot.map { input in
                    (id: input.id, vision: input.imageData.map { VisionTagger.analyze(imageData: $0) } ?? VisionTokens())
                }
            }.value

            for result in results {
                guard var item = store.item(id: result.id) else { continue }
                item.searchTokens = SearchTokenizer.storedTokens(for: item, vision: result.vision)
                item.isSearchIndexed = true
                store.update(item)
                indexedCount += 1
            }
            await Task.yield()
        }
    }

    func cancel() {
        cancelRequested = true
    }

    /// Ranked results for a free-text query (prefix match on tokens, all words must match).
    /// Ranking: number of query words that match a token exactly, then newest first. Empty query → [].
    static func search(_ query: String, in items: [MediaItem]) -> [MediaItem] {
        SearchTokenizer.rank(query, in: items)
    }

    /// Suggested chips: the most common tokens in the vault.
    static func suggestions(from items: [MediaItem], limit: Int = 12) -> [String] {
        SearchTokenizer.suggestions(from: items, limit: limit)
    }

    /// The upright preview (thumbnail as a fallback) to analyse; nil for audio or missing renditions.
    private func imageData(for item: MediaItem) async -> Data? {
        guard item.kind != .audio else { return nil }
        if let preview = try? await store.decryptedData(for: item.id, variant: .preview) { return preview }
        return try? await store.decryptedData(for: item.id, variant: .thumbnail)
    }
}
