import SwiftUI

/// Shown after a passcode or Recovery Key unlock: the old PIN is presumed forgotten.
struct ChooseNewPINView: View {
    @Environment(AppModel.self) private var app
    @State private var isSaving = false
    @State private var errorMessage: String? = nil

    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            AmbientGradient(palette: .champagne, period: 36)
                .opacity(0.6)
            VStack(spacing: 0) {
                Eyebrow("You're in", color: Theme.accent)
                    .padding(.top, 28)
                Spacer(minLength: 12)
                PINCreationFlow(
                    title: "Choose a new PIN",
                    subtitle: errorMessage ?? "Pick a PIN you'll remember. It replaces your old one.",
                    initialLength: app.lock.pinLength == 4 ? 4 : 6,
                    // A decoy PIN has the same length as the main PIN, so the length stays put.
                    allowsLengthChange: !app.lock.hasDecoy
                ) { pin in
                    Task { await save(pin) }
                }
                .disabled(isSaving)
                Spacer(minLength: 12)
            }
        }
    }

    private func save(_ pin: String) async {
        guard !isSaving else { return }
        isSaving = true
        defer { isSaving = false }
        do {
            try await app.lock.changePIN(to: pin)
            app.newPINChosen()
            app.showToast("New PIN saved")
            if app.store == nil {
                await app.didUnlock()
            }
        } catch {
            Haptics.error()
            errorMessage = "Couldn't save that PIN. Try again."
        }
    }
}
