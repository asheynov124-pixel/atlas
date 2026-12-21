// Studio settings: API keys (Keychain, this iPhone only), local Mac backends, and what each locality means.

import SwiftUI

struct StudioSettingsView: View {
    @Environment(\.dismiss) private var dismiss

    private let providers: [any StudioProvider] = StudioProviders.all

    @State private var drawThingsURL = LocalBackendSettings.drawThingsBaseURL
    @State private var comfyURL = LocalBackendSettings.comfyBaseURL
    @State private var probe: ProbeState = .idle

    private enum ProbeState: Equatable {
        case idle, testing, reachable, unreachable
    }

    private var keyedProviders: [any StudioProvider] { providers.filter { $0.requiresAPIKey } }

    var body: some View {
        NavigationStack {
            Form {
                privacySection
                if !keyedProviders.isEmpty {
                    Section {
                        ForEach(keyedProviders, id: \.id) { provider in
                            APIKeyRow(providerID: provider.id,
                                      name: provider.displayName,
                                      symbol: provider.symbol,
                                      locality: provider.locality)
                        }
                    } header: {
                        Text("API keys")
                    } footer: {
                        Text("Keys are saved in the Keychain on this iPhone only. They are never synced, backed up or shown again.")
                    }
                }
                drawThingsSection
                comfySection
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("Studio Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") {
                        saveURLs()
                        dismiss()
                    }
                    .fontWeight(.semibold)
                }
            }
            .onDisappear(perform: saveURLs)
        }
        .preferredColorScheme(.dark)
        .tint(Theme.accent)
    }

    // MARK: Sections

    private var privacySection: some View {
        Section {
            LocalityExplainer(locality: .onDevice,
                              text: "Computed on this iPhone. Nothing leaves it: edits, Image Playground and on-device models.")
            LocalityExplainer(locality: .yourComputer,
                              text: "Sent over your own Wi-Fi or Tailscale to your Mac, and straight back. No server in between.")
            LocalityExplainer(locality: .cloud,
                              text: "Sent to the provider you chose, with your key. Their privacy policy applies. Results come back into the vault, encrypted.")
        } header: {
            Text("Where your pixels go")
        }
    }

    private var drawThingsSection: some View {
        Section {
            TextField("http://100.x.y.z:7860", text: $drawThingsURL)
                .keyboardType(.URL)
                .textContentType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .font(SanctumFont.mono(15))
                .onChange(of: drawThingsURL) { _, _ in probe = .idle }
            HStack {
                Button {
                    testDrawThings()
                } label: {
                    Label("Test connection", systemImage: "antenna.radiowaves.left.and.right")
                }
                .disabled(drawThingsURL.trimmingCharacters(in: .whitespaces).isEmpty || probe == .testing)
                Spacer()
                probeStatus
            }
        } header: {
            Text("Draw Things on your Mac")
        } footer: {
            Text("In Draw Things on your Mac: Settings → API Server → enable HTTP, then use your Mac's Tailscale address, e.g. http://100.x.y.z:7860")
        }
    }

    private var comfySection: some View {
        Section {
            TextField("http://100.x.y.z:8188", text: $comfyURL)
                .keyboardType(.URL)
                .textContentType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .font(SanctumFont.mono(15))
        } header: {
            Text("ComfyUI")
        } footer: {
            Text("Start ComfyUI with --listen so other devices can reach it, then enter its address (port 8188 by default).")
        }
    }

    @ViewBuilder
    private var probeStatus: some View {
        switch probe {
        case .idle:
            EmptyView()
        case .testing:
            ProgressView().controlSize(.small)
        case .reachable:
            Label("Connected", systemImage: "checkmark.circle.fill")
                .foregroundStyle(Theme.success)
                .font(SanctumFont.body(14, weight: .medium))
        case .unreachable:
            Label("No answer", systemImage: "xmark.circle.fill")
                .foregroundStyle(Theme.danger)
                .font(SanctumFont.body(14, weight: .medium))
        }
    }

    // MARK: Actions

    private func saveURLs() {
        LocalBackendSettings.drawThingsBaseURL = drawThingsURL.trimmingCharacters(in: .whitespacesAndNewlines)
        LocalBackendSettings.comfyBaseURL = comfyURL.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func testDrawThings() {
        saveURLs()
        let url = LocalBackendSettings.drawThingsBaseURL
        probe = .testing
        Task {
            let reachable = await DrawThingsProvider.probe(baseURL: url)
            probe = reachable ? .reachable : .unreachable
            if reachable { Haptics.success() } else { Haptics.error() }
        }
    }
}

private struct LocalityExplainer: View {
    let locality: Locality
    let text: String

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            LocalityBadge(locality: locality)
            Text(text)
                .font(SanctumFont.body(14))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}

/// One provider's key: paste or type it, save to the Keychain, or remove it.
private struct APIKeyRow: View {
    let providerID: String
    let name: String
    let symbol: String
    let locality: Locality

    @State private var draft = ""
    @State private var hasKey = false
    @State private var isConfirmingRemoval = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                Image(systemName: symbol)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(Theme.accent)
                    .frame(width: 28)
                Text(name).font(SanctumFont.body(16, weight: .semibold))
                Spacer()
                LocalityBadge(locality: locality)
            }

            if hasKey {
                HStack {
                    Label("Saved in Keychain on this iPhone", systemImage: "key.fill")
                        .font(SanctumFont.body(13))
                        .foregroundStyle(Theme.success)
                    Spacer()
                    Button("Remove", role: .destructive) { isConfirmingRemoval = true }
                        .buttonStyle(.borderless)
                        .font(SanctumFont.body(14, weight: .medium))
                }
            } else {
                HStack(spacing: 8) {
                    SecureField("Paste your \(name) API key", text: $draft)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .font(SanctumFont.mono(14))
                        .submitLabel(.done)
                        .onSubmit(save)
                    PasteButton(payloadType: String.self) { strings in
                        guard let pasted = strings.first else { return }
                        Task { @MainActor in draft = pasted.trimmingCharacters(in: .whitespacesAndNewlines) }
                    }
                    .labelStyle(.iconOnly)
                    .buttonBorderShape(.capsule)
                    .accessibilityLabel("Paste API key")
                }
                if !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    Button("Save key", action: save)
                        .buttonStyle(.borderless)
                        .font(SanctumFont.body(15, weight: .semibold))
                }
            }
        }
        .padding(.vertical, 4)
        .onAppear { hasKey = !(APIKeyStore.key(for: providerID) ?? "").isEmpty }
        .confirmationDialog("Remove the \(name) key from this iPhone?", isPresented: $isConfirmingRemoval, titleVisibility: .visible) {
            Button("Remove Key", role: .destructive) {
                APIKeyStore.setKey(nil, for: providerID)
                hasKey = false
                Haptics.warning()
            }
        }
    }

    private func save() {
        let key = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !key.isEmpty else { return }
        APIKeyStore.setKey(key, for: providerID)
        draft = ""
        hasKey = !(APIKeyStore.key(for: providerID) ?? "").isEmpty
        if hasKey { Haptics.success() } else { Haptics.error() }
    }
}
