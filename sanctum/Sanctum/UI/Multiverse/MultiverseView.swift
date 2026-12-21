// Multiverse: one prompt (and optional photo) fans out to up to four Studio providers at once. Results stream
// into side-by-side universes; keep the winner, or fork a universe to use its output as the next input.
// Presented full screen via `AppSheet.multiverse(UUID?)` (see docs/integration/INTEGRATION-multiverse.md).

import SwiftUI
import UIKit

struct MultiverseView: View {
    let seedItemID: UUID?

    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var session: MultiverseSession
    @State private var compareTarget: MultiverseCompareTarget?
    @State private var showsSourcePicker = false
    @State private var toast: String?
    @State private var toastToken = UUID()
    @State private var portalStartedAt: Date?
    @FocusState private var promptFocused: Bool

    /// `slot` is the open vault: Draw Things and ComfyUI use that vault's saved addresses.
    init(seedItemID: UUID?, slot: VaultSlot) {
        self.seedItemID = seedItemID
        _session = State(initialValue: MultiverseSession(seedItemID: seedItemID, providers: StudioProviders.all(for: slot)))
    }

    var body: some View {
        ZStack(alignment: .top) {
            VStack(spacing: 0) {
                header
                ScrollViewReader { proxy in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 18) {
                            Color.clear.frame(height: 0).id(ScrollAnchor.top)
                            promptBar
                            if let blocker = session.generateBlocker, !session.trimmedPrompt.isEmpty || session.selectedProviders.isEmpty {
                                Text(blocker)
                                    .font(SanctumFont.body(13))
                                    .foregroundStyle(Theme.textTertiary)
                                    .padding(.horizontal, 4)
                                    .transition(.opacity)
                            }
                            providerSection
                            privacySection
                            if session.generations.isEmpty {
                                emptyState
                            } else {
                                historySection
                                    .id(ScrollAnchor.grid)
                            }
                        }
                        .padding(.horizontal, Theme.gutter)
                        .padding(.top, 4)
                        .padding(.bottom, 40)
                    }
                    .scrollIndicators(.hidden)
                    .scrollDismissesKeyboard(.interactively)
                    .onChange(of: session.launchCount) { _, _ in
                        withAnimation(Theme.spring) { proxy.scrollTo(ScrollAnchor.top, anchor: .top) }
                    }
                }
            }

            if let toast {
                MultiverseToast(text: toast)
                    .padding(.top, 8)
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .zIndex(2)
            }
        }
        .overlayPreferenceValue(MultiverseGenerateAnchorKey.self) { anchor in
            GeometryReader { proxy in
                if let anchor, !reduceMotion {
                    MultiversePortalBurst(startedAt: portalStartedAt)
                        .position(proxy[anchor])
                }
            }
            .allowsHitTesting(false)
        }
        .sanctumBackground()
        .preferredColorScheme(.dark)
        .animation(Theme.spring, value: toast)
        .animation(Theme.spring, value: session.generations.count)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(AXID.multiverseView)
        .task {
            session.configure()
            if let store = app.store { await session.loadSeedIfNeeded(store: store) }
        }
        .onChange(of: session.launchCount) { _, _ in playPortal() }
        .onChange(of: session.notice) { _, notice in
            if let notice { show(notice.text) }
        }
        .onChange(of: app.isUnlocked) { _, unlocked in
            if !unlocked { session.tearDown() }
        }
        .sheet(isPresented: $showsSourcePicker) {
            if let store = app.store {
                MultiverseSourcePicker(store: store) { id in
                    Task { await session.setSource(itemID: id, store: store) }
                }
            }
        }
        .fullScreenCover(item: $compareTarget) { target in
            MultiverseCompareView(session: session,
                                  generationID: target.generationID,
                                  startUniverseID: target.universeID,
                                  onKeep: { keep($0, in: target.generationID) },
                                  onFork: { fork($0, in: target.generationID) })
        }
    }

    private enum ScrollAnchor: Hashable {
        case top, grid
    }

    // MARK: Header

    private var header: some View {
        HStack(alignment: .center, spacing: 12) {
            GlassIconButton(systemName: "xmark", label: "Close") { close() }
                .accessibilityIdentifier(AXID.multiverseClose)
            Spacer(minLength: 0)
            VStack(spacing: 2) {
                Text("Multiverse")
                    .font(SanctumFont.display(22))
                    .foregroundStyle(Theme.textPrimary)
                    .accessibilityAddTraits(.isHeader)
                Text("One prompt, every universe")
                    .font(SanctumFont.body(12))
                    .foregroundStyle(Theme.textSecondary)
            }
            Spacer(minLength: 0)
            if session.isRunning {
                GlassIconButton(systemName: "stop.fill", label: "Stop every universe") { session.cancelAll() }
                    .accessibilityIdentifier(AXID.multiverseStopAll)
                    .transition(.scale.combined(with: .opacity))
            } else {
                Color.clear.frame(width: 44, height: 44).accessibilityHidden(true)
            }
        }
        .padding(.horizontal, Theme.gutter)
        .padding(.top, 4)
        .padding(.bottom, 10)
        .animation(Theme.snappy, value: session.isRunning)
    }

    // MARK: Prompt bar

    private var promptBar: some View {
        HStack(alignment: .bottom, spacing: 8) {
            sourceButton
            TextField(session.source == nil ? "Describe an image…"
                                            : "Describe the change…",
                      text: $session.prompt, axis: .vertical)
                .font(SanctumFont.body(16))
                .foregroundStyle(Theme.textPrimary)
                .tint(Theme.accent)
                .lineLimit(1...5)
                .focused($promptFocused)
                .padding(.vertical, 12)
                .frame(minHeight: 44)
                .accessibilityIdentifier(AXID.multiversePrompt)
            generateButton
        }
        .padding(6)
        .background(RoundedRectangle(cornerRadius: 28, style: .continuous).fill(Theme.surfaceRaised))
        .overlay(RoundedRectangle(cornerRadius: 28, style: .continuous)
            .strokeBorder(promptFocused ? Theme.accent.opacity(0.5) : Theme.hairline, lineWidth: 1))
        .animation(Theme.snappy, value: promptFocused)
    }

    @ViewBuilder
    private var sourceButton: some View {
        if session.isLoadingSource {
            ProgressView()
                .tint(Theme.accent)
                .frame(width: 44, height: 44)
        } else if let source = session.source {
            Menu {
                Button {
                    showsSourcePicker = true
                } label: {
                    Label("Choose another photo", systemImage: "photo.on.rectangle")
                }
                Button(role: .destructive) {
                    session.clearSource()
                } label: {
                    Label("Remove photo", systemImage: "xmark.circle")
                }
            } label: {
                Image(uiImage: source.image)
                    .resizable()
                    .scaledToFill()
                    .frame(width: 44, height: 44)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .strokeBorder(Theme.accent.opacity(0.6), lineWidth: 1))
            }
            .accessibilityLabel(source.isUserPhoto ? "Source photo" : "Source image from a previous universe")
            .accessibilityHint("Change or remove the photo every universe edits")
            .accessibilityIdentifier(AXID.multiverseSource)
        } else {
            Button {
                Haptics.tap()
                showsSourcePicker = true
            } label: {
                Image(systemName: "photo.badge.plus")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(Theme.textSecondary)
                    .frame(width: 44, height: 44)
                    .background(Circle().fill(Theme.surface))
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .disabled(app.store == nil)
            .accessibilityLabel("Add a photo")
            .accessibilityHint("Every universe edits the same photo")
            .accessibilityIdentifier(AXID.multiverseSource)
        }
    }

    private var generateButton: some View {
        let running = session.isCurrentGenerationRunning
        let enabled = running || session.canGenerate
        return Button {
            promptFocused = false
            if running {
                session.cancelAll()
            } else if !session.generate() {
                Haptics.warning()
                if let blocker = session.generateBlocker { show(blocker) }
            }
        } label: {
            Image(systemName: running ? "stop.fill" : "arrow.up")
                .font(.system(size: 17, weight: .bold))
                .foregroundStyle(enabled ? Color.black : Theme.textTertiary)
                .frame(width: 44, height: 44)
                .background(Circle().fill(enabled ? Theme.accent : Theme.surface))
                .contentShape(Circle())
                .contentTransition(.symbolEffect(.replace))
        }
        .buttonStyle(.plain)
        .anchorPreference(key: MultiverseGenerateAnchorKey.self, value: .center) { $0 }
        .accessibilityLabel(running ? "Stop" : "Generate in every universe")
        .accessibilityHint(running ? "Stops every running universe" : (session.generateBlocker ?? ""))
        .accessibilityIdentifier(AXID.multiverseGenerate)
    }

    // MARK: Providers

    private var providerSection: some View {
        let candidates = session.candidateProviders
        return VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Eyebrow(session.source == nil ? "Universes" : "Universes · editing your photo")
                Spacer()
                Text("\(session.selectedProviders.count) of \(MultiverseSession.maxUniverses)")
                    .font(SanctumFont.body(12))
                    .foregroundStyle(Theme.textTertiary)
            }
            if candidates.isEmpty {
                Text(session.source == nil ? "No Studio provider makes images in this build."
                                           : "No Studio provider edits photos in this build.")
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.textSecondary)
            } else {
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        ForEach(candidates.map { $0.id }, id: \.self) { providerID in
                            if let provider = candidates.first(where: { $0.id == providerID }) {
                                chip(for: provider)
                            }
                        }
                    }
                    .padding(.horizontal, Theme.gutter)
                    .padding(.vertical, 2)
                }
                .scrollIndicators(.hidden)
                .padding(.horizontal, -Theme.gutter)
            }
        }
    }

    private func chip(for provider: any StudioProvider) -> some View {
        let ready = session.isReady(provider.id)
        let models = session.suitableModels(for: provider)
        let current = session.model(for: provider)
        return MultiverseProviderChip(name: provider.displayName,
                                      symbol: provider.symbol,
                                      locality: provider.locality,
                                      modelName: models.count > 1 ? current?.displayName : nil,
                                      isSelected: session.isSelected(provider.id),
                                      isReady: ready) {
            session.toggle(provider.id)
        }
        .contextMenu {
            if ready, models.count > 1 {
                ForEach(models) { model in
                    Button {
                        session.chooseModel(model.id, for: provider.id)
                    } label: {
                        if model.id == current?.id {
                            Label(model.displayName, systemImage: "checkmark")
                        } else {
                            Text(model.displayName)
                        }
                    }
                }
            }
        }
        .accessibilityIdentifier(AXID.multiverseProviderChip + provider.id)
    }

    // MARK: Privacy

    @ViewBuilder
    private var privacySection: some View {
        if let source = session.source {
            let cloud = session.cloudPhotoRecipients
            let computers = session.computerPhotoRecipients
            VStack(alignment: .leading, spacing: 8) {
                if !cloud.isEmpty {
                    consentLine(isUserPhoto: source.isUserPhoto)
                }
                if !computers.isEmpty {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Circle().fill(Theme.yourComputer).frame(width: 6, height: 6)
                        Text(computerNote(computers, isUserPhoto: source.isUserPhoto))
                            .font(SanctumFont.body(13))
                            .foregroundStyle(Theme.textSecondary)
                    }
                    .accessibilityElement(children: .combine)
                }
                if cloud.isEmpty && computers.isEmpty {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Circle().fill(Theme.onDevice).frame(width: 6, height: 6)
                        Text("The \(source.isUserPhoto ? "photo" : "image") stays on your own devices.")
                            .font(SanctumFont.body(13))
                            .foregroundStyle(Theme.textSecondary)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
            .transition(.opacity.combined(with: .move(edge: .top)))
        }
    }

    private func computerNote(_ computers: [any StudioProvider], isUserPhoto: Bool) -> String {
        let names = computers.map { $0.displayName }.formatted(.list(type: .and))
        let noun = isUserPhoto ? "photo" : "image"
        return "\(names) gets the \(noun) over your own network."
    }

    private func consentLine(isUserPhoto: Bool) -> some View {
        let granted = !session.needsConsent
        let noun = isUserPhoto ? "photo" : "image"
        return Button {
            session.toggleConsent()
        } label: {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: granted ? "checkmark.square.fill" : "square")
                    .font(.system(size: 20, weight: .semibold))
                    .foregroundStyle(Theme.cloud)
                    .contentTransition(.symbolEffect(.replace))
                VStack(alignment: .leading, spacing: 4) {
                    Text(granted ? "This \(noun) will be sent to \(session.cloudRecipientNames)"
                                 : "Send this \(noun) to \(session.cloudRecipientNames)?")
                        .font(SanctumFont.body(15, weight: .semibold))
                        .foregroundStyle(Theme.textPrimary)
                        .multilineTextAlignment(.leading)
                    Text("It leaves your iPhone, together with your prompt, and each service handles it under its own terms. Turn a cloud universe off to keep the \(noun) away from it.")
                        .font(SanctumFont.body(13))
                        .foregroundStyle(Theme.textSecondary)
                        .multilineTextAlignment(.leading)
                }
                Spacer(minLength: 0)
            }
            .padding(14)
            .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Theme.cloud.opacity(granted ? 0.08 : 0.12)))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(Theme.cloud.opacity(granted ? 0.25 : 0.45), lineWidth: 1))
            .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Send this \(noun) to \(session.cloudRecipientNames)")
        .accessibilityValue(granted ? "Allowed" : "Not allowed")
        .accessibilityHint("Required before cloud universes can edit it")
        .accessibilityAddTraits(granted ? .isSelected : [])
        .accessibilityIdentifier(AXID.multiverseConsent)
    }

    // MARK: Empty state

    private var emptyState: some View {
        VStack(spacing: 14) {
            MultiversePortalGlyph()
            Text("One prompt. Up to four universes.")
                .font(SanctumFont.title(20))
                .foregroundStyle(Theme.textPrimary)
                .multilineTextAlignment(.center)
            Text("Pick who makes it, describe it once, and watch every take arrive side by side. Keep the winner, or fork it into the next generation.")
                .font(SanctumFont.body(14))
                .foregroundStyle(Theme.textSecondary)
                .multilineTextAlignment(.center)
        }
        .padding(24)
        .frame(maxWidth: .infinity)
        .sanctumCard()
        .padding(.top, 8)
    }

    // MARK: History and grid

    @ViewBuilder
    private var historySection: some View {
        if let generation = session.currentGeneration {
            VStack(alignment: .leading, spacing: 14) {
                if session.generations.count > 1 {
                    MultiverseBreadcrumbs(generations: session.generations,
                                          currentID: generation.id,
                                          onSelect: { session.showGeneration($0) })
                }
                generationHeader(generation)
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)],
                          alignment: .leading,
                          spacing: 12) {
                    ForEach(generation.universes) { universe in
                        MultiverseUniverseCard(universe: universe,
                                               aspectRatio: generation.aspectRatio,
                                               onOpen: { open(universe.id, in: generation.id) },
                                               onKeep: { keep(universe.id, in: generation.id) },
                                               onFork: { fork(universe.id, in: generation.id) },
                                               onRetry: { session.retry(universe: universe.id, in: generation.id) })
                            .transition(.scale(scale: 0.85).combined(with: .opacity))
                    }
                }
                .id(generation.id)
                .transition(.opacity)
            }
        }
    }

    private func generationHeader(_ generation: MultiverseGeneration) -> some View {
        HStack(alignment: .top, spacing: 12) {
            if let source = generation.source {
                Image(uiImage: source.image)
                    .resizable()
                    .scaledToFill()
                    .frame(width: 48, height: 48)
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 8) {
                    Text(generation.title)
                        .font(SanctumFont.title(18))
                        .foregroundStyle(Theme.textPrimary)
                    Text(generation.subtitle)
                        .font(SanctumFont.body(12))
                        .foregroundStyle(Theme.textTertiary)
                        .lineLimit(1)
                }
                Text("“\(generation.prompt)”")
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.textSecondary)
                    .lineLimit(2)
                if generation.isRunning {
                    Text("\(generation.finishedCount) of \(generation.universes.count) universes back")
                        .font(SanctumFont.body(12))
                        .foregroundStyle(Theme.textTertiary)
                }
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: Actions

    private func open(_ universeID: UUID, in generationID: UUID) {
        Haptics.tap()
        promptFocused = false
        compareTarget = MultiverseCompareTarget(generationID: generationID, universeID: universeID)
    }

    private func keep(_ universeID: UUID, in generationID: UUID) {
        guard let store = app.store else {
            show("Unlock Sanctum to keep this.")
            return
        }
        Task {
            if await session.keep(universe: universeID, in: generationID, store: store) {
                show("Kept in your vault")
            }
        }
    }

    private func fork(_ universeID: UUID, in generationID: UUID) {
        promptFocused = false
        _ = session.fork(universe: universeID, in: generationID)
    }

    private func close() {
        session.tearDown()
        if app.sheet != nil {
            app.sheet = nil
        } else {
            dismiss()
        }
    }

    private func playPortal() {
        guard !reduceMotion else { return }
        let start = Date()
        portalStartedAt = start
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(MultiversePortalBurst.duration + 0.1))
            if portalStartedAt == start { portalStartedAt = nil }
        }
    }

    private func show(_ text: String) {
        let token = UUID()
        toastToken = token
        toast = text
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(2.4))
            if toastToken == token { toast = nil }
        }
    }
}
