import SwiftUI

/// Settings → Change PIN: the current one first, then the new one twice.
struct ChangePINView: View {
    let store: VaultStore

    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var errorMessage: String? = nil
    @State private var isSaving = false
    @State private var currentPIN: String? = nil

    var body: some View {
        VStack {
            Spacer(minLength: 8)
            if currentPIN == nil {
                OwnerPINCheckView(purpose: .changePIN, reason: errorMessage ?? "Enter your current PIN to change it.") { pin in
                    errorMessage = nil
                    currentPIN = pin
                }
            } else {
                PINCreationFlow(
                    title: "New PIN",
                    subtitle: "Choose the PIN you'll use from now on.",
                    confirmTitle: "Confirm new PIN",
                    initialLength: app.lock.pinLength == 4 ? 4 : 6,
                    // Every PIN must have the length the lock screen shows.
                    allowsLengthChange: !app.lock.hasDecoy
                ) { pin in
                    Task { await save(pin) }
                }
                .disabled(isSaving)
            }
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
            guard app.isShowing(store) else { return }
            app.showToast("PIN changed")
            dismiss()
        } catch {
            guard app.isShowing(store) else { return }
            Haptics.error()
            errorMessage = "Couldn't change your PIN. Enter your current PIN, then pick a different one."
            currentPIN = nil
        }
    }
}

/// Settings → Set up a decoy PIN. Same length as the real PIN so the lock screen looks identical.
struct DecoyPINView: View {
    let store: VaultStore

    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var errorMessage: String? = nil
    @State private var isSaving = false
    @State private var currentPIN: String? = nil

    var body: some View {
        VStack {
            Spacer(minLength: 8)
            if let currentPIN {
                PINCreationFlow(
                    title: "Decoy PIN",
                    subtitle: errorMessage ?? "Entering this PIN opens a separate, empty vault you can fill with harmless photos.",
                    confirmTitle: "Confirm decoy PIN",
                    initialLength: app.lock.pinLength == 4 ? 4 : 6,
                    allowsLengthChange: false
                ) { pin in
                    Task { await save(pin, ownPIN: currentPIN) }
                }
                .disabled(isSaving)
                if controls.isPrimary {
                    Text(Self.primaryNote)
                        .font(SanctumFont.body(13))
                        .foregroundStyle(Theme.textTertiary)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, Theme.gutter)
                        .padding(.top, 12)
                }
            } else {
                OwnerPINCheckView(purpose: .decoyPIN) { currentPIN = $0 }
            }
            Spacer(minLength: 8)
        }
        .frame(maxWidth: .infinity)
        .sanctumBackground()
        .navigationBarTitleDisplayMode(.inline)
    }

    private var controls: VaultControls { VaultControls(lock: app.lock, store: store) }

    /// Only the real vault says this: it is where the owner decides what goes into the decoy.
    static let primaryNote = "Keep nothing you need in the decoy: a backup or Mac mirror made there can't be restored. Your Recovery Key and Face ID open only this vault."

    private func save(_ pin: String, ownPIN: String) async {
        guard !isSaving else { return }
        isSaving = true
        defer { isSaving = false }
        do {
            try await controls.setDecoyPIN(pin, ownPIN: ownPIN)
            guard app.isShowing(store) else { return }
            app.showToast("Decoy PIN set")
            dismiss()
        } catch {
            guard app.isShowing(store) else { return }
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
