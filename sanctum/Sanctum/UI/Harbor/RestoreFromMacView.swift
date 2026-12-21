import SwiftUI

/// Onboarding → "Restore from your Mac". Pairs with Harbor, picks the mirror, checks the Recovery Key
/// against the mirrored key file, downloads the encrypted vault into `<root>/primary/` and unlocks it.
/// Only works into an empty Sanctum, like RestoreBackupSheet. Presented as a sheet (own NavigationStack).
struct RestoreFromMacView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss

    // Onboarding: no vault is open, and the restore installs into the primary slot, so this screen uses the
    // primary slot's pairing (`MirrorEngine.restore` and `checkRecoveryKey` do too).
    private static let slot = VaultSlot.primary

    @State private var isPaired = HarborSettings.isPaired(slot: RestoreFromMacView.slot)
    @State private var macName: String? = HarborSettings.displayName(slot: RestoreFromMacView.slot)
    @State private var vaults: [HarborVaultSummary]? = nil
    @State private var isLoadingVaults = false
    @State private var vaultID = ""
    @State private var keyText = ""
    @State private var isWorking = false
    @State private var phase: String? = nil
    @State private var message: String? = nil

    private var engine: MirrorEngine { MirrorEngine.shared }

    private var canRestore: Bool {
        !isWorking && HarborVaultID.normalized(vaultID) != nil
            && keyText.count >= RecoveryKeyFormatting.characterCount
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    header
                    if isPaired {
                        pairedRow
                        mirrorPicker
                        keySection
                        progressSection
                        if let message {
                            Text(message)
                                .font(SanctumFont.body(14))
                                .foregroundStyle(Theme.danger)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        restoreButton
                    } else {
                        HarborPairingPanel(slot: Self.slot) { pairing, hello in
                            withAnimation(Theme.spring) {
                                isPaired = true
                                macName = hello.name
                                if let hint = pairing.vaultHint, let normalized = HarborVaultID.normalized(hint) {
                                    vaultID = normalized
                                }
                            }
                            Task { await loadVaults() }
                        }
                    }
                    Text("Your Mac only ever held encrypted files. Nothing opens until your Recovery Key does.")
                        .font(SanctumFont.body(13))
                        .foregroundStyle(Theme.textTertiary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(Theme.gutter)
            }
            .sanctumBackground()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                        .disabled(isWorking)
                }
            }
            .accessibilityIdentifier("harbor.restore.view")
            .task {
                if isPaired { await loadVaults() }
            }
        }
        .interactiveDismissDisabled(isWorking)
        .presentationDetents([.large])
    }

    // MARK: Sections

    private var header: some View {
        VStack(alignment: .leading, spacing: 10) {
            LocalityBadge(locality: .yourComputer)
            Text("Restore from your Mac")
                .font(SanctumFont.display(30))
                .foregroundStyle(Theme.textPrimary)
            Text("Bring back the encrypted mirror your Mac keeps over Tailscale. Your Recovery Key is checked before anything is installed.")
                .font(SanctumFont.body(16))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var pairedRow: some View {
        HStack(spacing: 12) {
            Image(systemName: "laptopcomputer")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(Theme.yourComputer)
                .accessibilityHidden(true)
            Text("Paired with \(macName ?? "your Mac")")
                .font(SanctumFont.body(15, weight: .medium))
                .foregroundStyle(Theme.textPrimary)
            Spacer()
            Button("Change") {
                HarborSettings.clear(slot: Self.slot)
                withAnimation(Theme.spring) {
                    isPaired = false
                    vaults = nil
                    vaultID = ""
                    message = nil
                }
            }
            .font(SanctumFont.body(14, weight: .medium))
            .foregroundStyle(Theme.accent)
            .disabled(isWorking)
        }
        .padding(16)
        .sanctumCard(cornerRadius: Theme.cornerSmall)
    }

    @ViewBuilder
    private var mirrorPicker: some View {
        VStack(alignment: .leading, spacing: 10) {
            Eyebrow("Mirror")
            if isLoadingVaults {
                ProgressView().tint(Theme.accent)
            } else if let vaults, !vaults.isEmpty {
                ForEach(vaults) { vault in
                    vaultRow(vault)
                }
            } else {
                Text(vaults == nil
                     ? "Enter the Mirror ID shown in Settings → Mac Mirror on your old iPhone, or in Harbor on your Mac."
                     : "Your Mac doesn't list any mirrors. If you have the Mirror ID, enter it here.")
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.textSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            TextField("", text: $vaultID, prompt: Text("Mirror ID").foregroundStyle(Theme.textTertiary))
                .font(SanctumFont.mono(14))
                .foregroundStyle(Theme.textPrimary)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.asciiCapable)
                .padding(16)
                .sanctumCard(cornerRadius: Theme.cornerSmall)
                .disabled(isWorking)
                .accessibilityIdentifier("harbor.restore.vaultID")
        }
    }

    private func vaultRow(_ vault: HarborVaultSummary) -> some View {
        let isSelected = HarborVaultID.normalized(vaultID) == HarborVaultID.normalized(vault.id)
        return Button {
            Haptics.tap()
            vaultID = HarborVaultID.normalized(vault.id) ?? vault.id
        } label: {
            HStack(spacing: 12) {
                Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: 20, weight: .semibold))
                    .foregroundStyle(isSelected ? Theme.accent : Theme.textTertiary)
                VStack(alignment: .leading, spacing: 2) {
                    Text(vaultSubtitle(vault))
                        .font(SanctumFont.body(15, weight: .medium))
                        .foregroundStyle(Theme.textPrimary)
                    Text(vault.id)
                        .font(SanctumFont.mono(11))
                        .foregroundStyle(Theme.textTertiary)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
                Spacer(minLength: 0)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .sanctumCard(cornerRadius: Theme.cornerSmall)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(isWorking)
        .accessibilityAddTraits(isSelected ? AccessibilityTraits.isSelected : AccessibilityTraits())
    }

    private func vaultSubtitle(_ vault: HarborVaultSummary) -> String {
        var parts: [String] = []
        if let bytes = vault.bytes { parts.append(Format.bytes(bytes)) }
        if let date = vault.updatedDate {
            parts.append("updated " + date.formatted(.relative(presentation: .named)))
        }
        return parts.isEmpty ? "Mirror" : parts.joined(separator: " · ")
    }

    private var keySection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Eyebrow("Recovery Key")
            RecoveryKeyField(text: $keyText) {
                if canRestore { Task { await restore() } }
            }
            .disabled(isWorking)
        }
    }

    @ViewBuilder
    private var progressSection: some View {
        if isWorking {
            VStack(alignment: .leading, spacing: 8) {
                Text(phase ?? "Working…")
                    .font(SanctumFont.body(14, weight: .medium))
                    .foregroundStyle(Theme.textSecondary)
                if let progress = engine.restoreProgress {
                    ProgressView(value: progress)
                        .tint(Theme.accent)
                } else {
                    ProgressView()
                        .tint(Theme.accent)
                }
                Text("Keep Sanctum open until this finishes.")
                    .font(SanctumFont.body(12))
                    .foregroundStyle(Theme.textTertiary)
            }
        }
    }

    private var restoreButton: some View {
        Button {
            Task { await restore() }
        } label: {
            if isWorking {
                ProgressView().tint(.black)
            } else {
                Text("Restore")
            }
        }
        .buttonStyle(SanctumButtonStyle(kind: .primary))
        .disabled(!canRestore)
        .accessibilityIdentifier("harbor.restore.start")
    }

    // MARK: Actions

    private func loadVaults() async {
        guard let client = HarborClient.paired(slot: Self.slot) else { return }
        isLoadingVaults = true
        defer { isLoadingVaults = false }
        do {
            let listed = try await client.listVaults()
            vaults = listed
            if vaultID.isEmpty, let listed, listed.count == 1,
               let only = HarborVaultID.normalized(listed[0].id) {
                vaultID = only
            }
        } catch is CancellationError {
            return
        } catch {
            vaults = nil
            message = MirrorEngine.message(for: error)
        }
    }

    private func restore() async {
        guard !isWorking else { return }
        guard let vault = HarborVaultID.normalized(vaultID) else {
            Haptics.error()
            message = "That Mirror ID doesn't look right. It's a long code with dashes."
            return
        }
        guard let key = RecoveryKey(displayString: keyText) else {
            Haptics.error()
            message = "That isn't a valid Recovery Key. Check each group for typos."
            return
        }
        isWorking = true
        defer {
            isWorking = false
            phase = nil
        }
        message = nil

        do {
            phase = "Checking your Recovery Key…"
            guard try await engine.checkRecoveryKey(key, vaultID: vault) else {
                Haptics.error()
                message = "This Recovery Key doesn't open that mirror."
                return
            }
            phase = "Bringing your vault back…"
            try await engine.restore(into: app.lock.rootDirectory, vaultID: vault)
        } catch is CancellationError {
            message = "The restore was stopped. Nothing was installed."
            return
        } catch {
            Haptics.error()
            message = MirrorEngine.message(for: error)
            return
        }

        // LockManager read the (empty) vault folder at launch; pick up the installed key file.
        phase = "Unlocking…"
        app.lock.reloadState()
        if await app.lock.unlock(recoveryKey: key) {
            Haptics.success()
            app.isCompletingOnboarding = false
            dismiss()
            Task { await app.didUnlock() }
        } else {
            Haptics.warning()
            message = "Your vault is restored. Close and reopen Sanctum, then choose “Forgot PIN?” and use this Recovery Key."
        }
    }
}
