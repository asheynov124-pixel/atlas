// SHARED CONTRACT (signatures) — design tokens and building blocks, owned by the design-shell agent.
// Every screen uses these so the app reads as one object. Look: "obsidian & champagne" —
// near-black graphite surfaces, warm champagne accent, New York (serif) display type, SF Pro for UI,
// generous spacing, Liquid Glass chrome on iOS 26 with material fallbacks on iOS 18–25.

import SwiftUI

enum Theme {
    // Colours
    static let background = Color(red: 0.035, green: 0.035, blue: 0.043)     // #09090B
    static let surface = Color(red: 0.075, green: 0.075, blue: 0.086)        // #131316
    static let surfaceRaised = Color(red: 0.11, green: 0.11, blue: 0.125)    // #1C1C20
    static let hairline = Color.white.opacity(0.08)
    static let accent = Color(red: 0.906, green: 0.784, blue: 0.584)         // champagne #E7C895
    static let accentDeep = Color(red: 0.72, green: 0.58, blue: 0.38)
    static let textPrimary = Color.white.opacity(0.94)
    static let textSecondary = Color.white.opacity(0.62)
    static let textTertiary = Color.white.opacity(0.38)
    static let danger = Color(red: 1.0, green: 0.42, blue: 0.40)
    static let success = Color(red: 0.45, green: 0.86, blue: 0.62)

    // Locality badges
    static let onDevice = Color(red: 0.45, green: 0.86, blue: 0.62)
    static let yourComputer = Color(red: 0.55, green: 0.72, blue: 1.0)
    static let cloud = Color(red: 1.0, green: 0.72, blue: 0.45)

    // Spacing & shape
    static let gutter: CGFloat = 20
    static let corner: CGFloat = 22
    static let cornerSmall: CGFloat = 12
    static let gridSpacing: CGFloat = 2

    // Motion
    static let spring = Animation.spring(response: 0.42, dampingFraction: 0.86)
    static let snappy = Animation.spring(response: 0.28, dampingFraction: 0.9)
}

enum SanctumFont {
    /// Serif display (New York): screen titles, hero numbers.
    static func display(_ size: CGFloat, weight: Font.Weight = .semibold) -> Font { fatalError("unimplemented") }
    static func title(_ size: CGFloat = 22) -> Font { fatalError("unimplemented") }
    static func body(_ size: CGFloat = 16, weight: Font.Weight = .regular) -> Font { fatalError("unimplemented") }
    /// Small caps-style tracking label, e.g. section headers "TODAY".
    static func eyebrow(_ size: CGFloat = 12) -> Font { fatalError("unimplemented") }
    static func mono(_ size: CGFloat = 15) -> Font { fatalError("unimplemented") }
}

extension View {
    /// Liquid Glass on iOS 26+, `.ultraThinMaterial` in a rounded shape before.
    func sanctumGlass(cornerRadius: CGFloat = Theme.corner, interactive: Bool = false) -> some View { fatalError("unimplemented") }
    /// Standard full-screen background (graphite with a faint top glow).
    func sanctumBackground() -> some View { fatalError("unimplemented") }
    /// Card surface with hairline border.
    func sanctumCard(cornerRadius: CGFloat = Theme.corner) -> some View { fatalError("unimplemented") }
}

/// Primary call-to-action (champagne fill) and secondary (glass) buttons.
struct SanctumButtonStyle: ButtonStyle {
    enum Kind { case primary, secondary, destructive, plain }
    var kind: Kind = .primary
    func makeBody(configuration: Configuration) -> some View { fatalError("unimplemented") }
}

/// "Stays on device" / "Your Mac" / "Leaves device" pill.
struct LocalityBadge: View {
    let locality: Locality
    var body: some View { fatalError("unimplemented") }
}

/// Round glass icon button used in toolbars and the viewer.
struct GlassIconButton: View {
    let systemName: String
    var label: String
    var action: () -> Void
    var body: some View { fatalError("unimplemented") }
}

enum Haptics {
    static func tap() { fatalError("unimplemented") }
    static func success() { fatalError("unimplemented") }
    static func warning() { fatalError("unimplemented") }
    static func error() { fatalError("unimplemented") }
}

/// Tiny formatting helpers shared by screens.
enum Format {
    static func bytes(_ count: Int64) -> String { fatalError("unimplemented") }
    static func duration(_ seconds: Double) -> String { fatalError("unimplemented") }
    static func dayHeader(_ date: Date) -> String { fatalError("unimplemented") }   // "Today", "Yesterday", "Tuesday", "14 March 2025"
}
