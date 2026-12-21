import SwiftUI

/// Square cover with name and count, used for albums.
struct AlbumCard: View {
    let store: VaultStore
    let album: Album
    let coverID: UUID?
    let count: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Color.clear
                .aspectRatio(1, contentMode: .fit)
                .overlay {
                    VaultThumbnailImage(store: store,
                                        itemID: coverID,
                                        placeholder: coverPlaceholder,
                                        fallbackSymbol: album.symbol)
                }
                .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay {
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .strokeBorder(Theme.hairline, lineWidth: 1)
                }
            VStack(alignment: .leading, spacing: 2) {
                Text(album.name)
                    .font(SanctumFont.body(16, weight: .semibold))
                    .foregroundStyle(Theme.textPrimary)
                    .lineLimit(1)
                Text(MediaDescriptions.itemCount(count))
                    .font(SanctumFont.body(13))
                    .foregroundStyle(Theme.textSecondary)
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(album.name), \(MediaDescriptions.itemCount(count))")
        .accessibilityAddTraits(.isButton)
    }

    private var coverPlaceholder: Color {
        if let coverID, let item = store.item(id: coverID) {
            return MediaPlaceholder.color(for: item)
        }
        return Theme.surfaceRaised
    }
}

/// Compact card for a smart collection: tinted symbol, title, count and an optional detail line.
struct SmartCollectionCard: View {
    let store: VaultStore
    let collection: SmartCollection
    let coverID: UUID?
    let count: Int
    var detail: String?

    var body: some View {
        HStack(spacing: 12) {
            ZStack {
                if let coverID, collection != .recentlyDeleted {
                    VaultThumbnailImage(store: store, itemID: coverID)
                        .opacity(0.55)
                }
                Image(systemName: collection.symbol)
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(collection.tint)
                    .shadow(color: .black.opacity(0.4), radius: 4)
            }
            .frame(width: 48, height: 48)
            .background(collection.tint.opacity(0.12))
            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))

            VStack(alignment: .leading, spacing: 2) {
                Text(collection.shortTitle)
                    .font(SanctumFont.body(15, weight: .semibold))
                    .foregroundStyle(collection == .breakIns ? Theme.danger : Theme.textPrimary)
                    .lineLimit(2)
                    .minimumScaleFactor(0.9)
                Text(detail ?? MediaDescriptions.itemCount(count))
                    .font(SanctumFont.body(12))
                    .foregroundStyle(Theme.textSecondary)
                    .lineLimit(2)
            }
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .fill(collection == .breakIns ? Theme.danger.opacity(0.10) : Theme.surface)
        }
        .overlay {
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .strokeBorder(collection == .breakIns ? Theme.danger.opacity(0.35) : Theme.hairline, lineWidth: 1)
        }
        .opacity(isDimmed ? 0.55 : 1)
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(collection.title), \(detail ?? MediaDescriptions.itemCount(count))")
        .accessibilityAddTraits(.isButton)
    }

    /// Recently Deleted stays visible when empty, quietly.
    private var isDimmed: Bool {
        count == 0 && collection == .recentlyDeleted
    }
}
