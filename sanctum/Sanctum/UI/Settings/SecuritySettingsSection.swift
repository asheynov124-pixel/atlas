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
    @State private var recoverySheet: RecoveryKeySheet? = nil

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
        .confirmationDialog("Replace your Recovery Key?", isPresented: $confirmsNewRecoveryKey, titleVisibility: .visible) {
            Button("Continue") { showRecoveryKeyCandidate() }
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
        .sheet(item: $recoverySheet) { sheet in
            switch sheet.content {
            case .candidate(let key):
                RecoveryKeyView(key: key, isFirstTime: false, confirmationRequired: true,
                                onCancel: { recoverySheet = nil },
                                onFinished: { Task { await commitRecoveryKey(key) } })
                    .disabled(isBusy)
                    .interactiveDismissDisabled()
            case .freshBackup:
                FreshBackupSheet(store: app.store) { recoverySheet = nil }
                    .interactiveDismissDisabled()
            }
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

    /// Phase 1 (DL-6): show a candidate key. Nothing is written until the user passes the check.
    private func showRecoveryKeyCandidate() {
        do {
            let key = try lock.makeRecoveryKeyCandidate()
            recoverySheet = RecoveryKeySheet(content: .candidate(key))
        } catch {
            Haptics.error()
            app.showToast("Couldn't create a new Recovery Key")
        }
    }

    /// Phase 2: the user saved and typed back the key; only now is the new envelope written.
    private func commitRecoveryKey(_ key: RecoveryKey) async {
        guard !isBusy else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            try await lock.commitRecoveryKey(key)
            recoverySheet = RecoveryKeySheet(content: .freshBackup)
        } catch {
            Haptics.error()
            recoverySheet = nil
            app.showToast("Couldn't save the new key. Your current Recovery Key still works.")
        }
    }

    private func removeDecoy() async {
        guard !isBusy else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            try await lock.setDecoyPIN(nil)
            // The decoy's own Mac pairing, Studio settings, mirror id and records go with it; the primary's are
            // untouched.
            await app.eraseExtrasState(for: .decoy)
            Haptics.success()
            app.showToast("Decoy vault removed")
        } catch {
            Haptics.error()
            app.showToast("Couldn't remove the decoy vault")
        }
        refresh()
    }
}

private struct RecoveryKeySheet: Identifiable {
    enum Content {
        case candidate(RecoveryKey)
        case freshBackup
    }
    let id = UUID()
    let content: Content
}

/// After a Recovery Key change: says plainly which key opens which backup and offers a backup made with the new key.
private struct FreshBackupSheet: View {
    let store: VaultStore?
    let onDone: () -> Void

    @State private var exporter = BackupExportModel()

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Eyebrow("New Recovery Key saved", color: Theme.accent)
                Text("Make a fresh backup")
                    .font(SanctumFont.display(30))
                    .foregroundStyle(Theme.textPrimary)
                Text("Your new key now unlocks this iPhone. Your vault's encryption key hasn't changed, so backups you made earlier still open with your previous Recovery Key, and the new key can't open them. Make a fresh backup now, then delete the old ones, or keep them as safe as the old key.")
                    .font(SanctumFont.body(16))
                    .foregroundStyle(Theme.textSecondary)
                    .fixedSize(horizontal: false, vertical: true)

                if let store {
                    if exporter.isExporting {
                        ProgressView(value: exporter.progress)
                            .tint(Theme.accent)
                    } else if exporter.exportedURL == nil {
                        Button("Make a fresh backup now") {
                            Task { await exporter.export(store: store) }
                        }
                        .buttonStyle(SanctumButtonStyle(kind: .primary))
                    }
                    if let url = exporter.exportedURL {
                        ShareLink(item: url, preview: SharePreview("Sanctum backup", image: Image(systemName: "lock.doc"))) {
                            Label("Save or share the backup", systemImage: "square.and.arrow.up")
                        }
                        .buttonStyle(SanctumButtonStyle(kind: .primary))
                    }
                    if let error = exporter.errorMessage {
                        Text(error)
                            .font(SanctumFont.body(14))
                            .foregroundStyle(Theme.danger)
                    }
                }

                Button(exporter.exportedURL == nil ? "Not now" : "Done") { onDone() }
                    .buttonStyle(SanctumButtonStyle(kind: .plain))
                    .frame(maxWidth: .infinity)
                    .disabled(exporter.isExporting)
            }
            .padding(.horizontal, Theme.gutter)
            .padding(.vertical, 28)
        }
        .sanctumBackground()
    }
}
