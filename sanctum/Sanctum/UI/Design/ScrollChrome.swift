import SwiftUI

extension Theme {
    /// Extra room under the last row of a tab's scroll view, on top of the safe area, so the final line
    /// (a footnote, the last grid row) clears the floating tab bar instead of resting under its glass.
    static let tabBarScrollClearance: CGFloat = 28
    /// How far the top scroll-edge scrim reaches below the floating controls it sits behind.
    static let scrollEdgeFadeBelow: CGFloat = 32
}

extension View {
    /// Shared bottom inset for scroll views inside a tab. Apply to the `ScrollView` itself.
    func tabBarScrollClearance() -> some View {
        contentMargins(.bottom, Theme.tabBarScrollClearance, for: .scrollContent)
    }
}

/// Top scroll-edge treatment behind floating glass controls: a blur that fades out downwards with a
/// graphite scrim over it, from under the status bar to a little below the controls. Content scrolling
/// up softens into the background instead of colliding with the pills.
///
/// Use as `.background(alignment: .top) { TopScrollEdgeScrim() }` on the floating bar.
struct TopScrollEdgeScrim: View {
    var fadeBelow: CGFloat = Theme.scrollEdgeFadeBelow

    var body: some View {
        ZStack {
            Rectangle()
                .fill(.ultraThinMaterial)
                .mask {
                    LinearGradient(stops: [.init(color: .black, location: 0),
                                           .init(color: .black, location: 0.55),
                                           .init(color: .black.opacity(0), location: 1)],
                                   startPoint: .top, endPoint: .bottom)
                }
            LinearGradient(stops: [.init(color: Theme.background.opacity(0.94), location: 0),
                                   .init(color: Theme.background.opacity(0.78), location: 0.5),
                                   .init(color: Theme.background.opacity(0), location: 1)],
                           startPoint: .top, endPoint: .bottom)
        }
        .padding(.bottom, -fadeBelow)
        .ignoresSafeArea(edges: .top)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
