// One universe in the 2×2 grid: who made it, how long it took, the result (or its shimmer / error), and
// Keep / Fork / Retry.

import SwiftUI
import UIKit

struct MultiverseUniverseCard: View {
    let universe: Universe
    let aspectRatio: CGFloat
    let onOpen: () -> Void
    let onKeep: () -> Void
    let onFork: () -> Void
    let onRetry: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            header
            canvas
            actions
        }
        .padding(10)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.corner, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Theme.corner, style: .continuous)
                .strokeBorder(tint.opacity(universe.state.isDone ? 0.45 : 0.16), lineWidth: universe.state.isDone ? 1.5 : 1)
        )
        .accessibilityElement(children: .contain)
        .accessibilityLabel(accessibilitySummary)
        .accessibilityIdentifier(AXID.multiverseCard + "\(universe.slot)")
    }

    private var tint: Color { universe.locality.multiverseTint }

    // MARK: Header

    private var header: some View {
        HStack(spacing: 6) {
            Image(systemName: universe.providerSymbol)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(tint)
                .frame(width: 22, height: 22)
                .background(Circle().fill(tint.opacity(0.14)))
            VStack(alignment: .leading, spacing: 0) {
                Text(universe.providerName)
                    .font(SanctumFont.body(13, weight: .semibold))
                    .foregroundStyle(Theme.textPrimary)
                    .lineLimit(1)
                Text(universe.modelName)
                    .font(SanctumFont.body(10))
                    .foregroundStyle(Theme.textTertiary)
                    .lineLimit(1)
            }
            .minimumScaleFactor(0.8)
            Spacer(minLength: 4)
            elapsedLabel
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var elapsedLabel: some View {
        if universe.state.isActive, let start = universe.startedAt {
            TimelineView(.periodic(from: start, by: 0.1)) { context in
                Text(MultiverseFormat.elapsed(max(0, context.date.timeIntervalSince(start))))
                    .font(SanctumFont.mono(11))
                    .foregroundStyle(Theme.textSecondary)
                    .monospacedDigit()
            }
        } else if let elapsed = universe.elapsed() {
            Text(MultiverseFormat.elapsed(elapsed))
                .font(SanctumFont.mono(11))
                .foregroundStyle(universe.state.isDone ? tint : Theme.textTertiary)
                .monospacedDigit()
        }
    }

    // MARK: Canvas

    private var canvas: some View {
        Color.clear
            .aspectRatio(aspectRatio, contentMode: .fit)
            .overlay { canvasContent }
            .clipShape(RoundedRectangle(cornerRadius: Theme.cornerSmall, style: .continuous))
            .overlay(alignment: .topTrailing) {
                if universe.isKept(0) {
                    Image(systemName: "lock.fill")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundStyle(Color.black)
                        .frame(width: 24, height: 24)
                        .background(Circle().fill(Theme.accent))
                        .padding(6)
                        .accessibilityLabel("Kept in your vault")
                        .transition(.scale.combined(with: .opacity))
                }
            }
    }

    @ViewBuilder
    private var canvasContent: some View {
        switch universe.state {
        case .queued, .running:
            ZStack(alignment: .bottomLeading) {
                MultiverseShimmer(tint: tint)
                VStack(alignment: .leading, spacing: 6) {
                    if let status = universe.state.statusLine {
                        Text(status)
                            .font(SanctumFont.body(11, weight: .medium))
                            .foregroundStyle(Theme.textSecondary)
                            .lineLimit(2)
                    }
                    if let progress = universe.state.knownProgress {
                        GeometryReader { geo in
                            ZStack(alignment: .leading) {
                                Capsule().fill(Color.white.opacity(0.08))
                                Capsule().fill(tint)
                                    .frame(width: max(4, geo.size.width * CGFloat(progress)))
                            }
                        }
                        .frame(height: 3)
                        .animation(.easeOut(duration: 0.3), value: progress)
                    }
                }
                .padding(8)
            }
        case .done:
            if let image = universe.firstImage {
                Button(action: onOpen) {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .clipped()
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Result from \(universe.providerName)")
                .accessibilityHint("Opens it full screen to compare")
                .transition(.opacity.combined(with: .scale(scale: 0.96)))
            } else {
                placeholder(symbol: "photo", text: "Can't show this result")
            }
        case .failed(let message):
            placeholder(symbol: message == "Stopped." ? "stop.circle" : "exclamationmark.triangle", text: message)
        }
    }

    private func placeholder(symbol: String, text: String) -> some View {
        VStack(spacing: 8) {
            Image(systemName: symbol)
                .font(.system(size: 20, weight: .medium))
                .foregroundStyle(symbol == "exclamationmark.triangle" ? Theme.danger : Theme.textTertiary)
            Text(text)
                .font(SanctumFont.body(12))
                .foregroundStyle(Theme.textSecondary)
                .multilineTextAlignment(.center)
                .lineLimit(5)
                .minimumScaleFactor(0.85)
        }
        .padding(10)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.surfaceRaised)
        .accessibilityElement(children: .combine)
    }

    // MARK: Actions

    private var actions: some View {
        HStack(spacing: 4) {
            if universe.isSaving(0) {
                cardButton(symbol: "lock", title: "Keeping", enabled: false, action: {})
                    .overlay { ProgressView().tint(Theme.accent).controlSize(.small) }
            } else if universe.isKept(0) {
                cardButton(symbol: "lock.fill", title: "Kept", enabled: false, highlighted: true, action: {})
            } else {
                cardButton(symbol: "lock", title: "Keep", enabled: canAct, action: onKeep)
            }
            cardButton(symbol: "arrow.triangle.branch", title: "Fork", enabled: canAct, action: onFork)
            cardButton(symbol: "arrow.clockwise", title: "Retry", enabled: !universe.state.isActive, action: onRetry)
        }
    }

    private var canAct: Bool { universe.state.isDone && universe.firstImage != nil }

    private func cardButton(symbol: String, title: String, enabled: Bool, highlighted: Bool = false,
                            action: @escaping () -> Void) -> some View {
        Button {
            Haptics.tap()
            action()
        } label: {
            VStack(spacing: 2) {
                Image(systemName: symbol)
                    .font(.system(size: 13, weight: .semibold))
                Text(title)
                    .font(SanctumFont.body(11, weight: .medium))
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .foregroundStyle(highlighted ? Theme.accent : Theme.textPrimary)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(RoundedRectangle(cornerRadius: Theme.cornerSmall, style: .continuous)
                .fill(highlighted ? Theme.accent.opacity(0.14) : Theme.surfaceRaised))
            .contentShape(RoundedRectangle(cornerRadius: Theme.cornerSmall, style: .continuous))
            .opacity(enabled || highlighted ? 1 : 0.4)
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .accessibilityLabel("\(title), \(universe.providerName)")
    }

    private var accessibilitySummary: String {
        switch universe.state {
        case .queued: return "\(universe.providerName), waiting"
        case .running: return "\(universe.providerName), working"
        case .done:
            let time = universe.elapsed().map { ", in \(MultiverseFormat.elapsed($0))" } ?? ""
            return "\(universe.providerName), done\(time)"
        case .failed(let message): return "\(universe.providerName), \(message)"
        }
    }
}
