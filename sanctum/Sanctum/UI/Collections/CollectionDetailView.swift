import SwiftUI

/// An album or smart collection: the shared media grid with selection, opening the shared viewer.
struct CollectionDetailView: View {
    let route: CollectionRoute
    let namespace: Namespace.ID
    let tracker: ViewerTracker
    let onOpenViewer: (ViewerRoute) -> Void

    @Environment(AppModel.self) private var app

    var body: some View {
        if let store = app.store {
            CollectionDetailScreen(store: store, route: route, namespace: namespace,
                                   tracker: tracker, onOpenViewer: onOpenViewer)
        } else {
            Color.clear.sanctumBackground()
        }
    }
}

private struct CollectionDetailScreen: View {
    @Bindable var store: VaultStore
    let route: CollectionRoute
    let namespace: Namespace.ID
    let tracker: ViewerTracker
    let onOpenViewer: (ViewerRoute) -> Void

    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var isSelecting = false
    @State private var selection: Set<UUID> = []
    @State private var confirmsEmptyTrash = false

    private var album: Album? {
        guard case .album(let id) = route else { return nil }
        return store.albums.first(where: { $0.id == id })
    }

    private var smart: SmartCollection? {
        guard case .smart(let collection) = route else { return nil }
        return collection
    }

    private var title: String {
        album?.name ?? smart?.title ?? "Album"
    }

    private var items: [MediaItem] {
        if let album { return CollectionCovers.visibleItems(of: album, store: store) }
        if let smart { return smart.items(in: store) }
        return []
    }

    private var selectionActions: [MediaSelectionAction] {
        if album != nil { return [.share, .favorite, .export, .removeFromAlbum, .trash] }
        return smart?.selectionActions ?? []
    }

    private var isAlbumMissing: Bool {
        if case .album = route { return album == nil }
        return false
    }

    var body: some View {
        let items = self.items

        Group {
            if isAlbumMissing {
                ContentUnavailableView("Album deleted", systemImage: "rectangle.stack",
                                       description: Text("Its photos and videos are still in your Library."))
            } else {
                MediaGrid(items: items,
                          columns: $store.settings.gridColumns,
                          selection: $selection,
                          isSelecting: isSelecting,
                          grouping: smart?.grouping ?? .adaptive,
                          namespace: namespace,
                          tracker: tracker,
                          cellCaption: caption,
                          onOpen: { item in
                              onOpenViewer(ViewerRoute(itemIDs: items.map(\.id),
                                                       startID: item.id,
                                                       context: smart?.viewerContext ?? .standard))
                          }) {
                    header(count: items.count)
                }
            }
        }
        .sanctumBackground()
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(isSelecting ? .hidden : .automatic, for: .tabBar)
        .toolbar { toolbarContent(isEmpty: items.isEmpty) }
        .mediaSelectionActions(isSelecting: $isSelecting, selection: $selection,
                               actions: selectionActions, album: album)
        .onChange(of: items.isEmpty) { _, empty in
            if empty, isSelecting { isSelecting = false }
        }
        .confirmationDialog("Delete everything in Recently Deleted?", isPresented: $confirmsEmptyTrash,
                            titleVisibility: .visible) {
            Button("Delete All Forever", role: .destructive) {
                withAnimation(Theme.spring) { store.emptyTrash() }
                Haptics.warning()
                app.showToast("Recently Deleted emptied")
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("These items are erased from this iPhone and can’t be recovered.")
        }
    }

    // MARK: Toolbar

    @ToolbarContentBuilder
    private func toolbarContent(isEmpty: Bool) -> some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            if !isEmpty {
                Button(isSelecting ? "Done" : "Select") {
                    Haptics.tap()
                    withAnimation(Theme.spring) { isSelecting.toggle() }
                }
                .fontWeight(isSelecting ? .semibold : .regular)
            }
        }
        if isSelecting {
            ToolbarItem(placement: .topBarLeading) {
                let allSelected = !items.isEmpty && items.allSatisfy { selection.contains($0.id) }
                Button(allSelected ? "Deselect All" : "Select All") {
                    if allSelected {
                        selection.removeAll()
                    } else {
                        selection = Set(items.map(\.id))
                    }
                }
            }
        }
    }

    // MARK: Header

    @ViewBuilder
    private func header(count: Int) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: album?.symbol ?? smart?.symbol ?? "rectangle.stack")
                    .foregroundStyle(smart?.tint ?? Theme.accent)
                Text(title)
                    .font(SanctumFont.display(28))
                    .foregroundStyle(smart == .breakIns ? Theme.danger : Theme.textPrimary)
                    .lineLimit(2)
            }
            Text(MediaDescriptions.itemCount(count))
                .font(SanctumFont.body(14))
                .foregroundStyle(Theme.textSecondary)

            if smart == .breakIns && count > 0 {
                Label("Someone entered a wrong PIN. Sanctum took these photos with the front camera.",
                      systemImage: "exclamationmark.triangle.fill")
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.danger)
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Theme.danger.opacity(0.10),
                                in: RoundedRectangle(cornerRadius: Theme.cornerSmall, style: .continuous))
            }

            if smart == .recentlyDeleted && count > 0 {
                Text("Items are erased forever after 30 days. They stay encrypted until then.")
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.textSecondary)
                HStack(spacing: 10) {
                    Button("Recover All") {
                        let ids = items.map(\.id)
                        withAnimation(Theme.spring) { store.restore(ids) }
                        Haptics.success()
                        app.showToast("Recovered \(MediaDescriptions.itemCount(ids.count))")
                    }
                    .buttonStyle(SanctumButtonStyle(kind: .secondary))
                    Button("Delete All") { confirmsEmptyTrash = true }
                        .buttonStyle(SanctumButtonStyle(kind: .destructive))
                }
            }

            if count == 0 {
                Text(emptyMessage)
                    .font(SanctumFont.body(15))
                    .foregroundStyle(Theme.textTertiary)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 60)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Theme.gutter)
        .padding(.top, 8)
        .padding(.bottom, 14)
    }

    private var emptyMessage: String {
        if let smart { return smart.emptyMessage }
        return "This album is empty. Select items in your Library and choose Add to Album."
    }

    // MARK: Captions

    private var caption: ((MediaItem) -> String?)? {
        switch smart {
        case .some(.recentlyDeleted):
            return { MediaDescriptions.daysLeft($0) }
        case .some(.breakIns):
            return { $0.createdAt.formatted(date: .omitted, time: .shortened) }
        default:
            return nil
        }
    }
}
