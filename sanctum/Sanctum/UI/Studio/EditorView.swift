// Full-screen on-device editor. Photo on black, glass dock below, "Save as copy" never touches the original.

import SwiftUI

struct EditorView: View {
    let itemID: UUID

    @Environment(AppModel.self) private var app
    @State private var model: EditorModel
    @State private var isConfirmingDiscard = false

    init(itemID: UUID) {
        self.itemID = itemID
        _model = State(initialValue: EditorModel(itemID: itemID))
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let store = app.store {
                content(store: store)
                    .task { await model.load(store: store) }
            } else {
                ProgressView().tint(Theme.accent)
            }
        }
        .preferredColorScheme(.dark)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(AXID.editorView)
        .confirmationDialog("Discard your edits?", isPresented: $isConfirmingDiscard, titleVisibility: .visible) {
            Button("Discard Edits", role: .destructive) { close() }
            Button("Keep Editing", role: .cancel) {}
        }
    }

    @ViewBuilder
    private func content(store: VaultStore) -> some View {
        switch model.phase {
        case .loading:
            VStack(spacing: 0) {
                topBar(store: store)
                ZStack {
                    if let placeholder = model.placeholder {
                        Image(uiImage: placeholder).resizable().scaledToFit().opacity(0.6)
                    }
                    ProgressView().tint(Theme.accent)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        case .ready:
            VStack(spacing: 12) {
                topBar(store: store)
                EditorCanvas(model: model)
                    .padding(.horizontal, 6)
                if let notice = model.notice {
                    NoticeBanner(text: notice) { model.notice = nil }
                        .padding(.horizontal, 16)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
                EditorDock(model: model)
            }
            .animation(Theme.spring, value: model.notice)
        case .video:
            VideoEditingComingSoon(placeholder: model.placeholder,
                                   onClose: close,
                                   onSoundtrack: openSoundtrackComposer)
        case .unsupported(let message), .failed(let message):
            VStack(spacing: 0) {
                topBar(store: store)
                ContentUnavailableView {
                    Label("Can't edit this", systemImage: "exclamationmark.triangle")
                } description: {
                    Text(message)
                } actions: {
                    Button("Close", action: close).buttonStyle(SanctumButtonStyle(kind: .secondary))
                }
                .frame(maxHeight: .infinity)
            }
        }
    }

    private func topBar(store: VaultStore) -> some View {
        HStack(spacing: 12) {
            Button("Cancel") {
                if model.hasEdits { isConfirmingDiscard = true } else { close() }
            }
            .font(SanctumFont.body(17))
            .foregroundStyle(Theme.textPrimary)
            .frame(minHeight: 44)
            .disabled(model.isSaving)

            Spacer()

            if model.hasEdits && model.phase == .ready {
                Button {
                    model.resetAll()
                } label: {
                    Text("Reset").font(SanctumFont.body(15, weight: .medium))
                }
                .foregroundStyle(Theme.textSecondary)
                .frame(minHeight: 44)
                .disabled(model.isSaving)
                .transition(.opacity)
            }

            Button {
                Task { await save(store: store) }
            } label: {
                HStack(spacing: 6) {
                    if model.isSaving {
                        ProgressView().controlSize(.small).tint(.black)
                    }
                    Text(model.isSaving ? "Saving…" : "Save as Copy")
                }
            }
            .buttonStyle(SanctumButtonStyle(kind: .primary))
            .fixedSize()
            .disabled(!model.hasEdits || model.isSaving || model.phase != .ready)
            .accessibilityHint("Saves a new photo to your vault. The original stays as it is.")
        }
        .padding(.horizontal, 16)
        .padding(.top, 6)
        .animation(Theme.snappy, value: model.hasEdits)
    }

    private func save(store: VaultStore) async {
        let isSaved = await model.saveCopy(store: store)
        guard app.isShowing(store) else { return }
        if isSaved {
            Haptics.success()
            app.showToast("Saved to Library")
            close()
        } else {
            Haptics.error()
        }
    }

    private func close() {
        app.sheet = nil
    }

    private func openSoundtrackComposer() {
        StudioComposerHandoff.open(StudioComposerDraft(mode: .music, providerID: "elevenlabs"), seed: itemID, app: app)
    }
}

private struct NoticeBanner: View {
    let text: String
    let onDismiss: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "exclamationmark.circle.fill").foregroundStyle(Theme.cloud)
            Text(text)
                .font(SanctumFont.body(14))
                .foregroundStyle(Theme.textPrimary)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button(action: onDismiss) {
                Image(systemName: "xmark").font(.system(size: 13, weight: .bold))
                    .frame(width: 44, height: 44)
            }
            .foregroundStyle(Theme.textSecondary)
            .accessibilityLabel("Dismiss")
        }
        .padding(.leading, 14)
        .sanctumGlass(cornerRadius: 18)
    }
}

/// Friendly state for videos until video editing ships.
private struct VideoEditingComingSoon: View {
    let placeholder: UIImage?
    let onClose: () -> Void
    let onSoundtrack: () -> Void

    var body: some View {
        ZStack {
            if let placeholder {
                Image(uiImage: placeholder)
                    .resizable()
                    .scaledToFill()
                    .ignoresSafeArea()
                    .blur(radius: 24)
                    .opacity(0.45)
            }
            VStack(spacing: 0) {
                HStack {
                    Spacer()
                    GlassIconButton(systemName: "xmark", label: "Close", action: onClose)
                }
                .padding(.horizontal, 16)
                .padding(.top, 6)

                Spacer()

                VStack(spacing: 16) {
                    Image(systemName: "film.stack")
                        .font(.system(size: 40, weight: .light))
                        .foregroundStyle(Theme.accent)
                    Text("Video editing is coming")
                        .font(SanctumFont.display(28))
                        .foregroundStyle(Theme.textPrimary)
                        .multilineTextAlignment(.center)
                    Text("Trim, looks and stabilisation are on the way. In the meantime, Studio can score it.")
                        .font(SanctumFont.body(15))
                        .foregroundStyle(Theme.textSecondary)
                        .multilineTextAlignment(.center)
                    Button(action: onSoundtrack) {
                        Label("Add a soundtrack (ElevenLabs)", systemImage: "music.note")
                    }
                    .buttonStyle(SanctumButtonStyle(kind: .primary))
                    .padding(.top, 6)
                    Text("Your prompt and the music are handled by ElevenLabs with your key. The video stays here.")
                        .font(SanctumFont.body(12))
                        .foregroundStyle(Theme.textTertiary)
                        .multilineTextAlignment(.center)
                }
                .padding(24)
                .sanctumGlass(cornerRadius: 28)
                .padding(.horizontal, Theme.gutter)

                Spacer()
            }
        }
    }
}
