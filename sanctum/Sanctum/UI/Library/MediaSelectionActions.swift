import SwiftUI

/// Bulk actions offered by the bottom bar while selecting in a grid.
enum MediaSelectionAction: String, Identifiable, CaseIterable {
    case share, addToAlbum, favorite, nightShift, export, removeFromAlbum, trash, restore, deleteForever

    var id: String { rawValue }

    var isDestructive: Bool { self == .trash || self == .deleteForever }

    var needsConfirmation: Bool { self == .trash || self == .deleteForever }

    func title(allFavorite: Bool) -> String {
        switch self {
        case .share: return "Share"
        case .addToAlbum: return "Add to Album"
        case .favorite: return allFavorite ? "Unfavourite" : "Favourite"
        case .nightShift: return "Restyle on your Mac"
        case .export: return "Save to Photos"
        case .removeFromAlbum: return "Remove from Album"
        case .trash: return "Move to Recently Deleted"
        case .restore: return "Restore"
        case .deleteForever: return "Delete Forever"
        }
    }

    func symbol(allFavorite: Bool) -> String {
        switch self {
        case .share: return "square.and.arrow.up"
        case .addToAlbum: return "rectangle.stack.badge.plus"
        case .favorite: return allFavorite ? "heart.slash" : "heart"
        case .nightShift: return "moon.stars"
        case .export: return "square.and.arrow.down"
        case .removeFromAlbum: return "rectangle.stack.badge.minus"
        case .trash: return "trash"
        case .restore: return "arrow.uturn.backward"
        case .deleteForever: return "trash.slash"
        }
    }
}

/// Floating glass action bar shown at the bottom while selecting.
struct MediaSelectionBar: View {
    let actions: [MediaSelectionAction]
    let selectionCount: Int
    let allFavorite: Bool
    let isWorking: Bool
    let onAction: (MediaSelectionAction) -> Void

    var body: some View {
        HStack(spacing: 2) {
            ForEach(actions) { action in
                Button {
                    onAction(action)
                } label: {
                    Image(systemName: action.symbol(allFavorite: allFavorite))
                        .font(.system(size: 19, weight: .medium))
                        .foregroundStyle(action.isDestructive ? Theme.danger : Theme.textPrimary)
                        .frame(maxWidth: .infinity, minHeight: 50)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(selectionCount == 0 || isWorking)
                .accessibilityLabel(action.title(allFavorite: allFavorite))
            }
        }
        .opacity(selectionCount == 0 || isWorking ? 0.45 : 1)
        .overlay {
            if isWorking {
                ProgressView().tint(Theme.accent)
            }
        }
        .padding(.horizontal, 8)
        .sanctumGlass(cornerRadius: 28)
        .padding(.horizontal, Theme.gutter)
        .padding(.bottom, 8)
    }
}

extension View {
    /// Adds the selection action bar, confirmations, album picker, share and export handling.
    func mediaSelectionActions(isSelecting: Binding<Bool>,
                               selection: Binding<Set<UUID>>,
                               actions: [MediaSelectionAction],
                               album: Album? = nil) -> some View {
        modifier(MediaSelectionActionsModifier(isSelecting: isSelecting, selection: selection,
                                               actions: actions, album: album))
    }
}

struct MediaSelectionActionsModifier: ViewModifier {
    @Binding var isSelecting: Bool
    @Binding var selection: Set<UUID>
    let actions: [MediaSelectionAction]
    let album: Album?

    @Environment(AppModel.self) private var app
    @State private var pendingConfirmation: MediaSelectionAction?
    @State private var showsAlbumPicker = false
    @State private var isWorking = false

    func body(content: Content) -> some View {
        content
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if isSelecting {
                    MediaSelectionBar(actions: actions,
                                      selectionCount: selection.count,
                                      allFavorite: allFavorite,
                                      isWorking: isWorking,
                                      onAction: { perform($0, confirmed: false) })
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .animation(Theme.spring, value: isSelecting)
            .onChange(of: isSelecting) { _, selecting in
                if !selecting { selection.removeAll() }
            }
            .confirmationDialog(confirmationTitle,
                                isPresented: confirmationBinding,
                                titleVisibility: .visible,
                                presenting: pendingConfirmation) { action in
                Button(action.title(allFavorite: false), role: .destructive) {
                    perform(action, confirmed: true)
                }
                Button("Cancel", role: .cancel) {}
            } message: { action in
                Text(confirmationMessage(for: action))
            }
            .sheet(isPresented: $showsAlbumPicker) {
                LibraryAlbumPicker(itemIDs: orderedSelection()) { didAdd in
                    if didAdd { endSelection() }
                }
            }
    }

    // MARK: State helpers

    private var allFavorite: Bool {
        guard let store = app.store, !selection.isEmpty else { return false }
        return selection.allSatisfy { store.item(id: $0)?.isFavorite == true }
    }

    private var confirmationBinding: Binding<Bool> {
        Binding(get: { pendingConfirmation != nil },
                set: { if !$0 { pendingConfirmation = nil } })
    }

    private var confirmationTitle: String {
        let count = MediaDescriptions.itemCount(selection.count)
        switch pendingConfirmation {
        case .deleteForever: return "Delete \(count) forever?"
        default: return "Move \(count) to Recently Deleted?"
        }
    }

    private func confirmationMessage(for action: MediaSelectionAction) -> String {
        switch action {
        case .deleteForever: return "They are erased from this iPhone and can’t be recovered."
        default: return "You can restore them for 30 days."
        }
    }

    /// Selected ids in vault order, so shares and exports keep the order the user sees.
    private func orderedSelection() -> [UUID] {
        guard let store = app.store else { return Array(selection) }
        return store.allItems.filter { selection.contains($0.id) }.map(\.id)
    }

    private func endSelection() {
        selection.removeAll()
        isSelecting = false
    }

    // MARK: Actions

    private func perform(_ action: MediaSelectionAction, confirmed: Bool) {
        guard let store = app.store else { return }
        let ids = orderedSelection()
        guard !ids.isEmpty else { return }
        if action.needsConfirmation && !confirmed {
            pendingConfirmation = action
            return
        }
        let count = MediaDescriptions.itemCount(ids.count)

        switch action {
        case .share:
            share(ids, store: store)
        case .addToAlbum:
            showsAlbumPicker = true
        case .favorite:
            let makeFavorite = !allFavorite
            store.setFavorite(ids, makeFavorite)
            Haptics.success()
            app.showToast(makeFavorite ? "Added \(count) to Favourites" : "Removed \(count) from Favourites")
        case .nightShift:
            app.sheet = .nightShift(ids)
            endSelection()
        case .export:
            export(ids, store: store)
        case .removeFromAlbum:
            guard let album else { return }
            withAnimation(Theme.spring) { store.remove(ids, fromAlbum: album.id) }
            Haptics.success()
            app.showToast("Removed \(count) from \(album.name)")
            endSelection()
        case .trash:
            withAnimation(Theme.spring) { store.moveToTrash(ids) }
            Haptics.warning()
            app.showToast("Moved \(count) to Recently Deleted")
            endSelection()
        case .restore:
            withAnimation(Theme.spring) { store.restore(ids) }
            Haptics.success()
            app.showToast("Restored \(count)")
            endSelection()
        case .deleteForever:
            withAnimation(Theme.spring) { store.purge(ids) }
            Haptics.warning()
            app.showToast("Deleted \(count) forever")
            endSelection()
        }
    }

    private func share(_ ids: [UUID], store: VaultStore) {
        isWorking = true
        Task {
            var urls: [URL] = []
            for id in ids {
                // Stop decrypting once this vault has locked or another one was unlocked meanwhile (PRIV-2).
                guard LibrarySharePresenter.isCurrent(store) else { break }
                if let url = try? await store.temporaryPlaintextURL(for: id, variant: .original) {
                    urls.append(url)
                }
            }
            isWorking = false
            guard LibrarySharePresenter.isCurrent(store) else {
                // Stale session: no sheet, no toast over the new session, and no plaintext left behind.
                LibrarySharePresenter.discard(urls)
                return
            }
            if urls.isEmpty {
                Haptics.error()
                app.showToast("Couldn’t prepare these items for sharing")
            } else {
                // Refuses (and deletes the copies) if the vault changed; otherwise deletes them when the sheet closes.
                LibrarySharePresenter.present(urls, from: store)
            }
        }
    }

    private func export(_ ids: [UUID], store: VaultStore) {
        let items = ids.compactMap { store.item(id: $0) }
        isWorking = true
        Task {
            do {
                let exported = try await LibraryPhotosExporter.export(items, from: store)
                isWorking = false
                // Nothing is said about a vault that has locked since (PRIV-2).
                guard app.isShowing(store) else { return }
                Haptics.success()
                app.showToast("Saved \(MediaDescriptions.itemCount(exported)) to Photos")
                endSelection()
            } catch {
                isWorking = false
                guard app.isShowing(store) else { return }
                Haptics.error()
                app.showToast(error.localizedDescription)
            }
        }
    }
}
