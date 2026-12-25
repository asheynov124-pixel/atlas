import SwiftUI

/// "Enter your PIN" before a change that gives lasting access to the vault. Only checks: the open vault stays open.
/// Wrong PINs count and pause exactly as on the lock screen.
struct OwnerPINCheckView: View {
    let purpose: OwnerCheckPurpose
    var reason: String = "Enter your current PIN to continue."
    /// Called with the PIN once it is right.
    let onConfirmed: (String) -> Void

    @Environment(AppModel.self) private var app
    @State private var entry = ""
    @State private var isChecking = false
    @State private var message: String? = nil
    @State private var shakes: CGFloat = 0

    private var pinLength: Int { min(max(app.lock.openVaultPINLength, 4), 8) }

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            content(lockoutRemaining: remainingLockout(at: context.date))
        }
        .accessibilityIdentifier("settings.ownerCheck")
    }

    private func content(lockoutRemaining: TimeInterval?) -> some View {
        VStack(spacing: 28) {
            VStack(spacing: 10) {
                Text("Enter your PIN")
                    .font(SanctumFont.display(30))
                    .foregroundStyle(Theme.textPrimary)
                    .multilineTextAlignment(.center)
                Text(statusText(lockoutRemaining: lockoutRemaining))
                    .font(SanctumFont.body(15))
                    .foregroundStyle(message == nil && lockoutRemaining == nil ? Theme.textSecondary : Theme.danger)
                    .multilineTextAlignment(.center)
                    .frame(minHeight: 40, alignment: .top)
            }
            .padding(.horizontal, Theme.gutter)

            PINDots(length: pinLength, filled: entry.count)
                .modifier(ShakeEffect(shakes: shakes))

            PINKeypad(
                isEnabled: !isChecking && lockoutRemaining == nil,
                onDigit: { append($0) },
                onDelete: { if !entry.isEmpty { entry.removeLast() } }
            )

            Text("Forgot it? Lock Sanctum, then choose “Forgot PIN?” on the lock screen.")
                .font(SanctumFont.body(13))
                .foregroundStyle(Theme.textTertiary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, Theme.gutter)
        }
    }

    private func statusText(lockoutRemaining: TimeInterval?) -> String {
        if let lockoutRemaining {
            return "Too many attempts. Try again in \(Format.duration(lockoutRemaining))."
        }
        return message ?? reason
    }

    private func remainingLockout(at date: Date) -> TimeInterval? {
        guard let until = app.lock.lockedOutUntil else { return nil }
        let remaining = until.timeIntervalSince(date)
        return remaining > 0 ? remaining : nil
    }

    private func append(_ digit: Int) {
        guard !isChecking, entry.count < pinLength else { return }
        message = nil
        entry.append(String(digit))
        guard entry.count == pinLength else { return }
        let pin = entry
        isChecking = true
        Task { await submit(pin) }
    }

    private func submit(_ pin: String) async {
        let check = await app.lock.confirmOwner(pin: pin, for: purpose)
        entry = ""
        isChecking = false
        if check.interrupted { return }   // the vault locked meanwhile, and this screen went with it
        switch check.result {
        case .success:
            Haptics.success()
            onConfirmed(pin)
        case .wrong(let attemptsBeforeLockout):
            Haptics.error()
            withAnimation(.linear(duration: 0.4)) { shakes += 1 }
            message = attemptsBeforeLockout <= 3
                ? "Wrong PIN. \(attemptsBeforeLockout) more \(attemptsBeforeLockout == 1 ? "try" : "tries") before a pause."
                : "Wrong PIN. Try again."
        case .lockedOut:
            Haptics.error()
            withAnimation(.linear(duration: 0.4)) { shakes += 1 }
            message = nil
        }
    }
}

/// The PIN check as a sheet of its own, for a switch in a list.
struct OwnerPINCheckSheet: View {
    let purpose: OwnerCheckPurpose
    let onConfirmed: () -> Void

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                OwnerPINCheckView(purpose: purpose) { _ in onConfirmed() }
                    .padding(.vertical, 24)
                    .frame(maxWidth: .infinity)
            }
            .sanctumBackground()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
        .presentationDetents([.large])
    }
}
