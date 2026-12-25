import SwiftUI

/// Replacing the Recovery Key, start to finish: the PIN, the new key with its hold-and-type check, then a fresh backup.
/// Nothing changes until the check is passed (DL-6). Opened from Settings, and from the notice after an unlock when
/// setup or an earlier replacement was cut short.
struct RecoveryKeyReplacementView: View {
    /// Setup never finished, so there is no key the owner is known to have: no "current key" to keep.
    let isFirstKey: Bool
    let onClose: () -> Void

    private enum Step {
        case pin
        case key(RecoveryKey)
        case freshBackup
    }

    @Environment(AppModel.self) private var app
    @State private var step: Step = .pin
    @State private var isBusy = false

    private var controls: VaultControls? {
        app.store.map { VaultControls(lock: app.lock, store: $0) }
    }

    var body: some View {
        Group {
            switch step {
            case .pin:
                OwnerPINCheckSheet(purpose: .replaceRecoveryKey) { showCandidate() }
            case .key(let key):
                RecoveryKeyView(key: key, isFirstTime: isFirstKey, confirmationRequired: true,
                                onCancel: { cancel() },
                                onFinished: { Task { await commit(key) } })
                    .disabled(isBusy)
                    .interactiveDismissDisabled()
            case .freshBackup:
                FreshBackupSheet(store: app.store, isFirstKey: isFirstKey) { onClose() }
                    .interactiveDismissDisabled()
            }
        }
    }

    /// Phase 1: show a candidate key. The vault isn't touched until the owner passes the check.
    private func showCandidate() {
        do {
            guard let controls else { throw LockManagerError.notUnlocked }
            step = .key(try controls.makeRecoveryKeyCandidate())
        } catch {
            Haptics.error()
            app.showToast("Couldn't create a new Recovery Key")
            onClose()
        }
    }

    private func cancel() {
        controls?.discardRecoveryKeyCandidate()
        onClose()
    }

    /// Phase 2: the owner saved and typed back the key; only now is the new envelope written.
    private func commit(_ key: RecoveryKey) async {
        guard !isBusy else { return }
        isBusy = true
        defer { isBusy = false }
        let openStore = app.store
        do {
            guard let controls else { throw LockManagerError.notUnlocked }
            try await controls.commitRecoveryKey(key)
            step = .freshBackup
        } catch {
            guard app.isShowing(openStore) else { return }
            Haptics.error()
            controls?.discardRecoveryKeyCandidate()
            app.showToast(isFirstKey
                ? "Couldn't save the new key. Try again."
                : "Couldn't save the new key. Your current Recovery Key still works.")
            onClose()
        }
    }
}

/// After a Recovery Key change: says plainly which key opens which backup and offers a backup made with the new key.
private struct FreshBackupSheet: View {
    let store: VaultStore?
    let isFirstKey: Bool
    let onDone: () -> Void

    @Environment(AppModel.self) private var app
    @State private var exporter = BackupExportModel()

    private var explanation: String {
        if isFirstKey {
            return "Your new key now unlocks this iPhone if you forget your PIN. Make an encrypted backup when you can: it opens with this key on a new iPhone."
        }
        return "Your new key now unlocks this iPhone. Your vault's encryption key hasn't changed, so backups you made earlier still open with your previous Recovery Key, and the new key can't open them. Make a fresh backup now, then delete the old ones, or keep them as safe as the old key."
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Eyebrow("New Recovery Key saved", color: Theme.accent)
                Text("Make a fresh backup")
                    .font(SanctumFont.display(30))
                    .foregroundStyle(Theme.textPrimary)
                Text(explanation)
                    .font(SanctumFont.body(16))
                    .foregroundStyle(Theme.textSecondary)
                    .fixedSize(horizontal: false, vertical: true)

                if let store {
                    if exporter.isExporting {
                        ProgressView(value: exporter.progress)
                            .tint(Theme.accent)
                    } else if exporter.exportedURL == nil {
                        Button("Make a fresh backup now") {
                            Task { await exporter.export(store: store, to: app.backups) }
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
