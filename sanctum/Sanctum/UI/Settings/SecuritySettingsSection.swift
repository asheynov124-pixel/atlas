import SwiftUI
import LocalAuthentication

/// Face ID, passcode backup, PIN, Recovery Key and decoy vault. The same rows and words in every vault; what they
/// read and change is `VaultControls`' business.
struct SecuritySettingsSection: View {
    let store: VaultStore

    @Environment(AppModel.self) private var app

    @State private var biometricsOn = false
    @State private var passcodeOn = false
    @State private var isBusy = false
    @State private var confirmsNewRecoveryKey = false
    @State private var confirmsRemoveDecoy = false
    @State private var replacesRecoveryKey = false
    @State private var ownerCheck: OwnerCheckRequest? = nil

    private var lock: LockManager { app.lock }
    private var controls: VaultControls { VaultControls(lock: app.lock, store: store) }
    private var hasBiometry: Bool { lock.biometryType != LABiometryType.none }
    private var biometryName: String { BiometryInfo.name(for: lock.biometryType) }

    var body: some View {
        Section {
            ForEach(controls.securityRows(hasBiometry: hasBiometry)) { row in
                rowView(row)
            }
        } header: {
            Eyebrow("Security")
        } footer: {
            Text("A decoy PIN opens a second vault, separate from this one. Your Recovery Key is the last way in if you forget your PIN.")
        }
        .listRowBackground(Theme.surface)
        .onAppear(perform: refresh)
        .confirmationDialog("Replace your Recovery Key?", isPresented: $confirmsNewRecoveryKey, titleVisibility: .visible) {
            Button("Continue") { replacesRecoveryKey = true }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("The new key replaces your current one for unlocking this iPhone, once you've confirmed you saved it. Your vault's encryption key stays the same, so backups you've already made still open with your current key. Delete those backups, or keep them as safe as that key.")
        }
        .confirmationDialog("Remove the decoy vault?", isPresented: $confirmsRemoveDecoy, titleVisibility: .visible) {
            Button("Remove Decoy Vault", role: .destructive) { Task { await removeDecoy() } }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("The decoy PIN stops working and everything in the decoy vault is deleted.")
        }
        .sheet(isPresented: $replacesRecoveryKey) {
            RecoveryKeyReplacementView(isFirstKey: false) { replacesRecoveryKey = false }
        }
        .sheet(item: $ownerCheck) { request in
            OwnerPINCheckSheet(purpose: request.purpose) {
                ownerCheck = nil
                Task {
                    if request.purpose == .biometricUnlock {
                        await setBiometrics(true)
                    } else {
                        await setPasscode(true)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func rowView(_ row: SecurityRowID) -> some View {
        switch row {
        case .biometrics:
            Toggle(isOn: Binding(get: { biometricsOn }, set: { value in
                if value {
                    ownerCheck = OwnerCheckRequest(purpose: .biometricUnlock)
                } else {
                    Task { await setBiometrics(false) }
                }
            })) {
                SettingsLabel("Unlock with \(biometryName)", symbol: BiometryInfo.symbol(for: lock.biometryType) ?? "faceid")
            }
            .disabled(isBusy || !controls.canUseBiometrics)
        case .passcodeBackup:
            Toggle(isOn: Binding(get: { passcodeOn }, set: { value in
                if value {
                    ownerCheck = OwnerCheckRequest(purpose: .passcodeBackup)
                } else {
                    Task { await setPasscode(false) }
                }
            })) {
                SettingsLabel("iPhone passcode as backup", symbol: "iphone")
            }
            .disabled(isBusy)
        case .changePIN:
            NavigationLink {
                ChangePINView(store: store)
            } label: {
                SettingsLabel("Change PIN", symbol: "circle.grid.3x3")
            }
        case .recoveryKey:
            Button {
                confirmsNewRecoveryKey = true
            } label: {
                SettingsLabel("New Recovery Key", symbol: "key.horizontal")
            }
            .disabled(isBusy)
            .accessibilityIdentifier(AXID.settingsRecoveryKey)
        case .setUpDecoy:
            NavigationLink {
                DecoyPINView(store: store)
            } label: {
                SettingsLabel("Set up a decoy PIN", symbol: "theatermasks")
            }
        case .removeDecoy:
            Button(role: .destructive) {
                confirmsRemoveDecoy = true
            } label: {
                SettingsLabel("Remove decoy vault", symbol: "theatermasks", tint: Theme.danger)
            }
            .disabled(isBusy)
        }
    }

    private func refresh() {
        biometricsOn = controls.isBiometricUnlockOn
        passcodeOn = controls.isPasscodeBackupOn
    }

    // MARK: Actions

    private func setBiometrics(_ enabled: Bool) async {
        guard !isBusy else { return }
        isBusy = true
        defer { isBusy = false }
        biometricsOn = enabled
        do {
            try await controls.setBiometricUnlock(enabled)
            Haptics.success()
        } catch {
            guard app.isShowing(store) else { return }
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
            try await controls.setPasscodeBackup(enabled)
            Haptics.success()
        } catch {
            guard app.isShowing(store) else { return }
            Haptics.error()
            app.showToast("Couldn't change the passcode backup")
        }
        refresh()
    }

    private func removeDecoy() async {
        guard !isBusy else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            try await controls.removeDecoy()
            // The decoy's own Mac pairing, Studio settings, mirror id, records and exported backups go with it; the
            // primary's are untouched.
            if controls.isPrimary { await app.eraseExtrasState(for: .decoy) }
            guard app.isShowing(store) else { return }
            Haptics.success()
            app.showToast("Decoy vault removed")
        } catch {
            guard app.isShowing(store) else { return }
            Haptics.error()
            app.showToast("Couldn't remove the decoy vault")
        }
    }
}

private struct OwnerCheckRequest: Identifiable {
    let id = UUID()
    let purpose: OwnerCheckPurpose
}
