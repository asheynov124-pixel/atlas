import SwiftUI

/// Settings → Change PIN.
struct ChangePINView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var errorMessage: String? = nil
    @State private var isSaving = false

    var body: some View {
        VStack {
            Spacer(minLength: 8)
            PINCreationFlow(
                title: "New PIN",
                subtitle: errorMessage ?? "Choose the PIN you'll use from now on.",
                confirmTitle: "Confirm new PIN",
                initialLength: app.lock.pinLength == 4 ? 4 : 6,
                // A decoy PIN must stay the same length as the real one.
                allowsLengthChange: !app.lock.hasDecoy
            ) { pin in
                Task { await save(pin) }
            }
            .disabled(isSaving)
            Spacer(minLength: 8)
        }
        .frame(maxWidth: .infinity)
        .sanctumBackground()
        .navigationBarTitleDisplayMode(.inline)
    }

    private func save(_ pin: String) async {
        guard !isSaving else { return }
        isSaving = true
        defer { isSaving = false }
        do {
            try await app.lock.changePIN(to: pin)
            app.showToast("PIN changed")
            dismiss()
        } catch {
            Haptics.error()
            errorMessage = "Couldn't change your PIN. If it matches your decoy PIN, pick another."
        }
    }
}

/// Settings → Set up a decoy PIN. Same length as the real PIN so the lock screen looks identical.
struct DecoyPINView: View {
    var onSaved: () -> Void = {}

    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var errorMessage: String? = nil
    @State private var isSaving = false

    var body: some View {
        VStack {
            Spacer(minLength: 8)
            PINCreationFlow(
                title: "Decoy PIN",
                subtitle: errorMessage ?? "Entering this PIN opens a separate, empty vault you can fill with harmless photos.",
                confirmTitle: "Confirm decoy PIN",
                initialLength: app.lock.pinLength == 4 ? 4 : 6,
                allowsLengthChange: false
            ) { pin in
                Task { await save(pin) }
            }
            .disabled(isSaving)
            Spacer(minLength: 8)
        }
        .frame(maxWidth: .infinity)
        .sanctumBackground()
        .navigationBarTitleDisplayMode(.inline)
    }

    private func save(_ pin: String) async {
        guard !isSaving else { return }
        isSaving = true
        defer { isSaving = false }
        do {
            try await app.lock.setDecoyPIN(pin)
            app.showToast("Decoy PIN set")
            onSaved()
            dismiss()
        } catch {
            Haptics.error()
            errorMessage = Self.message(for: error)
        }
    }

    /// Says what actually went wrong; only a PIN that already opens the real vault is the user's to fix (CK-10).
    static func message(for error: Error) -> String {
        switch error as? LockManagerError {
        case .pinInUse:
            return "Couldn't set that decoy PIN. It must be different from your real PIN."
        case .decoyEscrowUnreadable:
            return "Your decoy vault's key couldn't be read. Nothing was changed."
        case .invalidPIN:
            return "Couldn't set that decoy PIN. Use 4 to 64 digits."
        default:
            return "Couldn't set that decoy PIN. Nothing was changed."
        }
    }
}
