import SwiftUI

/// Full-screen black viewer pushed with a `ViewerRoute`. Zooms out of the grid cell of the item on screen
/// (iOS 18 `.navigationTransition(.zoom)`), pages horizontally, and dismisses with the native swipe down.
struct MediaViewer: View {
    let route: ViewerRoute
    let namespace: Namespace.ID
    var tracker: ViewerTracker? = nil

    @Environment(AppModel.self) private var app

    var body: some View {
        if let store = app.store {
            ViewerScreen(route: route, namespace: namespace, tracker: tracker, store: store)
        } else {
            Color.black.ignoresSafeArea()
        }
    }
}

/// What the info sheet asked for; performed after the sheet has gone so two sheets never overlap.
private enum ViewerPendingAction {
    case rerunInStudio(UUID)
    case searchTag(String)
}

private struct ViewerScreen: View {
    let route: ViewerRoute
    let namespace: Namespace.ID
    let tracker: ViewerTracker?
    let store: VaultStore

    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss

    @State private var currentID: UUID
    @State private var chromeVisible = true
    @State private var showsInfo = false
    @State private var pendingAction: ViewerPendingAction?
    @State private var confirmsDelete = false
    @State private var confirmsPurge = false
    @State private var isBusy = false
    @State private var livePlayRequest = 0
    /// Position of the current item in the last list, so a removed item can be replaced by its neighbour.
    @State private var lastIndex = 0

    init(route: ViewerRoute, namespace: Namespace.ID, tracker: ViewerTracker?, store: VaultStore) {
        self.route = route
        self.namespace = namespace
        self.tracker = tracker
        self.store = store
        _currentID = State(initialValue: route.startID)
        _lastIndex = State(initialValue: route.itemIDs.firstIndex(of: route.startID) ?? 0)
    }

    /// The route's items that still belong to this viewer (not purged, and in or out of the trash as fitting).
    private var items: [MediaItem] {
        var byID: [UUID: MediaItem] = [:]
        byID.reserveCapacity(route.itemIDs.count)
        let wanted = Set(route.itemIDs)
        for item in store.allItems where wanted.contains(item.id) {
            byID[item.id] = item
        }
        return route.itemIDs.compactMap { id in
            guard let item = byID[id] else { return nil }
            switch route.context {
            case .standard: return item.isTrashed ? nil : item
            case .trash: return item.isTrashed ? item : nil
            }
        }
    }

    var body: some View {
        let items = self.items
        let current = items.first(where: { $0.id == currentID })

        ZStack {
            Color.black.ignoresSafeArea()

            if items.isEmpty {
                ContentUnavailableView("Nothing to show", systemImage: "photo.on.rectangle")
                    .foregroundStyle(Theme.textSecondary)
            } else {
                TabView(selection: $currentID) {
                    ForEach(items) { item in
                        ViewerPage(item: item,
                                   store: store,
                                   isCurrent: item.id == currentID,
                                   chromeVisible: chromeVisible,
                                   livePlayRequest: livePlayRequest,
                                   onToggleChrome: toggleChrome,
                                   onZoomChanged: { zoomed in
                                       if zoomed, chromeVisible {
                                           withAnimation(.easeOut(duration: 0.2)) { chromeVisible = false }
                                       }
                                   })
                            .tag(item.id)
                    }
                }
                .tabViewStyle(.page(indexDisplayMode: .never))
                .ignoresSafeArea()
            }

            if chromeVisible, let current {
                chrome(for: current)
                    .transition(.opacity)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(AXID.viewer)
        .navigationTransition(.zoom(sourceID: currentID, in: namespace))
        .toolbar(.hidden, for: .navigationBar, .tabBar)
        .statusBarHidden(!chromeVisible)
        .persistentSystemOverlays(chromeVisible ? .automatic : .hidden)
        .task(id: currentID) {
            tracker?.currentID = currentID
            if let index = items.firstIndex(where: { $0.id == currentID }) {
                lastIndex = index
            }
            await prefetchNeighbours(of: currentID, in: items.map(\.id))
        }
        .onChange(of: items.map(\.id), initial: true) { _, ids in
            guard !ids.contains(currentID) else { return }
            if ids.isEmpty {
                dismiss()
            } else {
                currentID = ids[min(lastIndex, ids.count - 1)]
            }
        }
        .sheet(isPresented: $showsInfo, onDismiss: performPendingAction) {
            ViewerInfoSheet(itemID: currentID,
                            onRerunInStudio: {
                                pendingAction = .rerunInStudio(currentID)
                                showsInfo = false
                            },
                            onSearchTag: { tag in
                                pendingAction = .searchTag(tag)
                                showsInfo = false
                            })
        }
        .confirmationDialog("Move to Recently Deleted?", isPresented: $confirmsDelete, titleVisibility: .visible) {
            Button("Move to Recently Deleted", role: .destructive) { moveCurrentToTrash() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("It stays in Recently Deleted for 30 days, still encrypted.")
        }
        .confirmationDialog("Delete forever?", isPresented: $confirmsPurge, titleVisibility: .visible) {
            Button("Delete Forever", role: .destructive) { purgeCurrent() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This item will be erased from Sanctum. This can't be undone.")
        }
    }

    // MARK: Chrome

    private func chrome(for item: MediaItem) -> some View {
        VStack(spacing: 0) {
            ViewerTopBar(item: item,
                         onClose: { dismiss() },
                         onPlayLive: item.kind == .livePhoto ? { livePlayRequest += 1 } : nil)
            Spacer(minLength: 0)
            ViewerBottomBar(item: item, context: route.context, isBusy: isBusy) { action in
                perform(action, on: item)
            }
        }
    }

    private func toggleChrome() {
        withAnimation(.easeInOut(duration: 0.2)) { chromeVisible.toggle() }
    }

    // MARK: Actions

    private func perform(_ action: ViewerAction, on item: MediaItem) {
        switch action {
        case .share:
            share(item)
        case .favorite:
            let newValue = !item.isFavorite
            store.setFavorite([item.id], newValue)
            Haptics.tap()
        case .edit:
            app.sheet = .editor(item.id)
        case .studio:
            app.sheet = .studioComposer(item.id)
        case .multiverse:
            app.sheet = .multiverse(item.id)
        case .bringToLife:
            app.sheet = .bringToLife(item.id)
        case .info:
            showsInfo = true
        case .delete:
            confirmsDelete = true
        case .restore:
            store.restore([item.id])
            Haptics.success()
            app.showToast("Restored to Library")
        case .deleteForever:
            confirmsPurge = true
        }
    }

    private func share(_ item: MediaItem) {
        guard !isBusy else { return }
        isBusy = true
        let id = item.id
        Task {
            defer { isBusy = false }
            do {
                let url = try await store.temporaryPlaintextURL(for: id, variant: .original)
                // Refuses (and deletes the copy) if this vault locked or was replaced meanwhile (PRIV-2);
                // otherwise the copy is deleted when the sheet closes (PRIV-7).
                LibrarySharePresenter.present([url], from: store)
            } catch {
                guard LibrarySharePresenter.isCurrent(store) else { return }
                Haptics.error()
                app.showToast("Couldn't prepare this item to share")
            }
        }
    }

    private func moveCurrentToTrash() {
        let id = currentID
        store.moveToTrash([id])
        Haptics.success()
        app.showToast("Moved to Recently Deleted")
    }

    private func purgeCurrent() {
        let id = currentID
        store.purge([id])
        Haptics.success()
        app.showToast("Deleted forever")
    }

    private func performPendingAction() {
        guard let action = pendingAction else { return }
        pendingAction = nil
        switch action {
        case .rerunInStudio(let id):
            app.sheet = .studioComposer(id)
        case .searchTag(let tag):
            SearchHandoff.request(tag)
            app.selectedTab = .search
        }
    }

    // MARK: Prefetch

    /// Warms the preview cache for the two items on each side of the current one.
    private func prefetchNeighbours(of id: UUID, in ids: [UUID]) async {
        guard let index = ids.firstIndex(of: id) else { return }
        let offsets = [1, -1, 2, -2]
        for offset in offsets {
            if Task.isCancelled { return }
            let neighbour = index + offset
            guard ids.indices.contains(neighbour) else { continue }
            _ = await store.preview(for: ids[neighbour])
        }
    }
}
