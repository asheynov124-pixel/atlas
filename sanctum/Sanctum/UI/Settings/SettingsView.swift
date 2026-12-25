import SwiftUI

/// App settings. Every change goes through `LockManager` (keys, unlock methods) or `store.settings`
/// (per-vault preferences, saved encrypted inside the index).
struct SettingsView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Group {
                if let store = app.store {
                    SettingsList(store: store)
                } else {
                    SplashView()
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        Haptics.tap()
                        dismiss()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 15, weight: .semibold))
                    }
                    .accessibilityLabel(Text("Close"))
                    .accessibilityIdentifier(AXID.settingsClose)
                }
            }
        }
        .tint(Theme.accent)
    }
}

private struct SettingsList: View {
    @Bindable var store: VaultStore
    @Environment(AppModel.self) private var app

    @State private var confirmsEmptyTrash = false

    var body: some View {
        List {
            // Every vault shows the same sections, so Settings never says which one is open. What a row may change
            // from the decoy is decided where it acts: `VaultControls`, and `AppModel.eraseEverything` (DL-7).
            ForEach(SettingsSectionID.allCases) { section in
                sectionView(section)
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .sanctumBackground()
        .accessibilityIdentifier(AXID.settingsView)
        .onChange(of: store.settings) { _, _ in
            app.mirrorLockSettings(from: store)
        }
        .confirmationDialog(
            "Permanently delete \(store.trash.count) \(store.trash.count == 1 ? "item" : "items")?",
            isPresented: $confirmsEmptyTrash,
            titleVisibility: .visible
        ) {
            Button("Delete Permanently", role: .destructive) {
                store.emptyTrash()
                Haptics.success()
                app.showToast("Recently Deleted is empty")
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This can't be undone.")
        }
    }

    // MARK: Sections

    @ViewBuilder
    private func sectionView(_ section: SettingsSectionID) -> some View {
        switch section {
        case .security: SecuritySettingsSection(store: store)
        case .disguise: DisguiseSettingsSection(store: store)
        case .protection: protectionSection
        case .library: librarySection
        case .storage: storageSection
        case .backup: BackupSettingsSection(store: store)
        // Each vault has its own pairing and Mirror ID.
        case .macMirror: macMirrorSection
        case .studio: studioSection
        case .about: aboutSection
        case .dangerZone: DangerZoneSection()
        }
    }

    private var protectionSection: some View {
        Section {
            Picker(selection: $store.settings.autoLockSeconds) {
                Text("Immediately").tag(0)
                Text("After 30 seconds").tag(30)
                Text("After 1 minute").tag(60)
                Text("After 5 minutes").tag(300)
            } label: {
                SettingsLabel("Auto-lock", symbol: "lock.rotation")
            }

            Toggle(isOn: $store.settings.intruderCaptureEnabled) {
                SettingsLabel("Break-in photos", symbol: "camera.metering.unknown")
            }
            if store.settings.intruderCaptureEnabled {
                Stepper(value: $store.settings.intruderAttemptThreshold, in: 1...5) {
                    let count = store.settings.intruderAttemptThreshold
                    Text("After \(count) wrong \(count == 1 ? "PIN" : "PINs")")
                        .font(SanctumFont.body(16))
                        .foregroundStyle(Theme.textSecondary)
                }
            }

            Toggle(isOn: $store.settings.lockOnScreenRecording) {
                SettingsLabel("Lock when screen recording", symbol: "record.circle")
            }
        } header: {
            Eyebrow("Protection")
        } footer: {
            Text("Break-in photos are taken silently with the front camera after wrong PINs, and stored encrypted. Sanctum always hides itself in the app switcher.")
        }
        .listRowBackground(Theme.surface)
    }

    private var librarySection: some View {
        Section {
            Picker(selection: $store.settings.deleteOriginals) {
                Text("Ask each time").tag(DeleteOriginalsPolicy.ask)
                Text("Always").tag(DeleteOriginalsPolicy.always)
                Text("Never").tag(DeleteOriginalsPolicy.never)
            } label: {
                SettingsLabel("Delete originals", symbol: "trash.square")
            }
            Toggle(isOn: $store.settings.searchIndexingEnabled) {
                SettingsLabel("On-device search", symbol: "text.magnifyingglass")
            }
        } header: {
            Eyebrow("Import & Library")
        } footer: {
            Text("After importing, Sanctum can remove the originals from Photos so they only live in your vault. Search labels are made on this iPhone and stored encrypted.")
        }
        .listRowBackground(Theme.surface)
    }

    private var storageSection: some View {
        Section {
            LabeledContent {
                Text("\(store.library.count)")
                    .foregroundStyle(Theme.textSecondary)
            } label: {
                SettingsLabel("Items", symbol: "photo.stack")
            }
            LabeledContent {
                Text(Format.bytes(store.storageBytes))
                    .foregroundStyle(Theme.textSecondary)
            } label: {
                SettingsLabel("Encrypted on this iPhone", symbol: "internaldrive")
            }
            Button(role: .destructive) {
                confirmsEmptyTrash = true
            } label: {
                SettingsLabel("Empty Recently Deleted", symbol: "trash", tint: Theme.danger)
            }
            .disabled(store.trash.isEmpty)
        } header: {
            Eyebrow("Storage")
        }
        .listRowBackground(Theme.surface)
    }

    private var macMirrorSection: some View {
        Section {
            NavigationLink {
                MacMirrorView(slot: store.session.slot)
            } label: {
                SettingsLabel("Mac Mirror", symbol: "laptopcomputer")
            }
            .accessibilityIdentifier(AXID.settingsMacMirror)
        } header: {
            Eyebrow("Your Mac")
        }
        .listRowBackground(Theme.surface)
    }

    private var studioSection: some View {
        Section {
            HStack(spacing: 12) {
                SettingsLabel("AI keys & Draw Things are in Studio → Settings", symbol: "sparkles")
                    .fixedSize(horizontal: false, vertical: true)
            }
            .foregroundStyle(Theme.textSecondary)
        } header: {
            Eyebrow("Studio")
        }
        .listRowBackground(Theme.surface)
    }

    private var aboutSection: some View {
        Section {
            LabeledContent {
                Text(Self.versionString)
                    .foregroundStyle(Theme.textSecondary)
            } label: {
                SettingsLabel("Version", symbol: "info.circle")
            }
            NavigationLink {
                ProtectionExplainerView(store: store)
            } label: {
                SettingsLabel("How Sanctum protects you", symbol: "checkmark.shield")
            }
        } header: {
            Eyebrow("About")
        }
        .listRowBackground(Theme.surface)
    }

    private static var versionString: String {
        let info = Bundle.main.infoDictionary
        let version = info?["CFBundleShortVersionString"] as? String ?? "1.0"
        let build = info?["CFBundleVersion"] as? String ?? "1"
        return "\(version) (\(build))"
    }
}

/// Icon + title row label used throughout Settings.
struct SettingsLabel: View {
    let title: String
    let symbol: String
    var tint: Color = Theme.accent

    init(_ title: String, symbol: String, tint: Color = Theme.accent) {
        self.title = title
        self.symbol = symbol
        self.tint = tint
    }

    var body: some View {
        Label {
            Text(title)
                .font(SanctumFont.body(16))
                .foregroundStyle(tint == Theme.danger ? Theme.danger : Theme.textPrimary)
        } icon: {
            Image(systemName: symbol)
                .foregroundStyle(tint)
        }
    }
}
