import SwiftUI
import UIKit

/// A decrypted thumbnail for the cleanup screens (cache peek first, then decoded off the main actor).
struct CleanupThumbnail: View {
    let store: VaultStore
    let itemID: UUID
    var cornerRadius: CGFloat = Theme.cornerSmall

    @State private var image: UIImage?

    init(store: VaultStore, itemID: UUID, cornerRadius: CGFloat = Theme.cornerSmall) {
        self.store = store
        self.itemID = itemID
        self.cornerRadius = cornerRadius
        _image = State(initialValue: store.cachedThumbnail(for: itemID))
    }

    var body: some View {
        RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
            .fill(placeholder)
            .overlay {
                if let image {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                        .transition(.opacity)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            .task(id: itemID) {
                if let cached = store.cachedThumbnail(for: itemID) {
                    image = cached
                    return
                }
                let loaded = await store.thumbnail(for: itemID)
                guard !Task.isCancelled else { return }
                withAnimation(.easeOut(duration: 0.18)) { image = loaded }
            }
            .accessibilityHidden(true)
    }

    private var placeholder: Color {
        guard let hex = store.item(id: itemID)?.placeholderHex else { return Theme.surfaceRaised }
        return Color(cleanupHex: hex) ?? Theme.surfaceRaised
    }
}

extension Color {
    /// "#RRGGBB" → Color; nil for anything else.
    init?(cleanupHex hex: String) {
        var text = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.hasPrefix("#") { text.removeFirst() }
        guard text.count == 6, let value = UInt32(text, radix: 16) else { return nil }
        self.init(red: Double((value >> 16) & 0xFF) / 255,
                  green: Double((value >> 8) & 0xFF) / 255,
                  blue: Double(value & 0xFF) / 255)
    }
}

/// One summary number ("Duplicates · 12").
struct CleanupSummaryTile: View {
    let title: String
    let value: String
    let systemImage: String
    var isHighlighted: Bool = false
    let action: () -> Void

    var body: some View {
        Button {
            Haptics.tap()
            action()
        } label: {
            VStack(alignment: .leading, spacing: 10) {
                Image(systemName: systemImage)
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(isHighlighted ? Theme.accent : Theme.textSecondary)
                Text(value)
                    .font(SanctumFont.display(26))
                    .foregroundStyle(Theme.textPrimary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text(title)
                    .font(SanctumFont.body(14, weight: .medium))
                    .foregroundStyle(Theme.textSecondary)
                    .lineLimit(2)
            }
            .frame(maxWidth: .infinity, minHeight: 112, alignment: .topLeading)
            .padding(16)
            .sanctumCard(cornerRadius: Theme.cornerSmall)
            .contentShape(RoundedRectangle(cornerRadius: Theme.cornerSmall, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("\(title), \(value)"))
        .accessibilityAddTraits(.isButton)
    }
}

/// Small champagne capsule marking the suggested keeper.
struct KeeperBadge: View {
    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: "star.fill")
                .font(.system(size: 9, weight: .bold))
            Text("Best")
                .font(SanctumFont.eyebrow(11))
        }
        .foregroundStyle(Color.black)
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(Capsule().fill(Theme.accent))
        .accessibilityHidden(true)
    }
}

/// Bottom glass banner with an Undo button. Disappears on its own after a few seconds.
struct CleanupUndoBanner: View {
    let message: String
    let onUndo: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "trash")
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(Theme.textSecondary)
            Text(message)
                .font(SanctumFont.body(15, weight: .semibold))
                .foregroundStyle(Theme.textPrimary)
                .lineLimit(2)
            Spacer(minLength: 8)
            Button {
                Haptics.success()
                onUndo()
            } label: {
                Text("Undo")
                    .font(SanctumFont.body(15, weight: .semibold))
                    .foregroundStyle(Theme.accent)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint(Text("Brings the items back from Recently Deleted"))
        }
        .padding(.leading, 18)
        .padding(.trailing, 10)
        .padding(.vertical, 6)
        .sanctumGlass(cornerRadius: 26)
        .shadow(color: .black.opacity(0.35), radius: 18, y: 8)
        .padding(.horizontal, Theme.gutter)
        .padding(.bottom, 12)
    }
}

/// Opens an item in the library's viewer, the way other screens do it.
@MainActor
enum CleanupNavigation {
    static func open(_ id: UUID, app: AppModel) {
        app.selectedTab = .library
        NotificationCenter.default.post(name: Notification.Name("sanctum.openItem"), object: id)
    }
}
