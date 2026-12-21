import SwiftUI
import UIKit

/// A decrypted thumbnail that appears instantly from the store's memory cache, or fades in once decoded.
/// Shows the placeholder colour (and an optional symbol) until then.
struct VaultThumbnailImage: View {
    let store: VaultStore
    let itemID: UUID?
    var placeholder: Color
    var fallbackSymbol: String?

    @State private var image: UIImage?

    init(store: VaultStore, itemID: UUID?, placeholder: Color = Theme.surfaceRaised, fallbackSymbol: String? = nil) {
        self.store = store
        self.itemID = itemID
        self.placeholder = placeholder
        self.fallbackSymbol = fallbackSymbol
        _image = State(initialValue: itemID.flatMap { store.cachedThumbnail(for: $0) })
    }

    var body: some View {
        Rectangle()
            .fill(placeholder)
            .overlay {
                if let image {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                        .transition(.opacity)
                } else if let fallbackSymbol {
                    Image(systemName: fallbackSymbol)
                        .font(.system(size: 20, weight: .medium))
                        .foregroundStyle(Theme.textTertiary)
                }
            }
            .clipped()
            .task(id: itemID) { await load() }
    }

    private func load() async {
        guard let itemID else {
            image = nil
            return
        }
        if let cached = store.cachedThumbnail(for: itemID) {
            image = cached
            return
        }
        let loaded = await store.thumbnail(for: itemID)
        guard !Task.isCancelled else { return }
        withAnimation(.easeOut(duration: 0.18)) { image = loaded }
    }
}
