import SwiftUI

/// Slow-drifting 3×3 mesh gradient used as cinematic backdrop art (onboarding, lock screen).
/// Static when Reduce Motion is on, or under `-SanctumStillMotion` (UI tests).
struct AmbientGradient: View {
    var palette: AmbientPalette = .dusk
    /// Seconds for one full drift cycle. Long on purpose: it should feel like weather, not animation.
    var period: Double = 28

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let still = reduceMotion || MotionPolicy.isStill
        TimelineView(.animation(minimumInterval: 1.0 / 30.0, paused: still)) { context in
            let phase = still ? 0.9 : context.date.timeIntervalSinceReferenceDate / period * 2 * .pi
            MeshGradient(
                width: 3,
                height: 3,
                points: Self.points(phase: phase),
                colors: palette.colors,
                background: Theme.background,
                smoothsColors: true
            )
        }
        .overlay {
            // Keeps text legible and the bottom edge melting into obsidian.
            LinearGradient(
                colors: [Theme.background.opacity(0.0), Theme.background.opacity(0.55), Theme.background],
                startPoint: .center,
                endPoint: .bottom
            )
        }
        .ignoresSafeArea()
        .accessibilityHidden(true)
    }

    private static func points(phase: Double) -> [SIMD2<Float>] {
        func wobble(_ base: Float, _ amplitude: Float, _ offset: Double) -> Float {
            base + amplitude * Float(sin(phase + offset))
        }
        return [
            SIMD2(0, 0), SIMD2(wobble(0.5, 0.12, 0.0), 0), SIMD2(1, 0),
            SIMD2(0, wobble(0.45, 0.10, 1.3)),
            SIMD2(wobble(0.5, 0.14, 2.1), wobble(0.48, 0.12, 0.7)),
            SIMD2(1, wobble(0.55, 0.10, 2.9)),
            SIMD2(0, 1), SIMD2(wobble(0.5, 0.12, 4.0), 1), SIMD2(1, 1),
        ]
    }
}

/// Nine colours (row-major, top to bottom) for `AmbientGradient`.
struct AmbientPalette: Equatable {
    let colors: [Color]

    static let dusk = AmbientPalette(colors: [
        Color(red: 0.16, green: 0.10, blue: 0.20), Color(red: 0.42, green: 0.24, blue: 0.22), Color(red: 0.14, green: 0.09, blue: 0.16),
        Color(red: 0.10, green: 0.07, blue: 0.13), Color(red: 0.62, green: 0.44, blue: 0.28), Color(red: 0.20, green: 0.11, blue: 0.14),
        Color(red: 0.04, green: 0.04, blue: 0.05), Color(red: 0.07, green: 0.06, blue: 0.07), Color(red: 0.04, green: 0.04, blue: 0.05),
    ])

    static let champagne = AmbientPalette(colors: [
        Color(red: 0.10, green: 0.09, blue: 0.08), Color(red: 0.36, green: 0.29, blue: 0.20), Color(red: 0.12, green: 0.10, blue: 0.09),
        Color(red: 0.08, green: 0.07, blue: 0.07), Color(red: 0.55, green: 0.45, blue: 0.30), Color(red: 0.09, green: 0.08, blue: 0.08),
        Color(red: 0.04, green: 0.04, blue: 0.04), Color(red: 0.06, green: 0.05, blue: 0.05), Color(red: 0.04, green: 0.04, blue: 0.04),
    ])

    static let night = AmbientPalette(colors: [
        Color(red: 0.05, green: 0.07, blue: 0.14), Color(red: 0.14, green: 0.18, blue: 0.34), Color(red: 0.06, green: 0.06, blue: 0.12),
        Color(red: 0.05, green: 0.05, blue: 0.10), Color(red: 0.26, green: 0.27, blue: 0.44), Color(red: 0.08, green: 0.06, blue: 0.12),
        Color(red: 0.03, green: 0.03, blue: 0.05), Color(red: 0.05, green: 0.05, blue: 0.07), Color(red: 0.03, green: 0.03, blue: 0.05),
    ])

    static let ember = AmbientPalette(colors: [
        Color(red: 0.14, green: 0.06, blue: 0.06), Color(red: 0.46, green: 0.20, blue: 0.12), Color(red: 0.16, green: 0.07, blue: 0.08),
        Color(red: 0.09, green: 0.05, blue: 0.06), Color(red: 0.70, green: 0.42, blue: 0.22), Color(red: 0.12, green: 0.06, blue: 0.06),
        Color(red: 0.04, green: 0.03, blue: 0.04), Color(red: 0.06, green: 0.05, blue: 0.05), Color(red: 0.04, green: 0.03, blue: 0.04),
    ])
}
