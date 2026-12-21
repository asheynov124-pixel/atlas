import SwiftUI
import LocalAuthentication

/// Face ID, passcode backup, PIN, Recovery Key and decoy vault. Primary vault only.
struct SecuritySettingsSection: View {
    @Environment(AppModel.self) private var app

    @State private var biometricsOn = false
    @State private var passcodeOn = false
    @State private var hasDecoy = false
    @State private var isBusy = false
    @State private var confirmsNewRecoveryKey = false
    @State private var confirmsRemoveDecoy = false
    @State private var presentedKey: PresentedRecoveryKey? = nil

    private var lock: LockManager { app.lock }
    private var hasBiometry: Bool { lock.biometryType != LABiometryType.none }
    private var biometryName: String { BiometryInfo.name(for: lock.biometryType) }

    var body: some View {
        Section {
            if hasBiometry {
                Toggle(isOn: Binding(get: { biometricsOn }, set: { value in Task { await setBiometrics(value) } })) {
                    SettingsLabel("Unlock with \(biometryName)", symbol: BiometryInfo.symbol(for: lock.biometryType) ?? "faceid")
                }
                .disabled(isBusy)
            }
            Toggle(isOn: Binding(get: { passcodeOn }, set: { value in Task { await setPasscode(value) } })) {
                SettingsLabel("iPhone passcode as backup", symbol: "iphone")
            }
            .disabled(isBusy)

            NavigationLink {
                ChangePINView()
            } label: {
                SettingsLabel("Change PIN", symbol: "circle.grid.3x3")
            }

            Button {
                confirmsNewRecoveryKey = true
            } label: {
                SettingsLabel("New Recovery Key", symbol: "key.horizontal")
            }
            .disabled(isBusy)
            .accessibilityIdentifier(AXID.settingsRecoveryKey)

            if hasDecoy {
                Button(role: .destructive) {
                    confirmsRemoveDecoy = true
                } label: {
                    SettingsLabel("Remove decoy vault", symbol: "theatermasks", tint: Theme.danger)
                }
                .disabled(isBusy)
            } else {
                NavigationLink {
                    DecoyPINView { refresh() }
                } label: {
                    SettingsLabel("Set up a decoy PIN", symbol: "theatermasks")
                }
            }
        } header: {
            Eyebrow("Security")
        } footer: {
            Text(footerText)
        }
        .listRowBackground(Theme.surface)
        .onAppear(perform: refresh)
        .confirmationDialog("Create a new Recovery Key?", isPresented: $confirmsNewRecoveryKey, titleVisibility: .visible) {
            Button("Create New Key") { Task { await regenerateRecoveryKey() } }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Your current Recovery Key will stop working, including for backups you've already made.")
        }
        .confirmationDialog("Remove the decoy vault?", isPresented: $confirmsRemoveDecoy, titleVisibility: .visible) {
            Button("Remove Decoy Vault", role: .destructive) { Task { await removeDecoy() } }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("The decoy PIN stops working and everything in the decoy vault is deleted.")
        }
        .sheet(item: $presentedKey) { presented in
            RecoveryKeyView(key: presented.key, isFirstTime: false)
                .interactiveDismissDisabled()
        }
    }

    private var footerText: String {
        let biometrySentence = hasBiometry ? " \(biometryName) always opens your real one." : ""
        return "A decoy PIN opens a separate, believable vault — useful if you're ever made to unlock.\(biometrySentence) Your Recovery Key is the last way in if you forget your PIN."
    }

    private func refresh() {
        biometricsOn = lock.isBiometricUnlockEnabled
        passcodeOn = lock.isPasscodeFallbackEnabled
        hasDecoy = lock.hasDecoy
    }

    // MARK: Actions

    private func setBiometrics(_ enabled: Bool) async {
        guard !isBusy else { return }
        isBusy = true
        defer { isBusy = false }
        biometricsOn = enabled
        do {
            try await lock.setBiometricUnlock(enabled)
            Haptics.success()
        } catch {
            Haptics.error()
            app.showToast("Couldn't change \(biometryName)")
        }
        refresh()
    }

    private func setPasscode(_ enabled: Bool) async {
        guard !isBusy else { return }
        isBusy = true
        defer { isBusy = false }
        passcodeOn = enabled
        do {
            try await lock.setPasscodeFallback(enabled)
            Haptics.success()
        } catch {
            Haptics.error()
            app.showToast("Couldn't change the passcode backup")
        }
        refresh()
    }

    private func regenerateRecoveryKey() async {
        guard !isBusy else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            let key = try await lock.regenerateRecoveryKey()
            presentedKey = PresentedRecoveryKey(key: key)
        } catch {
            Haptics.error()
            app.showToast("Couldn't create a new Recovery Key")
        }
    }

    private func removeDecoy() async {
        guard !isBusy else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            try await lock.setDecoyPIN(nil)
            Haptics.success()
            app.showToast("Decoy vault removed")
        } catch {
            Haptics.error()
            app.showToast("Couldn't remove the decoy vault")
        }
        refresh()
    }
}

private struct PresentedRecoveryKey: Identifiable {
    let id = UUID()
    let key: RecoveryKey
}
