// The share sheet card: obsidian surface, champagne aperture mark, a progress ring while sealing,
// then a short confirmation. Self-contained colours (a copy of the few Theme values it needs),
// because the extension shares no app code except InboxContracts.swift.

import SwiftUI
import CoreGraphics
import Foundation

enum ShareTheme {
    static let background = Color(red: 0.035, green: 0.035, blue: 0.043)     // #09090B
    static let surface = Color(red: 0.075, green: 0.075, blue: 0.086)        // #131316
    static let surfaceRaised = Color(red: 0.11, green: 0.11, blue: 0.125)    // #1C1C20
    static let hairline = Color.white.opacity(0.08)
    static let track = Color.white.opacity(0.10)
    static let accent = Color(red: 0.906, green: 0.784, blue: 0.584)         // champagne #E7C895
    static let accentDeep = Color(red: 0.72, green: 0.58, blue: 0.38)
    static let textPrimary = Color.white.opacity(0.94)
    static let textSecondary = Color.white.opacity(0.62)
    static let textTertiary = Color.white.opacity(0.38)
    static let danger = Color(red: 1.0, green: 0.42, blue: 0.40)
    static let success = Color(red: 0.45, green: 0.86, blue: 0.62)
    static let spring = Animation.spring(response: 0.42, dampingFraction: 0.86)
}

struct ShareView: View {
    let model: ShareModel
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            ShareTheme.background.ignoresSafeArea()
            RadialGradient(
                colors: [ShareTheme.accent.opacity(0.07), ShareTheme.accent.opacity(0)],
                center: .top,
                startRadius: 0,
                endRadius: 520
            )
            .ignoresSafeArea()

            ScrollView {
                card
                    .frame(maxWidth: 440)
                    .padding(.horizontal, 20)
                    .padding(.vertical, 28)
                    .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .preferredColorScheme(.dark)
        .animation(reduceMotion ? nil : ShareTheme.spring, value: model.phase)
    }

    // MARK: Card

    private var card: some View {
        VStack(spacing: 22) {
            header
            emblem
            texts
            notes
            buttons
        }
        .padding(24)
        .background(ShareTheme.surface, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 28, style: .continuous)
                .strokeBorder(ShareTheme.hairline, lineWidth: 1)
        )
    }

    private var header: some View {
        HStack(spacing: 8) {
            Text("SANCTUM")
                .font(.system(.caption, weight: .semibold))
                .tracking(2.2)
                .foregroundStyle(ShareTheme.accent)
            Spacer(minLength: 8)
            Text(model.summary)
                .font(.system(.footnote, weight: .medium))
                .foregroundStyle(ShareTheme.textSecondary)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .accessibilityElement(children: .combine)
    }

    private var emblem: some View {
        ZStack {
            SealRing(progress: ringProgress, showsProgress: showsRing, tint: ringTint)
                .frame(width: 116, height: 116)
            ApertureMark()
                .frame(width: 58, height: 58)
                .rotationEffect(.degrees(reduceMotion ? 0 : ringProgress * 60))
                .animation(reduceMotion ? nil : .easeInOut(duration: 0.5), value: ringProgress)
            if model.phase == .finished && model.sealedCount > 0 {
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 26, weight: .semibold))
                    .foregroundStyle(ShareTheme.accent, ShareTheme.surfaceRaised)
                    .offset(x: 42, y: 42)
                    .transition(.scale.combined(with: .opacity))
            }
        }
        .frame(height: 120)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(emblemAccessibilityLabel))
        .accessibilityValue(Text(model.phase == .sealing ? "\(Int((model.progress * 100).rounded())) percent" : ""))
    }

    @ViewBuilder
    private var texts: some View {
        VStack(spacing: 8) {
            Text(title)
                .font(.system(.title3, design: .serif, weight: .semibold))
                .foregroundStyle(ShareTheme.textPrimary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            if let subtitle {
                Text(subtitle)
                    .font(.subheadline)
                    .foregroundStyle(ShareTheme.textSecondary)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var notes: some View {
        let lines = noteLines
        if !lines.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                ForEach(lines, id: \.text) { line in
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Image(systemName: line.symbol)
                            .font(.system(.footnote, weight: .semibold))
                            .foregroundStyle(line.tint)
                            .frame(width: 18)
                            .accessibilityHidden(true)
                        Text(line.text)
                            .font(.footnote)
                            .foregroundStyle(ShareTheme.textSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 0)
                    }
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(ShareTheme.surfaceRaised, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
    }

    @ViewBuilder
    private var buttons: some View {
        switch model.phase {
        case .preparing, .sealing:
            Button("Cancel") {
                ShareHaptics.tap()
                model.cancel()
            }
            .buttonStyle(ShareButtonStyle(kind: .secondary))
        case .finished:
            Button("Done") {
                ShareHaptics.tap()
                model.finish()
            }
            .buttonStyle(ShareButtonStyle(kind: .primary))
        case .needsSetup, .nothingToSeal, .failed:
            Button("Close") {
                ShareHaptics.tap()
                model.finish()
            }
            .buttonStyle(ShareButtonStyle(kind: .primary))
        }
    }

    // MARK: Copy

    private var title: String {
        switch model.phase {
        case .preparing:
            return "Getting ready…"
        case .needsSetup:
            return "Open Sanctum once to finish setup"
        case .nothingToSeal:
            return "Nothing here Sanctum can keep"
        case .sealing:
            return model.total == 1 ? "Sealing…" : "Sealing \(model.currentPosition) of \(model.total)…"
        case .finished:
            return model.sealedCount > 0
                ? "✓ Sealed into Sanctum — it appears next time you unlock"
                : "Nothing was sealed"
        case .failed(let message):
            return message
        }
    }

    private var subtitle: String? {
        switch model.phase {
        case .preparing:
            return nil
        case .needsSetup:
            return "Unlock Sanctum on this iPhone one time, then share again. Nothing was copied."
        case .nothingToSeal:
            return "Sanctum keeps photos, videos and audio."
        case .sealing:
            return "Encrypted on this iPhone before it's saved. Only your unlocked vault can open it."
        case .finished:
            guard model.sealedCount > 0 else { return nil }
            return model.sealedCount == 1 ? "1 item sealed." : "\(model.sealedCount) items sealed."
        case .failed:
            return nil
        }
    }

    private struct NoteLine {
        let symbol: String
        let text: String
        let tint: Color
    }

    private var noteLines: [NoteLine] {
        var lines: [NoteLine] = []
        guard model.phase == .finished || model.phase == .nothingToSeal else { return lines }
        if model.tooLargeCount > 0 {
            let text = model.tooLargeCount == 1
                ? "Too large for the share sheet — use Import in Sanctum"
                : "\(model.tooLargeCount) items: too large for the share sheet — use Import in Sanctum"
            lines.append(NoteLine(symbol: "arrow.down.doc", text: text, tint: ShareTheme.accent))
        }
        if model.unsupportedCount > 0 && model.phase == .finished {
            let text = model.unsupportedCount == 1
                ? "1 item isn't a photo, video or recording, so it was skipped."
                : "\(model.unsupportedCount) items aren't photos, videos or recordings, so they were skipped."
            lines.append(NoteLine(symbol: "minus.circle", text: text, tint: ShareTheme.textTertiary))
        }
        if model.failedCount > 0 {
            let text = model.failedCount == 1
                ? "1 item couldn't be read from the app you shared from."
                : "\(model.failedCount) items couldn't be read from the app you shared from."
            lines.append(NoteLine(symbol: "exclamationmark.triangle", text: text, tint: ShareTheme.danger))
        }
        if model.phase == .finished && model.sealedCount > 0 {
            lines.append(NoteLine(
                symbol: "doc.on.doc",
                text: "The originals stay where they were. Delete them there if you don't want a copy outside the vault.",
                tint: ShareTheme.textTertiary
            ))
        }
        return lines
    }

    private var emblemAccessibilityLabel: String {
        switch model.phase {
        case .sealing: return "Sealing progress"
        case .finished: return model.sealedCount > 0 ? "Sealed" : "Nothing sealed"
        default: return "Sanctum"
        }
    }

    // MARK: Ring state

    private var showsRing: Bool {
        switch model.phase {
        case .sealing, .finished: return true
        default: return false
        }
    }

    private var ringProgress: Double {
        model.phase == .finished ? 1 : model.progress
    }

    private var ringTint: Color {
        if case .failed = model.phase { return ShareTheme.danger }
        return ShareTheme.accent
    }
}

// MARK: - Progress ring

struct SealRing: View {
    var progress: Double
    var showsProgress: Bool
    var tint: Color

    var body: some View {
        ZStack {
            Circle()
                .stroke(ShareTheme.track, lineWidth: 4)
            if showsProgress {
                Circle()
                    .trim(from: 0, to: CGFloat(max(0.002, min(progress, 1))))
                    .stroke(tint, style: StrokeStyle(lineWidth: 4, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .animation(.easeInOut(duration: 0.45), value: progress)
            }
        }
        .padding(2)
    }
}

// MARK: - Aperture mark

/// Sanctum's mark drawn with shapes: a ring and six iris blades around a hexagonal opening.
struct ApertureMark: View {
    var body: some View {
        ZStack {
            ApertureOpening()
                .fill(ShareTheme.accent.opacity(0.10))
            ApertureShape()
                .stroke(ShareTheme.accent, style: StrokeStyle(lineWidth: 2.2, lineCap: .round, lineJoin: .round))
        }
        .accessibilityHidden(true)
    }
}

/// The outer ring plus six blade edges. Each blade edge starts at a vertex of the inner hexagon,
/// runs along the hexagon side through the next vertex and continues to the ring.
struct ApertureShape: Shape {
    var blades: Int = 6
    var openingRatio: CGFloat = 0.42

    func path(in rect: CGRect) -> Path {
        var path = Path()
        let radius = min(rect.width, rect.height) / 2
        guard radius > 0, blades >= 3 else { return path }
        let center = CGPoint(x: rect.midX, y: rect.midY)
        path.addEllipse(in: CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2))

        let vertices = ApertureShape.hexagon(center: center, radius: radius * openingRatio, count: blades)
        for index in 0..<blades {
            let start = vertices[index]
            let next = vertices[(index + 1) % blades]
            var dx = next.x - start.x
            var dy = next.y - start.y
            let length = (dx * dx + dy * dy).squareRoot()
            guard length > 0 else { continue }
            dx /= length
            dy /= length
            // Solve |start - center + t·d| = radius for the positive root.
            let ox = start.x - center.x
            let oy = start.y - center.y
            let b = ox * dx + oy * dy
            let discriminant = b * b - (ox * ox + oy * oy - radius * radius)
            guard discriminant >= 0 else { continue }
            let t = -b + discriminant.squareRoot()
            path.move(to: start)
            path.addLine(to: CGPoint(x: start.x + t * dx, y: start.y + t * dy))
        }
        return path
    }

    static func hexagon(center: CGPoint, radius: CGFloat, count: Int) -> [CGPoint] {
        (0..<count).map { index in
            let angle = CGFloat(index) / CGFloat(count) * 2 * CGFloat.pi - CGFloat.pi / 2
            return CGPoint(x: center.x + radius * cos(angle), y: center.y + radius * sin(angle))
        }
    }
}

/// The filled hexagonal opening in the middle of the aperture.
struct ApertureOpening: Shape {
    var blades: Int = 6
    var openingRatio: CGFloat = 0.42

    func path(in rect: CGRect) -> Path {
        var path = Path()
        let radius = min(rect.width, rect.height) / 2
        guard radius > 0, blades >= 3 else { return path }
        let center = CGPoint(x: rect.midX, y: rect.midY)
        let vertices = ApertureShape.hexagon(center: center, radius: radius * openingRatio, count: blades)
        path.addLines(vertices)
        path.closeSubpath()
        return path
    }
}

// MARK: - Buttons

struct ShareButtonStyle: ButtonStyle {
    enum Kind { case primary, secondary }
    var kind: Kind

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(.body, weight: .semibold))
            .foregroundStyle(kind == .primary ? Color.black : ShareTheme.textPrimary)
            .padding(.horizontal, 24)
            .frame(maxWidth: .infinity, minHeight: 54)
            .background(
                Capsule().fill(
                    kind == .primary
                        ? (configuration.isPressed ? ShareTheme.accentDeep : ShareTheme.accent)
                        : ShareTheme.surfaceRaised.opacity(configuration.isPressed ? 0.7 : 1)
                )
            )
            .overlay(
                Capsule().strokeBorder(kind == .primary ? Color.clear : ShareTheme.hairline, lineWidth: 1)
            )
            .contentShape(Capsule())
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.spring(response: 0.28, dampingFraction: 0.9), value: configuration.isPressed)
    }
}
