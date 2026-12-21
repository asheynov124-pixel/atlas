import SwiftUI

/// Horizontal strip of items that look like `itemID`, found on this iPhone from feature prints.
/// Hides itself when there is nothing similar (or the vault is locked). Drop it into the viewer's info panel.
struct SimilarStrip: View {
    let itemID: UUID
    /// Called with the tapped item. Defaults to opening it in the library viewer.
    var onSelect: ((UUID) -> Void)? = nil

    @Environment(AppModel.self) private var app
    @State private var similar: [UUID] = []
    @State private var loadedFor: UUID?

    private static let limit = 12
    private static let side: CGFloat = 76

    init(itemID: UUID, onSelect: ((UUID) -> Void)? = nil) {
        self.itemID = itemID
        self.onSelect = onSelect
    }

    var body: some View {
        Group {
            if let store = app.store, !visible(in: store).isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 8) {
                        Eyebrow("Similar · on this iPhone")
                        Spacer(minLength: 0)
                        Image(systemName: "lock.shield")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(Theme.onDevice)
                            .accessibilityHidden(true)
                    }
                    ScrollView(.horizontal) {
                        HStack(spacing: 8) {
                            ForEach(visible(in: store), id: \.self) { id in
                                Button {
                                    Haptics.tap()
                                    select(id)
                                } label: {
                                    CleanupThumbnail(store: store, itemID: id, cornerRadius: 10)
                                        .frame(width: Self.side, height: Self.side)
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel(Text(label(for: id, in: store)))
                                .accessibilityHint(Text("Opens this item"))
                            }
                        }
                    }
                    .scrollIndicators(.hidden)
                    Text("Compared on this iPhone. Nothing is uploaded.")
                        .font(SanctumFont.body(12))
                        .foregroundStyle(Theme.textTertiary)
                }
                .transition(.opacity)
            }
        }
        .animation(Theme.spring, value: similar)
        .task(id: itemID) {
            await load()
        }
    }

    private func visible(in store: VaultStore) -> [UUID] {
        similar.filter { id in
            id != itemID && (store.item(id: id).map { !$0.isTrashed } ?? false)
        }
    }

    private func load() async {
        guard let store = app.store else {
            similar = []
            return
        }
        if loadedFor != itemID { similar = [] }
        let engine = Intelligence.engine(for: store)
        let found = await engine.similarEnsuringPrint(to: itemID, limit: Self.limit)
        guard !Task.isCancelled else { return }
        similar = found
        loadedFor = itemID
    }

    private func select(_ id: UUID) {
        if let onSelect {
            onSelect(id)
        } else {
            CleanupNavigation.open(id, app: app)
        }
    }

    private func label(for id: UUID, in store: VaultStore) -> String {
        guard let item = store.item(id: id) else { return "Similar item" }
        let kind = item.isVideoLike ? "Video" : "Photo"
        return "\(kind), \(Format.dayHeader(item.createdAt))"
    }
}

/// Entry card for Collections: opens Clean Up. Push target is `CleanupView()`.
struct CleanupEntryCard: View {
    var body: some View {
        NavigationLink {
            CleanupView()
        } label: {
            HStack(spacing: 14) {
                Image(systemName: "sparkles.rectangle.stack")
                    .font(.system(size: 22, weight: .semibold))
                    .foregroundStyle(Theme.accent)
                    .frame(width: 44, height: 44)
                    .background(Circle().fill(Theme.accent.opacity(0.12)))
                VStack(alignment: .leading, spacing: 3) {
                    Text("Clean Up")
                        .font(SanctumFont.body(17, weight: .semibold))
                        .foregroundStyle(Theme.textPrimary)
                    Text("Duplicates, bursts and big videos, found on this iPhone")
                        .font(SanctumFont.body(13))
                        .foregroundStyle(Theme.textSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(Theme.textTertiary)
            }
            .padding(16)
            .sanctumCard(cornerRadius: Theme.cornerSmall)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint(Text("Finds duplicates on this iPhone"))
        .accessibilityIdentifier(AXID.collectionsCleanup)
    }
}

/// Optional one-line hint under search results: "Also searched: beach, coast" from semantic expansion.
struct SemanticSearchHint: View {
    let terms: [String]

    var body: some View {
        if !terms.isEmpty {
            HStack(spacing: 6) {
                Image(systemName: "sparkle.magnifyingglass")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Theme.onDevice)
                    .accessibilityHidden(true)
                Text("Also searched: \(terms.prefix(6).joined(separator: ", ")) · on this iPhone")
                    .font(SanctumFont.body(13))
                    .foregroundStyle(Theme.textSecondary)
                    .lineLimit(2)
            }
            .accessibilityElement(children: .combine)
        }
    }
}
