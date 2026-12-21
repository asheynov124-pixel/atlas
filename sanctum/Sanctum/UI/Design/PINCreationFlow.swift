import SwiftUI

/// Enter a new PIN, then confirm it. Used by onboarding, Change PIN, the decoy PIN and
/// "Choose a new PIN" after a recovery unlock.
struct PINCreationFlow: View {
    var title: String = "Choose a PIN"
    var subtitle: String = "You'll use it to open Sanctum."
    var confirmTitle: String = "Confirm your PIN"
    var initialLength: Int = 6
    /// Offers a "Use a 4-digit PIN" / "Use a 6-digit PIN" switch.
    var allowsLengthChange: Bool = true
    /// Optional extra check (e.g. "must differ from your main PIN"). Return an error message to reject.
    var validate: ((String) -> String?)? = nil
    let onComplete: (String) -> Void

    @State private var length: Int = 6
    @State private var entry: String = ""
    @State private var firstPIN: String? = nil
    @State private var message: String? = nil
    @State private var shakes: CGFloat = 0
    @State private var didConfigure = false

    var body: some View {
        VStack(spacing: 28) {
            VStack(spacing: 10) {
                Text(firstPIN == nil ? title : confirmTitle)
                    .font(SanctumFont.display(30))
                    .foregroundStyle(Theme.textPrimary)
                    .multilineTextAlignment(.center)
                    .contentTransition(.opacity)
                Text(message ?? (firstPIN == nil ? subtitle : "Enter it once more."))
                    .font(SanctumFont.body(15))
                    .foregroundStyle(message == nil ? Theme.textSecondary : Theme.danger)
                    .multilineTextAlignment(.center)
                    .frame(minHeight: 40, alignment: .top)
            }
            .padding(.horizontal, Theme.gutter)

            PINDots(length: length, filled: entry.count)
                .modifier(ShakeEffect(shakes: shakes))

            PINKeypad(
                onDigit: { append($0) },
                onDelete: { if !entry.isEmpty { entry.removeLast() } }
            )

            if allowsLengthChange && firstPIN == nil {
                Button(length == 6 ? "Use a 4-digit PIN" : "Use a 6-digit PIN") {
                    withAnimation(Theme.snappy) {
                        length = length == 6 ? 4 : 6
                        entry = ""
                        message = nil
                    }
                }
                .buttonStyle(SanctumButtonStyle(kind: .plain))
            } else {
                Button("Start over") {
                    withAnimation(Theme.snappy) { reset() }
                }
                .buttonStyle(SanctumButtonStyle(kind: .plain))
                .opacity(firstPIN == nil ? 0 : 1)
                .disabled(firstPIN == nil)
            }
        }
        .onAppear {
            guard !didConfigure else { return }
            didConfigure = true
            length = initialLength == 4 ? 4 : 6
        }
    }

    private func append(_ digit: Int) {
        guard entry.count < length else { return }
        message = nil
        entry.append(String(digit))
        guard entry.count == length else { return }
        let pin = entry
        // Let the last dot fill before moving on.
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(160))
            submit(pin)
        }
    }

    private func submit(_ pin: String) {
        if let first = firstPIN {
            if first == pin {
                Haptics.success()
                onComplete(pin)
                reset()
            } else {
                fail("Those PINs didn't match. Try again.")
                firstPIN = nil
            }
        } else {
            if let problem = validate?(pin) ?? weaknessMessage(pin) {
                fail(problem)
                return
            }
            withAnimation(Theme.snappy) {
                firstPIN = pin
                entry = ""
            }
        }
    }

    private func fail(_ text: String) {
        Haptics.error()
        message = text
        withAnimation(.linear(duration: 0.4)) { shakes += 1 }
        entry = ""
    }

    private func reset() {
        entry = ""
        firstPIN = nil
        message = nil
    }

    /// Rejects the handful of PINs everyone tries first.
    private func weaknessMessage(_ pin: String) -> String? {
        let digits = pin.compactMap { $0.wholeNumberValue }
        guard digits.count == pin.count, let first = digits.first else { return nil }
        if digits.allSatisfy({ $0 == first }) {
            return "Pick something less guessable than repeated digits."
        }
        let ascending = zip(digits, digits.dropFirst()).allSatisfy { $1 == ($0 + 1) % 10 }
        let descending = zip(digits, digits.dropFirst()).allSatisfy { $1 == ($0 + 9) % 10 }
        if ascending || descending {
            return "Pick something less guessable than a sequence."
        }
        return nil
    }
}
