// Apple-Photos-style horizontal ruler: drag the ticks under a fixed champagne needle.
// A selection haptic fires on every tick; the value snaps to its default when it passes close by.

import SwiftUI

struct RulerDial: View {
    @Binding var value: Double
    let range: ClosedRange<Double>
    /// Value distance between two ticks.
    var step: Double = 0.05
    var majorEvery: Int = 5
    var defaultValue: Double = 0
    /// Points between two ticks.
    var spacing: CGFloat = 10
    var title: String = ""
    var format: (Double) -> String = { String(format: "%+.0f", $0 * 100) }

    @State private var dragStartValue: Double?
    @State private var tickIndex: Int = 0

    private var isAtDefault: Bool { abs(value - defaultValue) < step / 4 }

    var body: some View {
        VStack(spacing: 8) {
            Text(isAtDefault ? (title.isEmpty ? format(value) : title) : format(value))
                .font(SanctumFont.mono(13))
                .monospacedDigit()
                .contentTransition(.numericText())
                .foregroundStyle(isAtDefault ? Theme.textSecondary : Theme.accent)
                .frame(minHeight: 18)
                .onTapGesture(count: 2) { reset() }

            ruler
                .frame(height: 38)
                .contentShape(Rectangle())
                .gesture(drag)
                .mask {
                    LinearGradient(stops: [
                        .init(color: .clear, location: 0),
                        .init(color: .black, location: 0.18),
                        .init(color: .black, location: 0.82),
                        .init(color: .clear, location: 1),
                    ], startPoint: .leading, endPoint: .trailing)
                }
        }
        .sensoryFeedback(.selection, trigger: tickIndex)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(title.isEmpty ? "Adjustment" : title)
        .accessibilityValue(format(value))
        .accessibilityHint("Swipe up or down to adjust. Double-tap the value to reset.")
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: setValue(value + step * Double(majorEvery))
            case .decrement: setValue(value - step * Double(majorEvery))
            @unknown default: break
            }
        }
    }

    private var ruler: some View {
        Canvas { context, size in
            let mid = size.width / 2
            let pointsPerUnit = spacing / CGFloat(step)
            let offset = CGFloat(value - range.lowerBound) * pointsPerUnit
            let tickCount = Int(((range.upperBound - range.lowerBound) / step).rounded())
            guard tickCount > 0 else { return }
            for index in 0...tickCount {
                let x = mid - offset + CGFloat(index) * spacing
                guard x >= -2, x <= size.width + 2 else { continue }
                let tickValue = range.lowerBound + Double(index) * step
                let isMajor = index % max(1, majorEvery) == 0
                let isDefaultTick = abs(tickValue - defaultValue) < step / 2
                let height: CGFloat = isDefaultTick ? size.height * 0.72 : (isMajor ? size.height * 0.5 : size.height * 0.28)
                var path = Path()
                path.move(to: CGPoint(x: x, y: (size.height - height) / 2))
                path.addLine(to: CGPoint(x: x, y: (size.height + height) / 2))
                let opacity = isDefaultTick ? 0.95 : (isMajor ? 0.7 : 0.38)
                context.stroke(path, with: .color(Color.white.opacity(opacity)), lineWidth: isMajor || isDefaultTick ? 1.5 : 1)
            }
            var needle = Path()
            needle.move(to: CGPoint(x: mid, y: 0))
            needle.addLine(to: CGPoint(x: mid, y: size.height))
            context.stroke(needle, with: .color(Theme.accent), style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
        }
    }

    private var drag: some Gesture {
        DragGesture(minimumDistance: 0)
            .onChanged { gesture in
                let start = dragStartValue ?? value
                if dragStartValue == nil { dragStartValue = value }
                let pointsPerUnit = Double(spacing) / step
                var proposed = start - Double(gesture.translation.width) / pointsPerUnit
                if abs(proposed - defaultValue) < step * 0.6 { proposed = defaultValue }
                setValue(proposed)
            }
            .onEnded { _ in dragStartValue = nil }
    }

    private func setValue(_ proposed: Double) {
        let clamped = min(max(proposed, range.lowerBound), range.upperBound)
        let newTick = Int(((clamped - range.lowerBound) / step).rounded())
        if newTick != tickIndex { tickIndex = newTick }
        value = clamped
    }

    private func reset() {
        withAnimation(Theme.snappy) { setValue(defaultValue) }
        Haptics.tap()
    }
}
