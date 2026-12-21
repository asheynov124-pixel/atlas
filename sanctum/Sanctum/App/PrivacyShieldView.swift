import SwiftUI

/// Opaque, blurred obsidian cover shown in the app switcher, under Control Centre and while the screen
/// is being recorded or mirrored. Appears without animation so snapshots never catch content.
struct PrivacyShieldView: View {
    var isScreenCaptured: Bool = false

    var body: some View {
        ZStack {
            Rectangle().fill(.ultraThinMaterial)
            Theme.background.opacity(0.92)
            RadialGradient(
                colors: [Theme.accent.opacity(0.08), .clear],
                center: .center,
                startRadius: 0,
                endRadius: 320
            )
            VStack(spacing: 18) {
                SanctumMark(size: 88)
                if isScreenCaptured {
                    Text("Hidden while your screen is recorded or mirrored")
                        .font(SanctumFont.body(15))
                        .foregroundStyle(Theme.textSecondary)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 40)
                }
            }
        }
        .ignoresSafeArea()
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Text("Sanctum is hidden"))
    }
}
