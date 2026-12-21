import SwiftUI
import LocalAuthentication
import UniformTypeIdentifiers

/// First launch: welcome → choose PIN → unlock options → Recovery Key. Calm, cinematic, four steps.
struct OnboardingView: View {
    @Environment(AppModel.self) private var app

    private enum Step: Int, Comparable {
        case welcome, pin, unlockOptions, recoveryKey
        static func < (lhs: Step, rhs: Step) -> Bool { lhs.rawValue < rhs.rawValue }
    }

    @State private var step: Step = .welcome
    @State private var pin: String = ""
    @State private var useBiometrics = true
    @State private var allowPasscode = true
    @State private var isWorking = false
    @State private var errorMessage: String? = nil
    @State private var recoveryKey: RecoveryKey? = nil
    @State private var isPickingBackup = false
    @State private var backupToRestore: PickedBackup? = nil
    @State private var isRestoringFromMac = false

    private var palette: AmbientPalette {
        switch step {
        case .welcome: return .dusk
        case .pin: return .night
        case .unlockOptions: return .champagne
        case .recoveryKey: return .ember
        }
    }

    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            AmbientGradient(palette: palette)
                .opacity(step == .recoveryKey ? 0.35 : 1)
                .animation(.easeInOut(duration: 1.2), value: step)

            Group {
                switch step {
                case .welcome: welcome
                case .pin: pinStep
                case .unlockOptions: unlockOptions
                case .recoveryKey: recoveryStep
                }
            }
            .transition(.asymmetric(
                insertion: .opacity.combined(with: .offset(y: 24)),
                removal: .opacity
            ))
        }
        .animation(Theme.spring, value: step)
        .alert("Something went wrong", isPresented: errorBinding) {
            Button("OK", role: .cancel) { errorMessage = nil }
        } message: {
            Text(errorMessage ?? "")
        }
        .fileImporter(isPresented: $isPickingBackup, allowedContentTypes: [.folder, .zip, .item]) { result in
            if case .success(let url) = result {
                backupToRestore = PickedBackup(url: url)
            }
        }
        .sheet(item: $backupToRestore) { picked in
            RestoreBackupSheet(backupURL: picked.url)
        }
        .sheet(isPresented: $isRestoringFromMac) {
            RestoreFromMacView()
        }
    }

    private var errorBinding: Binding<Bool> {
        Binding(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
    }

    // MARK: Steps

    private var welcome: some View {
        VStack(alignment: .leading, spacing: 0) {
            SanctumMark(size: 64)
                .padding(.top, 24)
            Spacer()
            Eyebrow("Sanctum", color: Theme.accent)
                .padding(.bottom, 14)
            Text("Your photos,\nfor your eyes only.")
                .font(SanctumFont.display(42))
                .foregroundStyle(Theme.textPrimary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.bottom, 16)
            Text("Everything is encrypted on this iPhone with a key only you hold. No account, no server, no one else.")
                .font(SanctumFont.body(17))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.bottom, 36)
            Button("Begin") {
                Haptics.tap()
                step = .pin
            }
            .buttonStyle(SanctumButtonStyle(kind: .primary))
            .accessibilityIdentifier(AXID.onboardingStart)
            Button("Restore from a backup") {
                isPickingBackup = true
            }
            .buttonStyle(SanctumButtonStyle(kind: .plain))
            .frame(maxWidth: .infinity)
            .padding(.top, 8)
            Button("Restore from your Mac") {
                isRestoringFromMac = true
            }
            .buttonStyle(SanctumButtonStyle(kind: .plain))
            .frame(maxWidth: .infinity)
            .accessibilityIdentifier("onboarding.restoreFromMac")
        }
        .padding(.horizontal, Theme.gutter + 4)
        .padding(.bottom, 24)
    }

    private var pinStep: some View {
        VStack(spacing: 0) {
            stepHeader(index: 2, back: .welcome)
            Spacer(minLength: 12)
            PINCreationFlow(
                title: "Choose a PIN",
                subtitle: "You'll use it to open Sanctum. It never leaves this iPhone.",
                initialLength: 6,
                allowsLengthChange: true
            ) { chosen in
                pin = chosen
                step = .unlockOptions
            }
            Spacer(minLength: 12)
        }
        .padding(.bottom, 12)
    }

    private var unlockOptions: some View {
        let biometry = app.lock.biometryType
        let hasBiometry = biometry != LABiometryType.none
        let biometryName = BiometryInfo.name(for: biometry)
        return VStack(alignment: .leading, spacing: 0) {
            stepHeader(index: 3, back: .pin)
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    Text("How you'll get in")
                        .font(SanctumFont.display(34))
                        .foregroundStyle(Theme.textPrimary)
                    Text("Sanctum tries the quickest way first and always has a way back for you.")
                        .font(SanctumFont.body(16))
                        .foregroundStyle(Theme.textSecondary)
                        .fixedSize(horizontal: false, vertical: true)

                    VStack(spacing: 0) {
                        if hasBiometry {
                            optionRow(
                                symbol: BiometryInfo.symbol(for: biometry) ?? "faceid",
                                title: "Unlock with \(biometryName)",
                                detail: "The fastest way in. Your face or fingerprint never leaves the Secure Enclave.",
                                isOn: $useBiometrics
                            )
                            Divider().overlay(Theme.hairline).padding(.leading, 56)
                        }
                        optionRow(
                            symbol: "iphone",
                            title: "Allow iPhone passcode as a backup",
                            detail: "If you forget your PIN, your iPhone passcode can open Sanctum. That also means anyone who knows your iPhone passcode can. Turn this off if someone else knows it.",
                            isOn: $allowPasscode
                        )
                    }
                    .sanctumCard()

                    UnlockLadderView(
                        includesBiometry: hasBiometry && useBiometrics,
                        includesPasscode: allowPasscode,
                        biometryName: biometryName,
                        biometrySymbol: BiometryInfo.symbol(for: biometry) ?? "faceid"
                    )
                        .padding(.top, 4)
                }
                .padding(.horizontal, Theme.gutter)
                .padding(.top, 12)
                .padding(.bottom, 24)
            }
            .scrollIndicators(.hidden)

            Button {
                Task { await createVault(withBiometrics: hasBiometry && useBiometrics) }
            } label: {
                if isWorking {
                    ProgressView().tint(.black)
                } else {
                    Text("Continue")
                }
            }
            .buttonStyle(SanctumButtonStyle(kind: .primary))
            .disabled(isWorking)
            .accessibilityIdentifier(AXID.onboardingContinue)
            .padding(.horizontal, Theme.gutter)
            .padding(.bottom, 20)
        }
    }

    @ViewBuilder
    private var recoveryStep: some View {
        if let recoveryKey {
            RecoveryKeyView(key: recoveryKey, isFirstTime: true) {
                Task { await app.finishOnboarding() }
            }
        } else {
            SplashView()
        }
    }

    // MARK: Pieces

    private func stepHeader(index: Int, back: Step) -> some View {
        HStack {
            Button {
                Haptics.tap()
                step = back
            } label: {
                Image(systemName: "chevron.left")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(Theme.textSecondary)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text("Back"))
            Spacer()
            Eyebrow("Step \(index) of 4")
            Spacer()
            Color.clear.frame(width: 44, height: 44)
        }
        .padding(.horizontal, 8)
    }

    private func optionRow(symbol: String, title: String, detail: String, isOn: Binding<Bool>) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: symbol)
                .font(.system(size: 20, weight: .regular))
                .foregroundStyle(Theme.accent)
                .frame(width: 28, height: 28)
            VStack(alignment: .leading, spacing: 6) {
                Toggle(isOn: isOn) {
                    Text(title)
                        .font(SanctumFont.body(16, weight: .semibold))
                        .foregroundStyle(Theme.textPrimary)
                }
                .tint(Theme.accent)
                Text(detail)
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.textSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(16)
    }

    // MARK: Actions

    private func createVault(withBiometrics: Bool) async {
        guard !isWorking, !pin.isEmpty else { return }
        isWorking = true
        defer { isWorking = false }
        app.isCompletingOnboarding = true
        do {
            let key = try await app.lock.setUp(
                pin: pin,
                enableBiometrics: withBiometrics,
                enablePasscodeFallback: allowPasscode
            )
            pin = ""
            recoveryKey = key
            Haptics.success()
            step = .recoveryKey
        } catch {
            app.isCompletingOnboarding = false
            Haptics.error()
            errorMessage = "Sanctum couldn't create your vault. \(error.localizedDescription)"
        }
    }
}

/// A file picked for restore, made identifiable for `.sheet(item:)`.
struct PickedBackup: Identifiable {
    let id = UUID()
    let url: URL
}
