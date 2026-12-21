// SHARED CONTRACT (signatures) — design tokens and building blocks, owned by the design-shell agent.
// Every screen uses these so the app reads as one object. Look: "obsidian & champagne" —
// near-black graphite surfaces, warm champagne accent, New York (serif) display type, SF Pro for UI,
// generous spacing, Liquid Glass chrome on iOS 26 with material fallbacks on iOS 18–25.

import SwiftUI
import UIKit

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
    static func display(_ size: CGFloat, weight: Font.Weight = .semibold) -> Font {
        .system(size: size, weight: weight, design: .serif)
    }
    static func title(_ size: CGFloat = 22) -> Font {
        .system(size: scaled(size, maxFactor: 1.4), weight: .semibold, design: .serif)
    }
    static func body(_ size: CGFloat = 16, weight: Font.Weight = .regular) -> Font {
        .system(size: scaled(size, maxFactor: 1.6), weight: weight)
    }
    /// Small caps-style tracking label, e.g. section headers "TODAY". Callers apply tracking
    /// (or use `Eyebrow`, which uppercases and tracks for you).
    static func eyebrow(_ size: CGFloat = 12) -> Font {
        .system(size: scaled(size, maxFactor: 1.5), weight: .semibold)
    }
    static func mono(_ size: CGFloat = 15) -> Font {
        .system(size: scaled(size, maxFactor: 1.4), weight: .medium, design: .monospaced)
    }

    /// Follows the user's Dynamic Type setting, capped so fixed-size chrome never explodes.
    private static func scaled(_ size: CGFloat, maxFactor: CGFloat) -> CGFloat {
        let value = UIFontMetrics.default.scaledValue(for: size)
        return min(max(value, size * 0.85), size * maxFactor)
    }
}

extension View {
    /// Liquid Glass on iOS 26+, `.ultraThinMaterial` in a rounded shape before.
    func sanctumGlass(cornerRadius: CGFloat = Theme.corner, interactive: Bool = false) -> some View {
        modifier(SanctumGlassModifier(cornerRadius: cornerRadius, interactive: interactive))
    }
    /// Standard full-screen background (graphite with a faint top glow).
    func sanctumBackground() -> some View {
        background {
            ZStack {
                Theme.background
                RadialGradient(
                    colors: [Theme.accent.opacity(0.06), Theme.accent.opacity(0)],
                    center: .top,
                    startRadius: 0,
                    endRadius: 560
                )
            }
            .ignoresSafeArea()
        }
    }
    /// Card surface with hairline border.
    func sanctumCard(cornerRadius: CGFloat = Theme.corner) -> some View {
        background(Theme.surface, in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .strokeBorder(Theme.hairline, lineWidth: 1)
            )
    }
}

private struct SanctumGlassModifier: ViewModifier {
    let cornerRadius: CGFloat
    let interactive: Bool

    @ViewBuilder
    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            let glass: Glass = interactive ? Glass.regular.interactive() : Glass.regular
            content.glassEffect(glass, in: .rect(cornerRadius: cornerRadius))
        } else {
            content
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                        .strokeBorder(Theme.hairline, lineWidth: 1)
                )
        }
    }
}

/// Primary call-to-action (champagne fill) and secondary (glass) buttons.
struct SanctumButtonStyle: ButtonStyle {
    enum Kind { case primary, secondary, destructive, plain }
    var kind: Kind = .primary
    func makeBody(configuration: Configuration) -> some View {
        SanctumButtonBody(kind: kind, label: configuration.label, isPressed: configuration.isPressed)
    }
}

private struct SanctumButtonBody: View {
    let kind: SanctumButtonStyle.Kind
    let label: ButtonStyleConfiguration.Label
    let isPressed: Bool
    @Environment(\.isEnabled) private var isEnabled

    private static let height: CGFloat = 54

    var body: some View {
        styled
            .contentShape(Capsule())
            .scaleEffect(isPressed ? 0.97 : 1)
            .opacity(isEnabled ? 1 : 0.4)
            .animation(Theme.snappy, value: isPressed)
    }

    @ViewBuilder
    private var styled: some View {
        switch kind {
        case .primary:
            label
                .font(SanctumFont.body(17, weight: .semibold))
                .foregroundStyle(Color.black)
                .padding(.horizontal, 24)
                .frame(maxWidth: .infinity, minHeight: Self.height)
                .background(Capsule().fill(isPressed ? Theme.accentDeep : Theme.accent))
        case .secondary:
            label
                .font(SanctumFont.body(17, weight: .semibold))
                .foregroundStyle(Theme.textPrimary)
                .padding(.horizontal, 24)
                .frame(maxWidth: .infinity, minHeight: Self.height)
                .sanctumGlass(cornerRadius: Self.height / 2, interactive: true)
        case .destructive:
            label
                .font(SanctumFont.body(17, weight: .semibold))
                .foregroundStyle(Theme.danger)
                .padding(.horizontal, 24)
                .frame(maxWidth: .infinity, minHeight: Self.height)
                .background(Capsule().fill(Theme.danger.opacity(isPressed ? 0.24 : 0.14)))
                .overlay(Capsule().strokeBorder(Theme.danger.opacity(0.28), lineWidth: 1))
        case .plain:
            label
                .font(SanctumFont.body(16, weight: .medium))
                .foregroundStyle(Theme.accent.opacity(isPressed ? 0.7 : 1))
                .padding(.horizontal, 12)
                .frame(minHeight: 44)
        }
    }
}

/// "Stays on device" / "Your Mac" / "Leaves device" pill.
struct LocalityBadge: View {
    let locality: Locality
    var body: some View {
        HStack(spacing: 6) {
            Circle()
                .fill(color)
                .frame(width: 6, height: 6)
            Text(title)
                .font(SanctumFont.eyebrow(11))
                .foregroundStyle(color)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(Capsule().fill(color.opacity(0.12)))
        .overlay(Capsule().strokeBorder(color.opacity(0.25), lineWidth: 1))
        .accessibilityElement(children: .combine)
    }

    private var title: String {
        switch locality {
        case .onDevice: return "Stays on device"
        case .yourComputer: return "Your Mac"
        case .cloud: return "Leaves device"
        }
    }

    private var color: Color {
        switch locality {
        case .onDevice: return Theme.onDevice
        case .yourComputer: return Theme.yourComputer
        case .cloud: return Theme.cloud
        }
    }
}

/// Round glass icon button used in toolbars and the viewer.
struct GlassIconButton: View {
    let systemName: String
    var label: String
    var action: () -> Void
    var body: some View {
        Button {
            Haptics.tap()
            action()
        } label: {
            Image(systemName: systemName)
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(Theme.textPrimary)
                .frame(width: 44, height: 44)
                .contentShape(Circle())
                .sanctumGlass(cornerRadius: 22, interactive: true)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(label))
    }
}

enum Haptics {
    static func tap() { perform { UIImpactFeedbackGenerator(style: .light).impactOccurred() } }
    static func success() { perform { UINotificationFeedbackGenerator().notificationOccurred(.success) } }
    static func warning() { perform { UINotificationFeedbackGenerator().notificationOccurred(.warning) } }
    static func error() { perform { UINotificationFeedbackGenerator().notificationOccurred(.error) } }

    /// Feedback generators are main-actor objects; callable from anywhere.
    private static func perform(_ body: @escaping @MainActor @Sendable () -> Void) {
        if Thread.isMainThread {
            MainActor.assumeIsolated { body() }
        } else {
            Task { @MainActor in body() }
        }
    }
}

/// Tiny formatting helpers shared by screens.
enum Format {
    static func bytes(_ count: Int64) -> String {
        ByteCountFormatter.string(fromByteCount: max(count, 0), countStyle: .file)
    }

    /// "0:07", "4:32", "1:02:09".
    static func duration(_ seconds: Double) -> String {
        guard seconds.isFinite, seconds > 0 else { return "0:00" }
        let total = Int(seconds.rounded())
        let hours = total / 3600
        let minutes = (total % 3600) / 60
        let secs = total % 60
        if hours > 0 {
            return String(format: "%d:%02d:%02d", hours, minutes, secs)
        }
        return String(format: "%d:%02d", minutes, secs)
    }

    /// "Today", "Yesterday", "Tuesday", "14 March", "14 March 2025".
    static func dayHeader(_ date: Date) -> String {
        let calendar = Calendar.current
        let now = Date()
        if calendar.isDateInToday(date) { return "Today" }
        if calendar.isDateInYesterday(date) { return "Yesterday" }
        let startOfDate = calendar.startOfDay(for: date)
        let startOfToday = calendar.startOfDay(for: now)
        if let days = calendar.dateComponents([.day], from: startOfDate, to: startOfToday).day,
           days > 0, days < 7 {
            return weekdayFormatter.string(from: date)
        }
        if calendar.isDate(date, equalTo: now, toGranularity: .year) {
            return dayMonthFormatter.string(from: date)
        }
        return fullDateFormatter.string(from: date)
    }

    private static let weekdayFormatter: DateFormatter = makeFormatter(template: "EEEE")
    private static let dayMonthFormatter: DateFormatter = makeFormatter(template: "dMMMM")
    private static let fullDateFormatter: DateFormatter = makeFormatter(template: "dMMMMyyyy")

    private static func makeFormatter(template: String) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.locale = Locale.current
        formatter.setLocalizedDateFormatFromTemplate(template)
        return formatter
    }
}
