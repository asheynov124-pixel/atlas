import SwiftUI
import Combine

/// Posted by other screens (with the item's UUID as `object`) to open an item in the library viewer.
private let openItemNotification = Notification.Name("sanctum.openItem")

/// Tab `.library`: the full-bleed encrypted photo grid. Owns its NavigationStack and the photo viewer.
struct LibraryView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        if let store = app.store {
            LibraryScreen(store: store)
        } else {
            Color.clear.sanctumBackground()
        }
    }
}

private struct LibraryScreen: View {
    @Bindable var store: VaultStore

    @Environment(AppModel.self) private var app
    @Namespace private var zoomNamespace
    @State private var path: [ViewerRoute] = []
    @State private var filter: LibraryFilter = .all
    @State private var isSelecting = false
    @State private var selection: Set<UUID> = []
    @State private var tracker = ViewerTracker()

    private static let selectionActions: [MediaSelectionAction] = [.share, .addToAlbum, .favorite, .nightShift, .export, .trash]

    var body: some View {
        let library = store.library
        let items = filter == .all ? library : filter.items(from: store)
        let isEmptyVault = store.isLoaded && library.isEmpty

        NavigationStack(path: $path) {
            Group {
                if isEmptyVault {
                    LibraryEmptyState(onImport: { app.sheet = .importer },
                                      onCamera: { app.sheet = .camera })
                } else if !store.isLoaded {
                    ProgressView()
                        .tint(Theme.accent)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    grid(items: items, total: library.count)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            // The floating bar is a top safe-area inset: the grid still scrolls under it (softened by the
            // scroll-edge scrim), while the title starts below it and pinned section headers stick below it.
            .safeAreaInset(edge: .top, spacing: 0) {
                topBar(items: items, isEmptyVault: isEmptyVault)
            }
            .sanctumBackground()
            .toolbar(.hidden, for: .navigationBar)
            .toolbar(isSelecting ? .hidden : .automatic, for: .tabBar)
            .mediaSelectionActions(isSelecting: $isSelecting, selection: $selection, actions: Self.selectionActions)
            .navigationDestination(for: ViewerRoute.self) { route in
                MediaViewer(route: route, namespace: zoomNamespace, tracker: tracker)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: openItemNotification)) { note in
            open(itemID: note.object as? UUID)
        }
        .onChange(of: filter) {
            selection.removeAll()
        }
    }

    // MARK: Grid

    private func grid(items: [MediaItem], total: Int) -> some View {
        MediaGrid(items: items,
                  columns: $store.settings.gridColumns,
                  selection: $selection,
                  isSelecting: isSelecting,
                  grouping: .adaptive,
                  namespace: zoomNamespace,
                  tracker: tracker,
                  gridAccessibilityID: AXID.libraryGrid,
                  cellAccessibilityPrefix: AXID.libraryCell,
                  onOpen: { item in
                      path.append(ViewerRoute(itemIDs: items.map(\.id), startID: item.id))
                  }) {
            LibraryHeader(total: total, filter: filter, shown: items.count) {
                withAnimation(Theme.spring) { filter = .all }
            }
            if items.isEmpty {
                Text(filter.emptyMessage)
                    .font(SanctumFont.body(15))
                    .foregroundStyle(Theme.textTertiary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 40)
                    .padding(.vertical, 80)
                    .frame(maxWidth: .infinity)
            }
        }
    }

    // MARK: Floating top bar

    @ViewBuilder
    private func topBar(items: [MediaItem], isEmptyVault: Bool) -> some View {
        Group {
            if isSelecting {
                selectionBar(items: items)
            } else {
                browsingBar(isEmptyVault: isEmptyVault)
            }
        }
        .padding(.horizontal, Theme.gutter)
        .padding(.top, 4)
        .padding(.bottom, 6)
        .background(alignment: .top) {
            TopScrollEdgeScrim()
        }
    }

    private func browsingBar(isEmptyVault: Bool) -> some View {
        HStack(spacing: 10) {
            Spacer(minLength: 0)
            if !isEmptyVault {
                LibraryCapsuleButton(title: "Select") {
                    Haptics.tap()
                    withAnimation(Theme.spring) { isSelecting = true }
                }
                .accessibilityIdentifier(AXID.selectButton)

                Menu {
                    Picker("Show", selection: $filter.animation(Theme.spring)) {
                        ForEach(LibraryFilter.allCases) { option in
                            Label(option.title, systemImage: option.symbol).tag(option)
                        }
                    }
                } label: {
                    LibraryGlassMenuIcon(systemName: filter == .all
                                         ? "line.3.horizontal.decrease"
                                         : "line.3.horizontal.decrease.circle.fill")
                }
                .accessibilityLabel("Filter")
            }
            GlassIconButton(systemName: "plus", label: "Import") { app.sheet = .importer }
                .accessibilityIdentifier(AXID.importButton)
            GlassIconButton(systemName: "camera", label: "Private camera") { app.sheet = .camera }
            GlassIconButton(systemName: "gearshape", label: "Settings") { app.sheet = .settings }
                .accessibilityIdentifier(AXID.settingsButton)
        }
    }

    private func selectionBar(items: [MediaItem]) -> some View {
        let allSelected = !items.isEmpty && items.allSatisfy { selection.contains($0.id) }
        return HStack(spacing: 10) {
            LibraryCapsuleButton(title: allSelected ? "Deselect All" : "Select All") {
                Haptics.tap()
                if allSelected {
                    selection.removeAll()
                } else {
                    selection = Set(items.map(\.id))
                }
            }
            Spacer(minLength: 0)
            LibraryCapsuleButton(title: "Done", isProminent: true) {
                withAnimation(Theme.spring) { isSelecting = false }
            }
            .accessibilityIdentifier(AXID.selectButton)
        }
        .overlay {
            Text(selection.isEmpty ? "Select Items" : "\(MediaDescriptions.itemCount(selection.count)) Selected")
                .font(SanctumFont.body(15, weight: .semibold))
                .foregroundStyle(Theme.textPrimary)
                .allowsHitTesting(false)
        }
    }

    // MARK: Open requests from other screens

    private func open(itemID: UUID?) {
        guard let itemID, let item = store.item(id: itemID), !item.isTrashed else { return }
        isSelecting = false
        var list = filter.items(from: store)
        if !list.contains(where: { $0.id == itemID }) {
            filter = .all
            list = store.library
        }
        if !list.contains(where: { $0.id == itemID }) {
            // Break-in photos and Studio audio are not in the library grid; show the item on its own.
            list = [item]
        }
        path = [ViewerRoute(itemIDs: list.map(\.id), startID: itemID)]
    }
}
