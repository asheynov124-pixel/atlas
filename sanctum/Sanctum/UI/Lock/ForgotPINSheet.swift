import SwiftUI

/// The lower rungs of the unlock ladder: iPhone passcode (if enabled) and the Recovery Key.
/// Either one opens the vault and then asks for a new PIN.
struct ForgotPINSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss

    @State private var showsRecoveryEntry = false
    @State private var keyText = ""
    @State private var isWorking = false
    @State private var message: String? = nil

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    Text("Forgot your PIN?")
                        .font(SanctumFont.display(30))
                        .foregroundStyle(Theme.textPrimary)
                    Text("Open Sanctum another way, then choose a new PIN. Your photos stay exactly where they are.")
                        .font(SanctumFont.body(16))
                        .foregroundStyle(Theme.textSecondary)
                        .fixedSize(horizontal: false, vertical: true)

                    if app.lock.isPasscodeFallbackEnabled {
                        Button {
                            Task { await usePasscode() }
                        } label: {
                            Label("Use iPhone passcode", systemImage: "iphone")
                        }
                        .buttonStyle(SanctumButtonStyle(kind: .primary))
                        .disabled(isWorking)
                    }

                    if showsRecoveryEntry {
                        recoveryEntry
                            .transition(.opacity.combined(with: .move(edge: .bottom)))
                    } else {
                        Button {
                            withAnimation(Theme.spring) { showsRecoveryEntry = true }
                        } label: {
                            Label("Use Recovery Key", systemImage: "key.horizontal")
                        }
                        .buttonStyle(SanctumButtonStyle(kind: app.lock.isPasscodeFallbackEnabled ? .secondary : .primary))
                        .disabled(isWorking)
                    }

                    if let message {
                        Text(message)
                            .font(SanctumFont.body(14))
                            .foregroundStyle(Theme.danger)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(Theme.gutter)
            }
            .scrollDismissesKeyboard(.interactively)
            .sanctumBackground()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .interactiveDismissDisabled(isWorking)
    }

    private var recoveryEntry: some View {
        VStack(alignment: .leading, spacing: 12) {
            Eyebrow("Recovery Key")
            RecoveryKeyField(text: $keyText) {
                Task { await useRecoveryKey() }
            }
            Text("Seven groups of four letters and numbers, from when you set up Sanctum.")
                .font(SanctumFont.body(13))
                .foregroundStyle(Theme.textTertiary)
            Button {
                Task { await useRecoveryKey() }
            } label: {
                if isWorking {
                    ProgressView().tint(.black)
                } else {
                    Text("Unlock")
                }
            }
            .buttonStyle(SanctumButtonStyle(kind: .primary))
            .disabled(isWorking || keyText.count < RecoveryKeyFormatting.characterCount)
        }
    }

    // MARK: Actions

    private func usePasscode() async {
        guard !isWorking else { return }
        isWorking = true
        defer { isWorking = false }
        message = nil
        if await app.lock.unlockWithDevicePasscode() {
            unlocked()
        } else {
            Haptics.error()
            message = "Your iPhone passcode didn't open Sanctum."
        }
    }

    private func useRecoveryKey() async {
        guard !isWorking else { return }
        guard let key = RecoveryKey(displayString: keyText) else {
            Haptics.error()
            message = "That isn't a valid Recovery Key. Check each group for typos."
            return
        }
        isWorking = true
        defer { isWorking = false }
        message = nil
        if await app.lock.unlock(recoveryKey: key) {
            unlocked()
        } else {
            Haptics.error()
            message = "That Recovery Key doesn't open this vault."
        }
    }

    private func unlocked() {
        Haptics.success()
        dismiss()
        Task { await app.didUnlock() }
    }
}
