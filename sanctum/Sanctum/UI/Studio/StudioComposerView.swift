// Full-screen generator. Mode → provider & model → prompt and parameters → Generate → keep what you like.

import SwiftUI

struct StudioComposerView: View {
    let seedItemID: UUID?
    /// The vault that was open when the composer appeared; its settings and providers stay bound to it.
    let slot: VaultSlot

    @Environment(AppModel.self) private var app
    @State private var model: StudioComposerModel
    @State private var audio = AudioPreviewPlayer()
    @State private var showSettings = false
    @State private var showPicker = false
    @State private var toast: String?
    @FocusState private var promptFocused: Bool

    init(seedItemID: UUID?, slot: VaultSlot) {
        self.seedItemID = seedItemID
        self.slot = slot
        _model = State(initialValue: StudioComposerModel(seedItemID: seedItemID, slot: slot))
    }

    var body: some View {
        ZStack(alignment: .top) {
            Theme.background.ignoresSafeArea()
            if let store = app.store {
                content(store: store)
                    .task {
                        model.configure(draft: StudioComposerHandoff.take(), seedItem: seedItemID.flatMap { store.item(id: $0) })
                        await model.loadSeed(store: store)
                    }
                    .sheet(isPresented: $showPicker) {
                        VaultPhotoPicker(store: store) { id in
                            Task { await model.chooseSource(itemID: id, store: store) }
                        }
                    }
            } else {
                ProgressView().tint(Theme.accent).frame(maxHeight: .infinity)
            }

            if let toast {
                StudioToast(text: toast)
                    .padding(.top, 8)
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .zIndex(1)
            }
        }
        .preferredColorScheme(.dark)
        .animation(Theme.spring, value: toast)
        .sheet(isPresented: $showSettings, onDismiss: { model.settingsDidClose() }) {
            StudioSettingsView(slot: slot)
        }
        .onDisappear {
            audio.stop()
            model.cleanUp()
        }
    }

    private func content(store: VaultStore) -> some View {
        VStack(spacing: 0) {
            header
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    if model.showsSourcePicker || model.sourceImage != nil {
                        ComposerSourceSection(model: model, onChoose: { showPicker = true })
                    }
                    if model.availableModes.isEmpty {
                        ContentUnavailableView("No Studio tools",
                                               systemImage: "sparkles",
                                               description: Text("No generators are available on this iPhone yet."))
                    } else {
                        ComposerModePicker(model: model)
                        ComposerProviderSection(model: model, onOpenSettings: { showSettings = true })
                        promptEditor
                        ComposerOptionsSection(model: model)
                    }
                    if model.isRunning {
                        ComposerProgressCard(model: model)
                            .transition(.opacity.combined(with: .move(edge: .bottom)))
                    }
                    if let error = model.errorText {
                        ComposerErrorCard(text: error,
                                          opensSettings: model.errorOpensSettings,
                                          onOpenSettings: { showSettings = true },
                                          onDismiss: { model.dismissError() })
                            .transition(.opacity)
                    }
                    if !model.results.isEmpty {
                        resultsSection(store: store)
                    }
                }
                .padding(.horizontal, Theme.gutter)
                .padding(.top, 8)
                .padding(.bottom, 24)
                .animation(Theme.spring, value: model.isRunning)
                .animation(Theme.spring, value: model.errorText)
                .animation(Theme.spring, value: model.mode)
            }
            .scrollDismissesKeyboard(.interactively)
            .safeAreaInset(edge: .bottom) { generateBar }
        }
    }

    // MARK: Header

    private var header: some View {
        HStack(spacing: 12) {
            GlassIconButton(systemName: "xmark", label: "Close") {
                model.rememberPrompt()
                app.sheet = nil
            }
            Spacer()
            Text("Studio")
                .font(SanctumFont.display(22))
                .foregroundStyle(Theme.textPrimary)
            Spacer()
            GlassIconButton(systemName: "gearshape", label: "Studio settings") { showSettings = true }
        }
        .padding(.horizontal, Theme.gutter)
        .padding(.vertical, 8)
    }

    // MARK: Prompt

    private var promptEditor: some View {
        VStack(alignment: .leading, spacing: 8) {
            StudioSectionHeader(title: model.mode == .voice ? "Script" : "Prompt",
                                trailing: model.promptIsOptional ? "Optional" : nil)
            TextField(model.mode.promptPlaceholder, text: $model.prompt, axis: .vertical)
                .lineLimit(3...10)
                .font(SanctumFont.body(17))
                .foregroundStyle(Theme.textPrimary)
                .tint(Theme.accent)
                .focused($promptFocused)
                .padding(16)
                .frame(minHeight: 120, alignment: .topLeading)
                .sanctumCard(cornerRadius: Theme.corner)
                .accessibilityIdentifier(AXID.studioPrompt)
                .accessibilityLabel(model.mode == .voice ? "Script" : "Prompt")
                .toolbar {
                    ToolbarItemGroup(placement: .keyboard) {
                        Spacer()
                        Button("Done") { promptFocused = false }
                    }
                }
        }
    }

    // MARK: Results

    private func resultsSection(store: VaultStore) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            StudioSectionHeader(title: "Results", trailing: "\(model.results.count)")
            TabView(selection: $model.focusedResultID) {
                ForEach(model.results) { result in
                    StudioResultCard(result: result,
                                     audio: audio,
                                     canUseAsInput: result.image != nil && model.availableModes.contains(.edit),
                                     canReroll: !model.isRunning,
                                     onKeep: { keep(result.id, store: store) },
                                     onDiscard: { withAnimation(Theme.spring) { model.discard(result.id) } },
                                     onUseAsInput: { model.useAsInput(result.id) },
                                     onReroll: { model.reroll(result.id) })
                        .padding(.horizontal, 2)
                        .padding(.bottom, 34)
                        .tag(Optional(result.id))
                }
            }
            .tabViewStyle(.page(indexDisplayMode: model.results.count > 1 ? .always : .never))
            .frame(height: 520)
        }
    }

    private func keep(_ id: UUID, store: VaultStore) {
        Task {
            if await model.keep(id, store: store) {
                Haptics.success()
                show(toast: "Saved to Library · encrypted")
            } else {
                Haptics.error()
            }
        }
    }

    private func show(toast text: String) {
        toast = text
        Task {
            try? await Task.sleep(nanoseconds: 2_200_000_000)
            if toast == text { toast = nil }
        }
    }

    // MARK: Generate

    private var generateBar: some View {
        Button {
            promptFocused = false
            if model.isRunning { model.cancel() } else { model.generate() }
        } label: {
            HStack(spacing: 8) {
                Image(systemName: model.isRunning ? "stop.fill" : "sparkles")
                Text(model.isRunning ? "Cancel" : generateTitle)
            }
            .frame(maxWidth: .infinity, minHeight: 30)
        }
        .buttonStyle(SanctumButtonStyle(kind: model.isRunning ? .secondary : .primary))
        .disabled(!model.isRunning && !model.canGenerate)
        .accessibilityIdentifier(AXID.studioGenerate)
        .padding(.horizontal, Theme.gutter)
        .padding(.top, 10)
        .padding(.bottom, 6)
        .background {
            LinearGradient(colors: [Theme.background.opacity(0), Theme.background],
                           startPoint: .top, endPoint: .center)
                .ignoresSafeArea()
        }
    }

    private var generateTitle: String {
        switch model.mode {
        case .image, .edit:
            return model.supportsCount && model.count > 1 ? "Generate \(model.count)" : "Generate"
        case .video: return "Make video"
        case .voice: return "Speak"
        case .sound: return "Make sound"
        case .music: return "Compose"
        }
    }
}
