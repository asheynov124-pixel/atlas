import SwiftUI
import LocalAuthentication

/// The front door: mark, PIN dots, glass keypad, Face ID, "Forgot PIN?".
struct LockScreenView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.scenePhase) private var scenePhase

    @State private var entry = ""
    @State private var isChecking = false
    @State private var message: String? = nil
    @State private var shakes: CGFloat = 0
    @State private var showsForgotPIN = false
    @State private var isPromptingBiometrics = false

    private var lock: LockManager { app.lock }
    private var pinLength: Int { min(max(lock.pinLength, 4), 8) }
    private var canUseBiometrics: Bool {
        lock.isBiometricUnlockEnabled && lock.biometryType != LABiometryType.none
    }

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let lockoutRemaining = remainingLockout(at: context.date)
            content(lockoutRemaining: lockoutRemaining)
        }
        .background {
            ZStack {
                Theme.background
                AmbientGradient(palette: .night, period: 40)
                    .opacity(0.55)
            }
            .ignoresSafeArea()
        }
        .accessibilityIdentifier(AXID.lockScreen)
        .sheet(isPresented: $showsForgotPIN) {
            ForgotPINSheet()
        }
        .task {
            // Auto-prompt on appear (not in demo mode, so screenshots stay deterministic). AppModel decides:
            // only while the app is active, once per lock event or foreground activation, and never right after
            // the vault failed to open (LOCK-10, LOCK-11). A lock screen created in the background therefore
            // prompts when the app comes back, through onChange below.
            guard !app.isDemo else { return }
            try? await Task.sleep(for: .milliseconds(350))
            guard !Task.isCancelled else { return }
            await autoPromptBiometrics()
        }
        .onChange(of: scenePhase) { _, phase in
            // A half-typed PIN is not kept for whoever opens the app next.
            if phase == .background, !isChecking { entry = "" }
            guard phase == .active, !app.isDemo else { return }
            Task {
                // Let the activation settle so UIApplication reports .active.
                try? await Task.sleep(for: .milliseconds(150))
                await autoPromptBiometrics()
            }
        }
    }

    private func content(lockoutRemaining: TimeInterval?) -> some View {
        VStack(spacing: 0) {
            Spacer(minLength: 24)
            SanctumMark(size: 76)
                .padding(.bottom, 18)
            Text("Sanctum")
                .font(SanctumFont.display(36))
                .foregroundStyle(Theme.textPrimary)
                .padding(.bottom, 8)
            statusText(lockoutRemaining: lockoutRemaining)
                .frame(minHeight: 44, alignment: .top)
                .padding(.horizontal, 40)
            PINDots(length: pinLength, filled: entry.count)
                .modifier(ShakeEffect(shakes: shakes))
                .padding(.top, 10)
                .padding(.bottom, 36)
            PINKeypad(
                isEnabled: !isChecking && lockoutRemaining == nil,
                biometryType: canUseBiometrics ? lock.biometryType : nil,
                onBiometry: canUseBiometrics ? { Task { await promptBiometrics() } } : nil,
                onDigit: { append($0) },
                onDelete: { if !entry.isEmpty { entry.removeLast() } }
            )
            Spacer(minLength: 16)
            Button("Forgot PIN?") {
                Haptics.tap()
                showsForgotPIN = true
            }
            .buttonStyle(SanctumButtonStyle(kind: .plain))
            .accessibilityIdentifier(AXID.forgotPIN)
            .padding(.bottom, 8)
        }
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder
    private func statusText(lockoutRemaining: TimeInterval?) -> some View {
        if let lockoutRemaining {
            VStack(spacing: 4) {
                Text("Too many attempts")
                    .font(SanctumFont.body(15, weight: .semibold))
                    .foregroundStyle(Theme.danger)
                Text("Try again in \(Format.duration(lockoutRemaining))")
                    .font(SanctumFont.body(15).monospacedDigit())
                    .foregroundStyle(Theme.textSecondary)
            }
            .multilineTextAlignment(.center)
        } else if let message {
            Text(message)
                .font(SanctumFont.body(15))
                .foregroundStyle(Theme.danger)
                .multilineTextAlignment(.center)
        } else {
            Text("Enter your PIN")
                .font(SanctumFont.body(15))
                .foregroundStyle(Theme.textSecondary)
        }
    }

    private func remainingLockout(at date: Date) -> TimeInterval? {
        guard let until = lock.lockedOutUntil else { return nil }
        let remaining = until.timeIntervalSince(date)
        return remaining > 0 ? remaining : nil
    }

    // MARK: Actions

    private func append(_ digit: Int) {
        guard !isChecking, entry.count < pinLength else { return }
        message = nil
        entry.append(String(digit))
        if entry.count == pinLength {
            let pin = entry
            Task { await submit(pin) }
        }
    }

    private func submit(_ pin: String) async {
        isChecking = true
        let check = await lock.checkPIN(pin)
        if check.interrupted {
            // The check was discarded because the app left the foreground, a screen recording started or the phone
            // locked meanwhile (LOCK-12). It still used up a try (LOCK-14), so say so, quietly: the owner is not
            // looking at a rejected PIN. A lockout it started shows through `lockedOutUntil`.
            entry = ""
            isChecking = false
            if case .wrong(let attemptsBeforeLockout) = check.result {
                message = "The PIN check was interrupted and still counts as a try."
                    + (Self.triesLeftText(attemptsBeforeLockout).map { " " + $0 } ?? "")
            } else {
                message = nil
            }
            return
        }
        switch check.result {
        case .success:
            Haptics.success()
            entry = ""
            isChecking = false
            Task { await app.didUnlock() }
        case .wrong(let attemptsBeforeLockout):
            rejected(Self.triesLeftText(attemptsBeforeLockout).map { "Wrong PIN. " + $0 } ?? "Wrong PIN. Try again.")
        case .lockedOut:
            rejected(nil)
        }
    }

    /// "2 more tries before a pause." once three or fewer are left, otherwise nil.
    private static func triesLeftText(_ attemptsBeforeLockout: Int) -> String? {
        guard attemptsBeforeLockout <= 3 else { return nil }
        return "\(attemptsBeforeLockout) more \(attemptsBeforeLockout == 1 ? "try" : "tries") before a pause."
    }

    private func rejected(_ text: String?) {
        Haptics.error()
        withAnimation(.linear(duration: 0.4)) { shakes += 1 }
        message = text
        isChecking = false
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(220))
            entry = ""
        }
    }

    private func autoPromptBiometrics() async {
        guard canUseBiometrics, !showsForgotPIN, !isPromptingBiometrics, !isChecking else { return }
        guard app.consumeBiometricAutoPrompt() else { return }
        await promptBiometrics()
    }

    private func promptBiometrics() async {
        guard !isPromptingBiometrics, !isChecking else { return }
        isPromptingBiometrics = true
        defer { isPromptingBiometrics = false }
        if await lock.unlockWithBiometrics() {
            Haptics.success()
            Task { await app.didUnlock() }
        }
    }
}
