import SwiftUI

/// "Add to Album" sheet: pick an existing album or create one, then add the given items to it.
struct LibraryAlbumPicker: View {
    let itemIDs: [UUID]
    /// Called after the sheet closes; `true` when the items were added.
    var onFinish: (Bool) -> Void

    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var isNamingAlbum = false
    @State private var newAlbumName = ""

    var body: some View {
        NavigationStack {
            Group {
                if let store = app.store {
                    list(store)
                } else {
                    Color.clear
                }
            }
            .navigationTitle("Add to Album")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { finish(added: false) }
                }
            }
            .alert("New Album", isPresented: $isNamingAlbum) {
                TextField("Album name", text: $newAlbumName)
                Button("Create and Add") { createAndAdd() }
                Button("Cancel", role: .cancel) { newAlbumName = "" }
            } message: {
                Text("Adds \(MediaDescriptions.itemCount(itemIDs.count)) to the new album.")
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private func list(_ store: VaultStore) -> some View {
        List {
            Section {
                Button {
                    newAlbumName = ""
                    isNamingAlbum = true
                } label: {
                    Label("New Album…", systemImage: "plus.rectangle.on.rectangle")
                        .font(SanctumFont.body(16, weight: .medium))
                        .foregroundStyle(Theme.accent)
                }
            }
            if !store.albums.isEmpty {
                Section("Albums") {
                    ForEach(store.albums) { album in
                        Button { add(to: album, store: store) } label: { row(for: album, store: store) }
                            .buttonStyle(.plain)
                    }
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.surface)
    }

    private func row(for album: Album, store: VaultStore) -> some View {
        let items = store.items(in: album)
        let coverID = album.coverItemID.flatMap { id in items.first(where: { $0.id == id })?.id } ?? items.first?.id
        return HStack(spacing: 14) {
            VaultThumbnailImage(store: store, itemID: coverID, fallbackSymbol: album.symbol)
                .frame(width: 48, height: 48)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text(album.name)
                    .font(SanctumFont.body(16, weight: .semibold))
                    .foregroundStyle(Theme.textPrimary)
                    .lineLimit(1)
                Text(MediaDescriptions.itemCount(items.count))
                    .font(SanctumFont.body(13))
                    .foregroundStyle(Theme.textSecondary)
            }
            Spacer(minLength: 0)
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private func add(to album: Album, store: VaultStore) {
        store.add(itemIDs, toAlbum: album.id)
        Haptics.success()
        app.showToast("Added \(MediaDescriptions.itemCount(itemIDs.count)) to \(album.name)")
        finish(added: true)
    }

    private func createAndAdd() {
        guard let store = app.store else { return }
        let name = newAlbumName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        let album = store.createAlbum(named: name)
        newAlbumName = ""
        add(to: album, store: store)
    }

    private func finish(added: Bool) {
        dismiss()
        onFinish(added)
    }
}
