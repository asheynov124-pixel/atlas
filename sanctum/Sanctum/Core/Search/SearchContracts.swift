// SHARED CONTRACT (signatures) — implementation owned by the storage-media agent.
// All analysis is on-device (Vision). Nothing leaves the phone.

import Foundation
import Observation

@MainActor
@Observable
final class SearchIndexer {
    init(store: VaultStore) { fatalError("unimplemented") }
    private(set) var isIndexing: Bool = false
    private(set) var indexedCount: Int = 0
    /// Labels (VNClassifyImageRequest, confidence >= 0.3), recognised text (VNRecognizeTextRequest, fast),
    /// "people"/"selfie" via face detection, "screenshot", "video", year/month names. Writes searchTokens.
    func indexPendingItems() async { fatalError("unimplemented") }
    func cancel() { fatalError("unimplemented") }

    /// Ranked results for a free-text query (prefix match on tokens, all words must match).
    static func search(_ query: String, in items: [MediaItem]) -> [MediaItem] { fatalError("unimplemented") }
    /// Suggested chips: the most common tokens in the vault.
    static func suggestions(from items: [MediaItem], limit: Int = 12) -> [String] { fatalError("unimplemented") }
}
