import SwiftUI

/// Actions offered by the viewer's bottom bar.
enum ViewerAction {
    case share, favorite, edit, studio, multiverse, bringToLife, info, delete, restore, deleteForever
}

/// Top glass bar: close, date/time and source, and the Live Photo play button.
struct ViewerTopBar: View {
    let item: MediaItem
    let onClose: () -> Void
    let onPlayLive: (() -> Void)?

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            GlassIconButton(systemName: "xmark", label: "Close") { onClose() }
                .accessibilityIdentifier(AXID.viewerClose)

            Spacer(minLength: 0)

            VStack(spacing: 1) {
                Text(Format.dayHeader(item.createdAt))
                    .font(SanctumFont.body(15, weight: .semibold))
                    .foregroundStyle(Theme.textPrimary)
                Text(subtitle)
                    .font(SanctumFont.body(12))
                    .foregroundStyle(Theme.textSecondary)
            }
            .lineLimit(1)
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
            .frame(minHeight: 44)
            .sanctumGlass(cornerRadius: 22)
            .accessibilityElement(children: .combine)

            Spacer(minLength: 0)

            if let onPlayLive {
                GlassIconButton(systemName: "livephoto", label: "Play Live Photo") { onPlayLive() }
            } else {
                Color.clear.frame(width: 44, height: 44).accessibilityHidden(true)
            }
        }
        .padding(.horizontal, Theme.gutter)
        .padding(.top, 4)
        .background(alignment: .top) {
            LinearGradient(colors: [.black.opacity(0.55), .clear], startPoint: .top, endPoint: .bottom)
                .frame(height: 140)
                .ignoresSafeArea(edges: .top)
                .allowsHitTesting(false)
        }
    }

    private var subtitle: String {
        // Place names would need reverse geocoding on Apple's servers, which would send the photo's
        // coordinates off the device; the info sheet shows the raw coordinates instead.
        let time = item.createdAt.formatted(date: .omitted, time: .shortened)
        return "\(time) · \(MediaDescriptions.sourceName(item.source))"
    }
}

/// Bottom glass bar: Share, Favourite, Edit, Studio, Info, Delete (or Restore / Delete Forever in the trash).
struct ViewerBottomBar: View {
    let item: MediaItem
    let context: ViewerListContext
    let isBusy: Bool
    let onAction: (ViewerAction) -> Void

    var body: some View {
        VStack(alignment: .trailing, spacing: 12) {
            if context == .standard, BringToLifeButton.canBringToLife(item) {
                BringToLifeButton { onAction(.bringToLife) }
            }
            bar
        }
        .disabled(isBusy)
        .padding(.horizontal, Theme.gutter)
        .padding(.bottom, 6)
        .background(alignment: .bottom) {
            LinearGradient(colors: [.clear, .black.opacity(0.5)], startPoint: .top, endPoint: .bottom)
                .frame(height: 150)
                .ignoresSafeArea(edges: .bottom)
                .allowsHitTesting(false)
        }
    }

    private var bar: some View {
        HStack(spacing: 0) {
            switch context {
            case .standard:
                button("square.and.arrow.up", "Share", .share)
                Spacer(minLength: 4)
                button(item.isFavorite ? "heart.fill" : "heart", item.isFavorite ? "Unfavourite" : "Favourite", .favorite)
                    .accessibilityIdentifier(AXID.viewerFavorite)
                Spacer(minLength: 4)
                if isEditable {
                    button("slider.horizontal.3", "Edit", .edit)
                        .accessibilityIdentifier(AXID.viewerEdit)
                    Spacer(minLength: 4)
                }
                button("sparkles", "Open in Studio", .studio)
                    // Long-press: Multiverse runs the same prompt through every connected AI.
                    .contextMenu {
                        Button { onAction(.studio) } label: {
                            Label("Open in Studio", systemImage: "sparkles")
                        }
                        if MultiverseLaunch.canStart(from: item) {
                            Button { onAction(.multiverse) } label: {
                                Label("Multiverse: try every AI", systemImage: "square.grid.2x2")
                            }
                            .accessibilityIdentifier(AXID.viewerMultiverse)
                        }
                    }
                    .accessibilityAction(named: "Multiverse") {
                        if MultiverseLaunch.canStart(from: item) { onAction(.multiverse) }
                    }
                Spacer(minLength: 4)
                button("info.circle", "Info", .info)
                    .accessibilityIdentifier(AXID.viewerInfo)
                Spacer(minLength: 4)
                button("trash", "Delete", .delete)
            case .trash:
                button("arrow.uturn.backward", "Restore", .restore)
                Spacer(minLength: 4)
                button("info.circle", "Info", .info)
                    .accessibilityIdentifier(AXID.viewerInfo)
                Spacer(minLength: 4)
                button("trash.slash", "Delete Forever", .deleteForever)
            }
        }
    }

    private var isEditable: Bool {
        item.kind == .photo || item.kind == .livePhoto || item.kind == .video
    }

    private func button(_ symbol: String, _ label: String, _ action: ViewerAction) -> some View {
        GlassIconButton(systemName: symbol, label: label) { onAction(action) }
    }
}
