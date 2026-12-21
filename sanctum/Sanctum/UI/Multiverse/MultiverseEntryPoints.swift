// Entry points into Multiverse from the rest of the app. Each hook in docs/integration/INTEGRATION-multiverse.md
// inserts one of these, so the core files only gain a line or two.

import SwiftUI

enum MultiverseLaunch {
    /// Whether the viewer should offer Multiverse for an item (stills only, not from the trash).
    static func canStart(from item: MediaItem) -> Bool {
        (item.kind == .photo || item.kind == .livePhoto) && !item.isTrashed
    }

    /// Opens Multiverse, closing any other sheet first so the cover never fights another presentation.
    @MainActor
    static func open(seed: UUID?, app: AppModel) {
        guard app.sheet != nil else {
            app.sheet = .multiverse(seed)
            return
        }
        app.sheet = nil
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(450))
            app.sheet = .multiverse(seed)
        }
    }
}

/// Studio home card: "One prompt, four universes". Insert below the hero card.
struct MultiverseStudioCard: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        Button {
            Haptics.tap()
            MultiverseLaunch.open(seed: nil, app: app)
        } label: {
            HStack(alignment: .center, spacing: 16) {
                MultiverseMiniPortal()
                VStack(alignment: .leading, spacing: 4) {
                    Text("Multiverse")
                        .font(SanctumFont.title(18))
                        .foregroundStyle(Theme.textPrimary)
                    Text("One prompt, up to four AIs side by side. Keep the winner or fork it.")
                        .font(SanctumFont.body(14))
                        .foregroundStyle(Theme.textSecondary)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(Theme.textTertiary)
                    .accessibilityHidden(true)
            }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .sanctumCard()
            .contentShape(RoundedRectangle(cornerRadius: Theme.corner, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Multiverse")
        .accessibilityHint("Send one prompt to several Studio providers and compare the results")
        .accessibilityIdentifier(AXID.studioMultiverseCard)
    }
}

/// Four small tiles in a 2×2 grid, tinted by locality: the card's glyph.
private struct MultiverseMiniPortal: View {
    var body: some View {
        let tints: [Color] = [Theme.onDevice, Theme.yourComputer, Theme.cloud, Theme.accent]
        VStack(spacing: 4) {
            HStack(spacing: 4) {
                tile(tints[0])
                tile(tints[1])
            }
            HStack(spacing: 4) {
                tile(tints[2])
                tile(tints[3])
            }
        }
        .padding(6)
        .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Theme.surfaceRaised))
        .accessibilityHidden(true)
    }

    private func tile(_ tint: Color) -> some View {
        RoundedRectangle(cornerRadius: 5, style: .continuous)
            .fill(tint.opacity(0.28))
            .overlay(RoundedRectangle(cornerRadius: 5, style: .continuous).strokeBorder(tint.opacity(0.6), lineWidth: 1))
            .frame(width: 18, height: 18)
    }
}
