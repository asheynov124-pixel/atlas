import SwiftUI

/// Erase everything, behind two confirmations (a dialog, then typing ERASE).
struct DangerZoneSection: View {
    @Environment(AppModel.self) private var app

    @State private var confirmsFirst = false
    @State private var confirmsSecond = false
    @State private var typed = ""
    @State private var isErasing = false

    private static let confirmationWord = "ERASE"

    var body: some View {
        Section {
            Button(role: .destructive) {
                confirmsFirst = true
            } label: {
                if isErasing {
                    HStack(spacing: 10) {
                        ProgressView()
                        Text("Erasing…")
                    }
                } else {
                    SettingsLabel("Erase everything", symbol: "exclamationmark.octagon", tint: Theme.danger)
                }
            }
            .disabled(isErasing)
        } header: {
            Eyebrow("Danger zone", color: Theme.danger)
        } footer: {
            Text("Deletes every vault, key and exported backup in Sanctum on this iPhone. Without a backup saved somewhere else and its Recovery Key, nothing can be recovered.")
        }
        .listRowBackground(Theme.surface)
        .confirmationDialog("Erase everything in Sanctum?", isPresented: $confirmsFirst, titleVisibility: .visible) {
            Button("Continue", role: .destructive) {
                typed = ""
                confirmsSecond = true
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("All photos, videos, Studio creations, albums and keys will be destroyed. Only backups you saved outside Sanctum survive.")
        }
        .alert("Type \(Self.confirmationWord) to confirm", isPresented: $confirmsSecond) {
            TextField(Self.confirmationWord, text: $typed)
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
            Button("Erase Everything", role: .destructive) {
                guard typed.trimmingCharacters(in: .whitespaces).uppercased() == Self.confirmationWord else {
                    Haptics.error()
                    return
                }
                Task { await erase() }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This is permanent.")
        }
    }

    private func erase() async {
        guard !isErasing else { return }
        isErasing = true
        defer { isErasing = false }
        do {
            try await app.eraseEverything()
            Haptics.warning()
        } catch {
            Haptics.error()
            app.showToast(error is BackupsNotErased
                ? "Your vaults are erased. An exported backup is still being deleted."
                : "Couldn't erase everything. Try again.", evenWhenLocked: true)
        }
    }
}
