import SwiftUI
import UIKit

/// A real, working calculator shown instead of the lock screen when disguise is on.
///
/// Secret ways in:
/// - Type the PIN (digits only) and press "=": it is tried as a PIN. A wrong PIN just shows the number, as any
///   calculator would. Nothing on screen ever changes because of it.
/// - Hold the display for two seconds: `onReveal` runs (the gate then shows the normal lock screen, with Face ID).
///
/// With `onReveal == nil` the view is a non-interactive facade (used as the app-switcher shield).
struct CalculatorCoverView: View {
    var onReveal: (() -> Void)? = nil

    /// Optional: the facade is also hosted in the privacy-shield window, which has no AppModel in its environment.
    @Environment(AppModel.self) private var app: AppModel?
    @Environment(\.scenePhase) private var scenePhase
    @State private var model = CalculatorCoverModel()
    @State private var isCheckingPIN = false

    private var engine: CalculatorEngine { model.engine }

    private var isInteractive: Bool { onReveal != nil }

    var body: some View {
        GeometryReader { proxy in
            let layout = KeyLayout(size: proxy.size)
            VStack(spacing: layout.spacing) {
                Spacer(minLength: 0)
                display(layout: layout)
                ForEach(Array(Self.rows.enumerated()), id: \.offset) { _, row in
                    HStack(spacing: layout.spacing) {
                        ForEach(row) { spec in
                            key(spec, layout: layout)
                        }
                    }
                }
            }
            .padding(.horizontal, layout.sidePadding)
            .padding(.bottom, layout.bottomPadding)
            .frame(width: proxy.size.width, height: proxy.size.height)
        }
        .background(Color.black.ignoresSafeArea())
        .preferredColorScheme(.dark)
        .allowsHitTesting(isInteractive)
        // The number shown may be a PIN. It goes before the app-switcher card is drawn, and is never there on return.
        // A PIN still being checked is not affected: the check has its own copy.
        .onReceive(NotificationCenter.default.publisher(for: UIScene.willDeactivateNotification)) { _ in
            model.clear()
        }
        .onChange(of: scenePhase) { _, phase in
            if phase != .active { model.clear() }
        }
        .onChange(of: app?.isScreenCaptured ?? false) { _, isCaptured in
            if isCaptured { model.clear() }
        }
        // Back to 0 after a while without a key, whatever the number is.
        .task(id: model.keyCount) {
            guard model.keyCount > 0 else { return }
            try? await Task.sleep(for: .seconds(CalculatorCoverModel.idleSeconds))
            guard !Task.isCancelled else { return }
            model.clear()
        }
    }

    // MARK: Display

    private func display(layout: KeyLayout) -> some View {
        Text(engine.displayText)
            .font(.system(size: layout.displayFontSize, weight: .light))
            .monospacedDigit()
            .foregroundStyle(Color.white)
            .lineLimit(1)
            .minimumScaleFactor(0.3)
            .frame(maxWidth: .infinity, alignment: .trailing)
            .frame(height: layout.displayHeight, alignment: .bottomTrailing)
            .padding(.horizontal, layout.key * 0.12)
            .contentShape(Rectangle())
            .onLongPressGesture(minimumDuration: 2) {
                guard let onReveal else { return }
                Haptics.tap()
                onReveal()
            }
            .simultaneousGesture(
                DragGesture(minimumDistance: 24)
                    .onEnded { value in
                        // Swipe sideways across the display to delete the last digit.
                        guard isInteractive, abs(value.translation.width) > 40,
                              abs(value.translation.width) > abs(value.translation.height) else { return }
                        model.press(.backspace)
                    }
            )
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(engine.displayText))
            .accessibilityAddTraits(.updatesFrequently)
            .accessibilityIdentifier("disguise.calculator.display")
    }

    // MARK: Keys

    private func key(_ spec: KeySpec, layout: KeyLayout) -> some View {
        let width = spec.isWide ? layout.key * 2 + layout.spacing : layout.key
        let highlighted: Bool = {
            if case .operation(let op) = spec.key { return engine.highlightedOperation == op }
            return false
        }()
        return Button {
            press(spec.key)
        } label: {
            keyLabel(spec, layout: layout)
                .padding(.leading, spec.isWide ? layout.key * 0.36 : 0)
                .frame(width: width, height: layout.key, alignment: spec.isWide ? .leading : .center)
        }
        .buttonStyle(CalculatorKeyStyle(tone: spec.tone, isHighlighted: highlighted))
        .accessibilityLabel(Text(accessibilityLabel(for: spec)))
        .accessibilityIdentifier("disguise.calculator.\(spec.id)")
    }

    @ViewBuilder
    private func keyLabel(_ spec: KeySpec, layout: KeyLayout) -> some View {
        if spec.key == .clear {
            Text(engine.showsClearEntry ? "C" : "AC")
                .font(.system(size: layout.key * 0.36, weight: .medium))
        } else if let symbol = spec.symbol {
            Image(systemName: symbol)
                .font(.system(size: layout.key * 0.34, weight: .medium))
        } else {
            Text(spec.title)
                .font(.system(size: layout.key * 0.42, weight: .regular))
        }
    }

    private func accessibilityLabel(for spec: KeySpec) -> String {
        if spec.key == .clear { return engine.showsClearEntry ? "Clear" : "All clear" }
        return spec.accessibilityName
    }

    private func press(_ key: CalculatorEngine.Key) {
        guard isInteractive else { return }
        let candidate = model.press(key)
        if let candidate { tryPIN(candidate) }
    }

    /// Tries the digits as a PIN. Only a digit run as long as a real PIN is tried, so everyday sums ("1250 =")
    /// never reach the lock. A run that is tried and wrong counts like any lock-screen attempt (lockout and
    /// break-in photos still apply: otherwise the cover would be an unlimited PIN oracle), but nothing on screen
    /// changes, so the calculator never hints that it is more than one.
    private func tryPIN(_ pin: String) {
        guard let app, !isCheckingPIN, app.lock.state == .locked else { return }
        guard app.lock.acceptedPINLengths().contains(pin.count) else { return }
        if let until = app.lock.lockedOutUntil, until > Date() { return }
        isCheckingPIN = true
        Task {
            let check = await app.lock.checkPIN(pin)
            isCheckingPIN = false
            if check.interrupted {
                // Cut short (the app left the foreground, a recording started): the digits don't stay on screen.
                model.clear()
            } else if check.result == .success {
                await app.didUnlock()
            }
        }
    }

    // MARK: Layout

    private struct KeyLayout {
        let key: CGFloat
        let spacing: CGFloat
        let sidePadding: CGFloat
        let bottomPadding: CGFloat
        let displayHeight: CGFloat
        let displayFontSize: CGFloat

        init(size: CGSize) {
            let spacing: CGFloat = 14
            let sidePadding: CGFloat = 18
            let usableWidth = min(size.width, 480) - sidePadding * 2
            let byWidth = (usableWidth - spacing * 3) / 4
            // Five key rows plus a display at least one key tall must fit vertically.
            let byHeight = (size.height - 24 - spacing * 6) / 6.4
            let key = max(44, floor(min(byWidth, byHeight)))
            self.key = key
            self.spacing = spacing
            self.sidePadding = max(sidePadding, (size.width - (key * 4 + spacing * 3)) / 2)
            self.bottomPadding = 12
            self.displayHeight = key * 1.4
            self.displayFontSize = min(96, key * 1.15)
        }
    }

    private enum Tone {
        case digit, function, operation
    }

    private struct KeySpec: Identifiable {
        let id: String
        let key: CalculatorEngine.Key
        var title: String = ""
        var symbol: String? = nil
        let tone: Tone
        var isWide: Bool = false
        let accessibilityName: String
    }

    private static func digit(_ value: Int, wide: Bool = false) -> KeySpec {
        KeySpec(id: "key.\(value)", key: .digit(value), title: "\(value)", tone: .digit, isWide: wide,
                accessibilityName: "\(value)")
    }

    private static func op(_ operation: CalculatorEngine.Operation, _ symbol: String, _ name: String) -> KeySpec {
        KeySpec(id: "op.\(operation.rawValue)", key: .operation(operation), symbol: symbol, tone: .operation,
                accessibilityName: name)
    }

    private static let rows: [[KeySpec]] = [
        [
            KeySpec(id: "clear", key: .clear, tone: .function, accessibilityName: "All clear"),
            KeySpec(id: "sign", key: .toggleSign, symbol: "plus.forwardslash.minus", tone: .function,
                    accessibilityName: "Plus minus"),
            KeySpec(id: "percent", key: .percent, symbol: "percent", tone: .function, accessibilityName: "Percent"),
            op(.divide, "divide", "Divide"),
        ],
        [digit(7), digit(8), digit(9), op(.multiply, "multiply", "Multiply")],
        [digit(4), digit(5), digit(6), op(.subtract, "minus", "Minus")],
        [digit(1), digit(2), digit(3), op(.add, "plus", "Plus")],
        [
            digit(0, wide: true),
            KeySpec(id: "decimal", key: .decimal, title: Locale.autoupdatingCurrent.decimalSeparator ?? ".",
                    tone: .digit, accessibilityName: "Point"),
            KeySpec(id: "equals", key: .equals, symbol: "equal", tone: .operation, accessibilityName: "Equals"),
        ],
    ]

    /// Round keys (capsules for the wide zero) with a soft press highlight.
    private struct CalculatorKeyStyle: ButtonStyle {
        let tone: Tone
        let isHighlighted: Bool

        private static let orange = Color(red: 1.0, green: 0.62, blue: 0.13)
        private static let orangePressed = Color(red: 1.0, green: 0.78, blue: 0.48)

        func makeBody(configuration: Configuration) -> some View {
            configuration.label
                .foregroundStyle(foreground)
                .background(Capsule(style: .continuous).fill(background(pressed: configuration.isPressed)))
                .contentShape(Capsule(style: .continuous))
                .animation(.easeOut(duration: configuration.isPressed ? 0.05 : 0.35), value: configuration.isPressed)
                .animation(.easeOut(duration: 0.2), value: isHighlighted)
        }

        private var foreground: Color {
            switch tone {
            case .digit: return .white
            case .function: return .black
            case .operation: return isHighlighted ? Self.orange : .white
            }
        }

        private func background(pressed: Bool) -> Color {
            switch tone {
            case .digit:
                return pressed ? Color(white: 0.45) : Color(white: 0.2)
            case .function:
                return pressed ? Color(white: 0.85) : Color(white: 0.65)
            case .operation:
                if isHighlighted { return pressed ? Color(white: 0.85) : .white }
                return pressed ? Self.orangePressed : Self.orange
            }
        }
    }
}

/// Lock-state entry point: the calculator cover when disguise is on, otherwise (or once revealed) the real
/// lock screen. Going to the background puts the cover back.
struct DisguisedLockScreen: View {
    @AppStorage(DisguiseSettings.calculatorCoverKey) private var isCoverEnabled = false
    @Environment(\.scenePhase) private var scenePhase
    @State private var isRevealed = false

    var body: some View {
        ZStack {
            if isCoverEnabled && !isRevealed {
                CalculatorCoverView(onReveal: {
                    withAnimation(.easeInOut(duration: 0.25)) { isRevealed = true }
                })
                .transition(.opacity)
            } else {
                LockScreenView()
                    .transition(.opacity)
            }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { isRevealed = false }
        }
    }
}

/// App-switcher / screen-recording cover while disguise is on: the calculator, frozen at 0, so a snapshot
/// never shows Sanctum's mark.
struct DisguiseShieldView: View {
    var body: some View {
        CalculatorCoverView(onReveal: nil)
            .ignoresSafeArea()
            .transaction { $0.animation = nil }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("Calculator"))
    }
}
