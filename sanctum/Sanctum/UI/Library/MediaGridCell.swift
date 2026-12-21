import SwiftUI

/// One square grid cell. Holds only plain data (no closures) so SwiftUI can skip re-rendering
/// cells whose inputs did not change.
struct MediaGridCell: View {
    let store: VaultStore
    let item: MediaItem
    let isSelecting: Bool
    let isSelected: Bool
    /// Very small cells (7 columns) drop text badges and keep icons only.
    let isDense: Bool
    let caption: String?

    var body: some View {
        VaultThumbnailImage(store: store,
                            itemID: item.id,
                            placeholder: MediaPlaceholder.color(for: item),
                            fallbackSymbol: item.kind == .audio ? "waveform" : nil)
            .aspectRatio(1, contentMode: .fit)
            .overlay { badges }
            .overlay { selectionOverlay }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(accessibilityText)
            .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : [.isButton])
    }

    // MARK: Badges

    private var hasBottomBadges: Bool {
        item.isFavorite || bottomTrailingText != nil
    }

    private var bottomTrailingText: String? {
        if let caption { return caption }
        if isSelecting || isDense { return nil }
        if item.kind == .video || item.kind == .audio, let duration = item.duration {
            return Format.duration(duration)
        }
        return nil
    }

    @ViewBuilder
    private var badges: some View {
        let topLeading = topLeadingSymbol
        let studio = MediaDescriptions.isStudio(item)
        if topLeading != nil || studio || hasBottomBadges {
            ZStack {
                if hasBottomBadges {
                    LinearGradient(colors: [.clear, .black.opacity(0.45)], startPoint: .center, endPoint: .bottom)
                }
                VStack(spacing: 0) {
                    HStack(spacing: 0) {
                        if let topLeading { badgeIcon(topLeading) }
                        Spacer(minLength: 0)
                        if studio { badgeIcon("sparkles").foregroundStyle(Theme.accent) }
                    }
                    Spacer(minLength: 0)
                    HStack(spacing: 4) {
                        if item.isFavorite { badgeIcon("heart.fill") }
                        Spacer(minLength: 0)
                        if let text = bottomTrailingText {
                            Text(text)
                                .font(.system(size: 11, weight: .semibold).monospacedDigit())
                                .lineLimit(1)
                                .shadow(color: .black.opacity(0.4), radius: 1)
                        }
                    }
                }
                .padding(isDense ? 3 : 5)
                .foregroundStyle(.white)
            }
            .allowsHitTesting(false)
        }
    }

    private var topLeadingSymbol: String? {
        switch item.kind {
        case .livePhoto: return "livephoto"
        case .gif: return isDense ? nil : "square.stack.3d.forward.dottedline"
        case .video: return isDense ? "video.fill" : nil
        case .audio: return "waveform"
        case .photo: return nil
        }
    }

    private func badgeIcon(_ name: String) -> some View {
        Image(systemName: name)
            .font(.system(size: isDense ? 9 : 11, weight: .semibold))
            .shadow(color: .black.opacity(0.45), radius: 1)
    }

    // MARK: Selection

    @ViewBuilder
    private var selectionOverlay: some View {
        if isSelecting {
            ZStack(alignment: .bottomTrailing) {
                if isSelected { Color.black.opacity(0.28) }
                Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: isDense ? 16 : 21, weight: .semibold))
                    .symbolRenderingMode(.palette)
                    .foregroundStyle(isSelected ? Theme.background : Color.white,
                                     isSelected ? Theme.accent : Color.black.opacity(0.15))
                    .shadow(color: .black.opacity(0.35), radius: 2)
                    .padding(isDense ? 3 : 5)
            }
            .allowsHitTesting(false)
        }
    }

    private var accessibilityText: String {
        var parts = [MediaDescriptions.kindName(item.kind),
                     item.createdAt.formatted(date: .abbreviated, time: .shortened)]
        if item.isFavorite { parts.append("Favourite") }
        if MediaDescriptions.isStudio(item) { parts.append("Studio") }
        if let duration = item.duration, item.kind == .video || item.kind == .audio {
            parts.append(Format.duration(duration))
        }
        if let caption { parts.append(caption) }
        return parts.joined(separator: ", ")
    }
}
