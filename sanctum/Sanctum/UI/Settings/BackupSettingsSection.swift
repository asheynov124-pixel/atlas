import SwiftUI

/// Export an encrypted backup (opens only with the Recovery Key). Restoring happens from the welcome
/// screen, because a backup installs only into an empty Sanctum.
struct BackupSettingsSection: View {
    let store: VaultStore

    @State private var exporter = BackupExportModel()

    var body: some View {
        Section {
            if exporter.isExporting {
                VStack(alignment: .leading, spacing: 8) {
                    SettingsLabel("Encrypting backup…", symbol: "lock.doc")
                    ProgressView(value: exporter.progress)
                        .tint(Theme.accent)
                }
                .padding(.vertical, 4)
            } else {
                Button {
                    Task { await exporter.export(store: store) }
                } label: {
                    SettingsLabel("Export encrypted backup", symbol: "externaldrive.badge.plus")
                }
            }

            if let url = exporter.exportedURL {
                ShareLink(item: url, preview: SharePreview("Sanctum backup", image: Image(systemName: "lock.doc"))) {
                    SettingsLabel("Save or share the backup", symbol: "square.and.arrow.up")
                }
            }

            if let error = exporter.errorMessage {
                Text(error)
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.danger)
            }
        } header: {
            Eyebrow("Backup")
        } footer: {
            // The decoy has no Erase Everything (DL-7), so its footer does not mention it.
            Text(store.session.slot == .decoy
                 ? "Backups stay encrypted wherever you put them and open only with your Recovery Key. To restore, choose “Restore from a backup” on the welcome screen of a new iPhone."
                 : "Backups stay encrypted wherever you put them and open only with your Recovery Key. To restore, choose “Restore from a backup” on the welcome screen of a new iPhone, or after Erase Everything.")
        }
        .listRowBackground(Theme.surface)
    }
}

@MainActor
@Observable
final class BackupExportModel {
    private(set) var progress: Double = 0
    private(set) var isExporting = false
    private(set) var exportedURL: URL? = nil
    private(set) var errorMessage: String? = nil

    func export(store: VaultStore) async {
        guard !isExporting else { return }
        isExporting = true
        progress = 0
        exportedURL = nil
        errorMessage = nil
        defer { isExporting = false }
        do {
            let documents = try FileManager.default.url(
                for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true
            )
            let folder = documents.appendingPathComponent("Backups", isDirectory: true)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let url = try await BackupService.exportBackup(of: store, to: folder) { value in
                Task { @MainActor in
                    self.progress = min(max(value, 0), 1)
                }
            }
            exportedURL = url
            Haptics.success()
        } catch {
            Haptics.error()
            errorMessage = "Backup failed: \(error.localizedDescription)"
        }
    }
}
