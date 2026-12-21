import SwiftUI

/// Restores a `.sanctumbackup` with its Recovery Key. Restoring only works into an empty Sanctum
/// (a new iPhone, or after Erase Everything); the vault then opens with the key and asks for a new PIN.
struct RestoreBackupSheet: View {
    let backupURL: URL

    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var keyText = ""
    @State private var isWorking = false
    @State private var message: String? = nil

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    Text("Restore a backup")
                        .font(SanctumFont.display(30))
                        .foregroundStyle(Theme.textPrimary)
                    Text("Enter the Recovery Key that belongs to this backup. It's checked before anything is installed.")
                        .font(SanctumFont.body(16))
                        .foregroundStyle(Theme.textSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                    Label(backupURL.lastPathComponent, systemImage: "archivebox")
                        .font(SanctumFont.body(14))
                        .foregroundStyle(Theme.textTertiary)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    RecoveryKeyField(text: $keyText) {
                        Task { await restore() }
                    }
                    if let message {
                        Text(message)
                            .font(SanctumFont.body(14))
                            .foregroundStyle(Theme.danger)
                            .fixedSize(horizontal: false, vertical: true)
                    }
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
                    .disabled(isWorking || keyText.count < RecoveryKeyFormatting.characterCount)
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
        }
        .interactiveDismissDisabled(isWorking)
        .presentationDetents([.large])
    }

    private func restore() async {
        guard !isWorking else { return }
        guard let key = RecoveryKey(displayString: keyText) else {
            Haptics.error()
            message = "That isn't a valid Recovery Key. Check each group for typos."
            return
        }
        isWorking = true
        defer { isWorking = false }
        message = nil

        let scoped = backupURL.startAccessingSecurityScopedResource()
        defer { if scoped { backupURL.stopAccessingSecurityScopedResource() } }

        do {
            try await BackupService.restoreBackup(from: backupURL, recoveryKey: key, into: app.lock.rootDirectory)
        } catch {
            Haptics.error()
            message = "Sanctum couldn't restore this backup. It may belong to a different Recovery Key, or this iPhone already has a vault (erase it first). \(error.localizedDescription)"
            return
        }
        // LockManager read the (empty) vault folder at launch; pick up the installed key file.
        app.lock.reloadState()

        if await app.lock.unlock(recoveryKey: key) {
            Haptics.success()
            app.isCompletingOnboarding = false
            dismiss()
            Task { await app.didUnlock() }
        } else {
            Haptics.warning()
            message = "Your backup is restored. Close and reopen Sanctum, then choose “Forgot PIN?” and use this Recovery Key."
        }
    }
}
