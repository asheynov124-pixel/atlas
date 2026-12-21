// Pick a photo from inside the vault (never the system library) as the composer's source image.

import SwiftUI

struct VaultPhotoPicker: View {
    let store: VaultStore
    let onPick: (UUID) -> Void

    @Environment(\.dismiss) private var dismiss

    private var photos: [MediaItem] {
        store.library.filter { $0.kind == .photo || $0.kind == .livePhoto }
    }

    var body: some View {
        NavigationStack {
            Group {
                if photos.isEmpty {
                    ContentUnavailableView("No photos yet",
                                           systemImage: "photo.on.rectangle",
                                           description: Text("Import photos into your vault, then come back to edit them here."))
                } else {
                    ScrollView {
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 96), spacing: Theme.gridSpacing)],
                                  spacing: Theme.gridSpacing) {
                            ForEach(photos) { item in
                                Button {
                                    Haptics.tap()
                                    onPick(item.id)
                                    dismiss()
                                } label: {
                                    Color.clear
                                        .aspectRatio(1, contentMode: .fit)
                                        .overlay { VaultThumbnail(itemID: item.id, store: store, cornerRadius: 0) }
                                        .clipped()
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel("Photo from \(item.createdAt.formatted(date: .abbreviated, time: .omitted))")
                            }
                        }
                    }
                }
            }
            .background(Theme.background)
            .navigationTitle("Choose a Photo")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
        .preferredColorScheme(.dark)
    }
}
