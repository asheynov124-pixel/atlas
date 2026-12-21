import SwiftUI

/// Tab `.collections`: smart collections and the user's albums. Owns its NavigationStack.
struct CollectionsView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        if let store = app.store {
            CollectionsScreen(store: store)
        } else {
            Color.clear.sanctumBackground()
        }
    }
}

private struct SmartCollectionEntry: Identifiable {
    let collection: SmartCollection
    let items: [MediaItem]
    var id: SmartCollection { collection }
}

private struct CollectionsScreen: View {
    @Bindable var store: VaultStore

    @Environment(AppModel.self) private var app
    @Namespace private var zoomNamespace
    @State private var path = NavigationPath()
    @State private var tracker = ViewerTracker()

    @State private var showsNewAlbum = false
    @State private var newAlbumName = ""
    @State private var renamingAlbum: Album?
    @State private var renameText = ""
    @State private var deletingAlbum: Album?

    private let columns = [GridItem(.flexible(), spacing: 14), GridItem(.flexible(), spacing: 14)]

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(alignment: .leading, spacing: 26) {
                    header
                    CleanupEntryCard()
                    smartSection
                    albumsSection
                }
                .padding(.horizontal, Theme.gutter)
                .padding(.bottom, 40)
            }
            .accessibilityIdentifier(AXID.collectionsList)
            .scrollIndicators(.hidden)
            .tabBarScrollClearance()
            .sanctumBackground()
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: CollectionRoute.self) { route in
                CollectionDetailView(route: route,
                                     namespace: zoomNamespace,
                                     tracker: tracker,
                                     onOpenViewer: { path.append($0) })
                    .navigationTransition(.zoom(sourceID: route, in: zoomNamespace))
            }
            .navigationDestination(for: ViewerRoute.self) { route in
                MediaViewer(route: route, namespace: zoomNamespace, tracker: tracker)
            }
        }
        .alert("New Album", isPresented: $showsNewAlbum) {
            TextField("Album name", text: $newAlbumName)
                .textInputAutocapitalization(.words)
            Button("Create") { createAlbum() }
            Button("Cancel", role: .cancel) { newAlbumName = "" }
        } message: {
            Text("Albums are encrypted with the rest of your vault.")
        }
        .alert("Rename Album", isPresented: renameBinding, presenting: renamingAlbum) { album in
            TextField("Album name", text: $renameText)
                .textInputAutocapitalization(.words)
            Button("Save") {
                store.renameAlbum(album.id, to: renameText)
                renamingAlbum = nil
            }
            Button("Cancel", role: .cancel) { renamingAlbum = nil }
        }
        .confirmationDialog(deleteTitle, isPresented: deleteBinding, titleVisibility: .visible, presenting: deletingAlbum) { album in
            Button("Delete Album", role: .destructive) {
                withAnimation(Theme.spring) { store.deleteAlbum(album.id) }
                Haptics.warning()
                app.showToast("Deleted \(album.name)")
                deletingAlbum = nil
            }
            Button("Cancel", role: .cancel) { deletingAlbum = nil }
        } message: { _ in
            Text("The photos and videos in it stay in your Library.")
        }
    }

    // MARK: Header

    private var header: some View {
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Collections")
                    .font(SanctumFont.display(34))
                    .foregroundStyle(Theme.textPrimary)
                Text(albumSummary)
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.textSecondary)
            }
            Spacer(minLength: 0)
            GlassIconButton(systemName: "plus", label: "New Album") {
                newAlbumName = ""
                showsNewAlbum = true
            }
        }
        .padding(.top, 12)
    }

    private var albumSummary: String {
        let count = store.albums.count
        return count == 1 ? "1 album · Encrypted" : "\(count) albums · Encrypted"
    }

    // MARK: Smart collections

    private var smartSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            sectionTitle("Smart Collections")
            LazyVGrid(columns: columns, spacing: 12) {
                ForEach(visibleSmartCollections) { entry in
                    let collection = entry.collection
                    let items = entry.items
                    NavigationLink(value: CollectionRoute.smart(collection)) {
                        SmartCollectionCard(store: store,
                                            collection: collection,
                                            coverID: items.first?.id,
                                            count: items.count,
                                            detail: detail(for: collection, items: items))
                    }
                    .buttonStyle(.plain)
                    .matchedTransitionSource(id: CollectionRoute.smart(collection), in: zoomNamespace)
                }
            }
        }
    }

    /// Smart collections with something in them (Recently Deleted always), each with its items.
    private var visibleSmartCollections: [SmartCollectionEntry] {
        SmartCollection.allCases.compactMap { collection in
            let items = collection.items(in: store)
            guard !items.isEmpty || collection.showsWhenEmpty else { return nil }
            return SmartCollectionEntry(collection: collection, items: items)
        }
    }

    private func detail(for collection: SmartCollection, items: [MediaItem]) -> String? {
        switch collection {
        case .breakIns:
            guard let latest = items.first else { return nil }
            return "\(items.count) · \(latest.createdAt.formatted(.dateTime.month(.abbreviated).day()))"
        case .recentlyDeleted:
            return items.isEmpty ? "Empty" : MediaDescriptions.itemCount(items.count)
        default:
            return nil
        }
    }

    // MARK: Albums

    @ViewBuilder
    private var albumsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            sectionTitle("Albums")
            if store.albums.isEmpty {
                VStack(spacing: 14) {
                    Image(systemName: "rectangle.stack.badge.plus")
                        .font(.system(size: 30, weight: .regular))
                        .foregroundStyle(Theme.accent)
                    Text("Group your private photos into albums.")
                        .font(SanctumFont.body(15))
                        .foregroundStyle(Theme.textSecondary)
                        .multilineTextAlignment(.center)
                    Button("New Album") {
                        newAlbumName = ""
                        showsNewAlbum = true
                    }
                    .buttonStyle(SanctumButtonStyle(kind: .secondary))
                }
                .frame(maxWidth: .infinity)
                .padding(24)
                .sanctumCard()
            } else {
                LazyVGrid(columns: columns, spacing: 20) {
                    ForEach(store.albums) { album in
                        let items = CollectionCovers.visibleItems(of: album, store: store)
                        NavigationLink(value: CollectionRoute.album(album.id)) {
                            AlbumCard(store: store,
                                      album: album,
                                      coverID: CollectionCovers.coverID(for: album, items: items, store: store),
                                      count: items.count)
                        }
                        .buttonStyle(.plain)
                        .matchedTransitionSource(id: CollectionRoute.album(album.id), in: zoomNamespace)
                        .contextMenu {
                            Button {
                                renameText = album.name
                                renamingAlbum = album
                            } label: {
                                Label("Rename", systemImage: "pencil")
                            }
                            Button(role: .destructive) {
                                deletingAlbum = album
                            } label: {
                                Label("Delete Album", systemImage: "trash")
                            }
                        }
                    }
                }
            }
        }
    }

    private func sectionTitle(_ title: String) -> some View {
        Text(title)
            .font(SanctumFont.eyebrow())
            .textCase(.uppercase)
            .tracking(1.2)
            .foregroundStyle(Theme.textTertiary)
    }

    // MARK: Alerts

    private var renameBinding: Binding<Bool> {
        Binding(get: { renamingAlbum != nil }, set: { if !$0 { renamingAlbum = nil } })
    }

    private var deleteBinding: Binding<Bool> {
        Binding(get: { deletingAlbum != nil }, set: { if !$0 { deletingAlbum = nil } })
    }

    private var deleteTitle: String {
        guard let deletingAlbum else { return "Delete album?" }
        return "Delete “\(deletingAlbum.name)”?"
    }

    private func createAlbum() {
        let name = newAlbumName
        newAlbumName = ""
        let album = store.createAlbum(named: name)
        Haptics.success()
        app.showToast("Created \(album.name)")
    }
}
