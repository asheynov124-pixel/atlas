import SwiftUI
import Combine

/// Tab `.search`: on-device search over Vision tags, recognised text, captions and dates.
struct SearchView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        if let store = app.store {
            SearchScreen(store: store)
        } else {
            Color.clear.sanctumBackground()
        }
    }
}

/// Inputs that change the result list: the query and how much of the vault is indexed.
private struct SearchKey: Hashable {
    var query: String
    var indexed: Int
}

private struct SearchScreen: View {
    @Bindable var store: VaultStore

    @Environment(AppModel.self) private var app
    @Namespace private var zoomNamespace
    @State private var path: [ViewerRoute] = []
    @State private var tracker = ViewerTracker()
    @State private var query = ""
    @State private var resultIDs: [UUID] = []
    /// On-device synonyms that found extra items ("beach" → coast), shown under the result count.
    @State private var expandedTerms: [String] = []
    @State private var searchedQuery = ""
    @State private var suggestions: [String] = []

    private static let suggestionLimit = 8

    private var trimmedQuery: String {
        query.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var body: some View {
        // Counted over the same set Search searches and the Library header counts (no trash, break-ins
        // or Studio audio), so "All 35 items indexed" matches "35 items" in the Library.
        let library = store.library
        let indexed = library.reduce(0) { $0 + ($1.isSearchIndexed ? 1 : 0) }
        let pending = library.count - indexed
        let results = resultIDs.compactMap { id -> MediaItem? in
            guard let item = store.item(id: id), !item.isTrashed else { return nil }
            return item
        }

        NavigationStack(path: $path) {
            MediaGrid(items: trimmedQuery.isEmpty ? [] : results,
                      columns: $store.settings.gridColumns,
                      grouping: .none,
                      namespace: zoomNamespace,
                      tracker: tracker,
                      onOpen: { item in
                          path.append(ViewerRoute(itemIDs: results.map(\.id), startID: item.id))
                      }) {
                header(indexed: indexed, pending: pending, resultCount: results.count)
            }
            .sanctumBackground()
            .navigationTitle("Search")
            .navigationBarTitleDisplayMode(.large)
            .searchable(text: $query, prompt: "Things, places, text in photos")
            .autocorrectionDisabled()
            .textInputAutocapitalization(.never)
            .navigationDestination(for: ViewerRoute.self) { route in
                MediaViewer(route: route, namespace: zoomNamespace, tracker: tracker)
            }
        }
        .task(id: SearchKey(query: trimmedQuery, indexed: indexed)) {
            let text = trimmedQuery
            if text.isEmpty {
                resultIDs = []
                expandedTerms = []
                searchedQuery = ""
                return
            }
            try? await Task.sleep(for: .milliseconds(140))
            guard !Task.isCancelled else { return }
            // Direct matches first, then items found only through on-device synonyms.
            let result = await SemanticSearch.search(text, among: store.library)
            guard !Task.isCancelled else { return }
            resultIDs = result.items.map(\.id)
            expandedTerms = result.expandedTerms
            searchedQuery = text
        }
        .task(id: indexed) {
            // Recompute chips as indexing progresses, but not on every single item.
            if !suggestions.isEmpty {
                try? await Task.sleep(for: .seconds(2))
                guard !Task.isCancelled else { return }
            }
            suggestions = SearchIndexer.suggestions(from: store.library, limit: Self.suggestionLimit)
        }
        .onAppear {
            consumeHandoff()
            // The indexer also covers break-in photos, which the counts above leave out.
            startIndexingIfNeeded(pending: store.allItems.reduce(0) { $0 + (!$1.isSearchIndexed && !$1.isTrashed ? 1 : 0) })
        }
        .onReceive(NotificationCenter.default.publisher(for: SearchHandoff.notification)) { _ in
            consumeHandoff()
        }
    }

    // MARK: Header

    @ViewBuilder
    private func header(indexed: Int, pending: Int, resultCount: Int) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            statusLine(indexed: indexed, pending: pending)

            if trimmedQuery.isEmpty {
                if !suggestions.isEmpty {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Suggestions")
                            .font(SanctumFont.eyebrow())
                            .textCase(.uppercase)
                            .foregroundStyle(Theme.textTertiary)
                        TagChipFlowLayout {
                            ForEach(suggestions, id: \.self) { suggestion in
                                TagChip(title: suggestion.localizedCapitalized) {
                                    Haptics.tap()
                                    query = suggestion
                                }
                            }
                        }
                    }
                } else if store.library.isEmpty {
                    Text("Bring photos into Sanctum and search them by what's in them.")
                        .font(SanctumFont.body(15))
                        .foregroundStyle(Theme.textSecondary)
                }
                privacyNote
            } else if searchedQuery == trimmedQuery {
                if resultCount == 0 {
                    VStack(spacing: 8) {
                        Image(systemName: "magnifyingglass")
                            .font(.system(size: 28))
                            .foregroundStyle(Theme.textTertiary)
                        Text("No results for “\(trimmedQuery)”")
                            .font(SanctumFont.title(18))
                            .foregroundStyle(Theme.textPrimary)
                        Text(pending > 0 ? "Some items are still being indexed. Try again in a moment."
                                         : "Try another word, a place or a year.")
                            .font(SanctumFont.body(14))
                            .foregroundStyle(Theme.textSecondary)
                            .multilineTextAlignment(.center)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 40)
                } else {
                    Text(MediaDescriptions.itemCount(resultCount))
                        .font(SanctumFont.eyebrow())
                        .textCase(.uppercase)
                        .foregroundStyle(Theme.textTertiary)
                    SemanticSearchHint(terms: expandedTerms)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Theme.gutter)
        .padding(.top, 4)
        .padding(.bottom, 12)
    }

    @ViewBuilder
    private func statusLine(indexed: Int, pending: Int) -> some View {
        let total = indexed + pending
        let isIndexing = app.indexer?.isIndexing ?? false
        HStack(spacing: 8) {
            if pending > 0 && isIndexing {
                ProgressView()
                    .controlSize(.mini)
                    .tint(Theme.onDevice)
                Text("Indexing on device · \(indexed.formatted()) of \(total.formatted())")
            } else if pending > 0 && !store.settings.searchIndexingEnabled {
                Image(systemName: "pause.circle")
                Text("Indexing is off · \(indexed.formatted()) of \(total.formatted()) indexed")
            } else if pending > 0 {
                Image(systemName: "clock")
                Text("Waiting to index · \(indexed.formatted()) of \(total.formatted())")
            } else {
                Image(systemName: "checkmark.circle")
                Text(total == 0 ? "Nothing to index yet" : "All \(total.formatted()) items indexed on device")
            }
        }
        .font(SanctumFont.body(13, weight: .medium))
        .foregroundStyle(Theme.onDevice)
        .accessibilityElement(children: .combine)
    }

    private var privacyNote: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "lock.iphone")
                .foregroundStyle(Theme.onDevice)
            Text("Search runs entirely on this iPhone. Photos are analysed on device and nothing is uploaded.")
                .font(SanctumFont.body(13))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .sanctumCard(cornerRadius: Theme.cornerSmall)
    }

    // MARK: Helpers

    private func consumeHandoff() {
        guard let handed = SearchHandoff.consume() else { return }
        path.removeAll()
        query = handed
    }

    private func startIndexingIfNeeded(pending: Int) {
        guard pending > 0, store.settings.searchIndexingEnabled,
              let indexer = app.indexer, !indexer.isIndexing else { return }
        // Unstructured so it keeps going when the user leaves this tab; locking cancels it via the indexer.
        Task { await indexer.indexPendingItems() }
    }
}
