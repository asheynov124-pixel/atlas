import SwiftUI

/// The Sanctum mark: a champagne arch (a doorway into a sanctuary) with a keyhole inside.
struct SanctumMark: View {
    var size: CGFloat = 72

    var body: some View {
        let archWidth = size * 0.62
        let archHeight = size * 0.82
        let line = max(1.5, size * 0.05)
        ZStack {
            UnevenRoundedRectangle(
                cornerRadii: RectangleCornerRadii(
                    topLeading: archWidth / 2,
                    bottomLeading: size * 0.04,
                    bottomTrailing: size * 0.04,
                    topTrailing: archWidth / 2
                ),
                style: .circular
            )
            .stroke(
                LinearGradient(
                    colors: [Theme.accent, Theme.accentDeep],
                    startPoint: .top,
                    endPoint: .bottom
                ),
                lineWidth: line
            )
            .frame(width: archWidth - line, height: archHeight - line)

            VStack(spacing: -size * 0.02) {
                Circle()
                    .fill(Theme.accent)
                    .frame(width: size * 0.13, height: size * 0.13)
                Capsule()
                    .fill(Theme.accent)
                    .frame(width: size * 0.055, height: size * 0.17)
            }
            .offset(y: size * 0.08)
        }
        .frame(width: size, height: size)
        .shadow(color: Theme.accent.opacity(0.25), radius: size * 0.18)
        .accessibilityHidden(true)
    }
}
