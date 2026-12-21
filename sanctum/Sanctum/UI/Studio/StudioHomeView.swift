// The Studio tab: start a creation, pick who makes it, and revisit what you made.

import SwiftUI
import UIKit

struct StudioHomeView: View {
    @Environment(AppModel.self) private var app

    @State private var showSettings = false
    /// Bumped when settings close so provider readiness is read again.
    @State private var refreshToken = 0

    /// The open vault; Draw Things and ComfyUI read that vault's saved addresses.
    private var slot: VaultSlot { app.store?.session.slot ?? .primary }

    private var providers: [any StudioProvider] { StudioProviders.all(for: slot) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 28) {
                    header
                    heroCard
                    MultiverseStudioCard()
                    ideasSection
                    makeWithSection
                    if #available(iOS 18.1, *) {
                        ImagePlaygroundCard()
                    }
                    recentSection
                }
                .padding(.horizontal, Theme.gutter)
                .padding(.top, 12)
                .padding(.bottom, 40)
            }
            .scrollIndicators(.hidden)
            .tabBarScrollClearance()
            .sanctumBackground()
            .toolbar(.hidden, for: .navigationBar)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(AXID.studioHome)
        .sheet(isPresented: $showSettings, onDismiss: { refreshToken += 1 }) {
            StudioSettingsView(slot: slot)
        }
    }

    // MARK: Header

    private var header: some View {
        HStack(alignment: .center) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Studio")
                    .font(SanctumFont.display(34))
                    .foregroundStyle(Theme.textPrimary)
                    .accessibilityAddTraits(.isHeader)
                Text("Make something new. It lands in your vault, encrypted.")
                    .font(SanctumFont.body(15))
                    .foregroundStyle(Theme.textSecondary)
            }
            Spacer(minLength: 12)
            GlassIconButton(systemName: "gearshape", label: "Studio settings") {
                showSettings = true
            }
        }
    }

    // MARK: Hero composer card

    private var heroCard: some View {
        Button {
            Haptics.tap()
            StudioComposerHandoff.open(nil, seed: nil, app: app)
        } label: {
            VStack(alignment: .leading, spacing: 16) {
                HStack(spacing: 10) {
                    Image(systemName: "sparkles")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(Theme.accent)
                    Text("What do you want to make?")
                        .font(SanctumFont.title(20))
                        .foregroundStyle(Theme.textPrimary)
                }
                HStack(spacing: 10) {
                    Text("Describe an image, a clip, a voice or a song…")
                        .font(SanctumFont.body(16))
                        .foregroundStyle(Theme.textTertiary)
                        .lineLimit(1)
                    Spacer(minLength: 8)
                    Image(systemName: "arrow.up")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundStyle(Color.black)
                        .frame(width: 34, height: 34)
                        .background(Circle().fill(Theme.accent))
                }
                .padding(.leading, 16)
                .padding(.trailing, 6)
                .frame(minHeight: 48)
                .background(Capsule().fill(Theme.surfaceRaised))
                .overlay(Capsule().strokeBorder(Theme.hairline, lineWidth: 1))
                HStack(spacing: 8) {
                    ForEach(StudioMode.allCases) { mode in
                        Image(systemName: mode.symbol)
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(Theme.textSecondary)
                            .frame(width: 30, height: 30)
                            .background(Circle().fill(Theme.surfaceRaised))
                    }
                    Spacer()
                }
                .accessibilityHidden(true)
            }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .sanctumCard()
            .contentShape(RoundedRectangle(cornerRadius: Theme.corner, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("What do you want to make? Opens the Studio composer")
        .accessibilityIdentifier(AXID.studioPrompt)
    }

    // MARK: Quick ideas

    private struct Idea: Identifiable {
        let id: String
        let title: String
        let symbol: String
        let draft: StudioComposerDraft
    }

    private var ideas: [Idea] {
        [
            Idea(id: "film", title: "Restyle as film still", symbol: "film",
                 draft: StudioComposerDraft(mode: .edit,
                                            prompt: "Restyle as a cinematic film still: soft halation, natural film grain, gentle anamorphic look")),
            Idea(id: "painting", title: "Make it a painting", symbol: "paintpalette",
                 draft: StudioComposerDraft(mode: .edit,
                                            prompt: "Repaint this as an oil painting with visible brush strokes, keeping the composition")),
            Idea(id: "extend", title: "Extend to 16:9", symbol: "rectangle.expand.vertical",
                 draft: StudioComposerDraft(mode: .edit,
                                            prompt: "Extend the scene to a wide 16:9 frame, matching the light, texture and perspective",
                                            aspect: .wide)),
            Idea(id: "animate", title: "Animate this photo", symbol: "play.rectangle",
                 draft: StudioComposerDraft(mode: .video,
                                            prompt: "Bring this photo to life with a slow, gentle camera push-in")),
            Idea(id: "soundtrack", title: "Add a soundtrack", symbol: "music.note",
                 draft: StudioComposerDraft(mode: .music, providerID: "elevenlabs")),
        ]
    }

    private var ideasSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            StudioSectionHeader(title: "Quick ideas")
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    ForEach(ideas) { idea in
                        StudioChip(title: idea.title, systemImage: idea.symbol) {
                            StudioComposerHandoff.open(idea.draft, seed: nil, app: app)
                        }
                    }
                }
                .padding(.horizontal, Theme.gutter)
            }
            .scrollIndicators(.hidden)
            .padding(.horizontal, -Theme.gutter)
        }
    }

    // MARK: Make with

    private var makeWithSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            StudioSectionHeader(title: "Make with")
            if providers.isEmpty {
                Text("No makers are available in this build.")
                    .font(SanctumFont.body(15))
                    .foregroundStyle(Theme.textSecondary)
            } else {
                ScrollView(.horizontal) {
                    HStack(spacing: 12) {
                        ForEach(providers, id: \.id) { provider in
                            ProviderCard(provider: provider,
                                         isReady: readiness(of: provider),
                                         onOpen: { open(provider) },
                                         onSetUp: { showSettings = true })
                        }
                    }
                    .padding(.horizontal, Theme.gutter)
                }
                .scrollIndicators(.hidden)
                .padding(.horizontal, -Theme.gutter)
            }
        }
    }

    private func readiness(of provider: any StudioProvider) -> Bool {
        _ = refreshToken // re-evaluated when settings close
        return provider.isReady()
    }

    private func open(_ provider: any StudioProvider) {
        let preferredOrder: [StudioCapability] = [.textToImage, .editImage, .imageToVideo, .textToVideo,
                                                  .speech, .music, .soundEffect]
        let capabilities = provider.capabilities
        let first = preferredOrder.first { capabilities.contains($0) }
        let mode = first.map { StudioMode.mode(for: $0) }
        StudioComposerHandoff.open(StudioComposerDraft(mode: mode, providerID: provider.id), seed: nil, app: app)
    }

    // MARK: Recent creations

    private var recentSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let store = app.store {
                let creations = store.studioCreations.sorted { $0.importedAt > $1.importedAt }
                StudioSectionHeader(title: "Recent creations",
                                    trailing: creations.isEmpty ? nil : "\(creations.count)")
                if creations.isEmpty {
                    emptyRecent
                } else {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 3), spacing: 6) {
                        ForEach(creations.prefix(30)) { item in
                            Button {
                                openInLibrary(item.id)
                            } label: {
                                CreationTile(item: item, store: store)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(label(for: item))
                            .accessibilityHint("Opens in your library")
                        }
                    }
                }
            } else {
                StudioSectionHeader(title: "Recent creations")
                HStack {
                    Spacer()
                    ProgressView().tint(Theme.accent)
                    Spacer()
                }
                .frame(minHeight: 80)
            }
        }
    }

    private var emptyRecent: some View {
        VStack(spacing: 10) {
            Image(systemName: "wand.and.stars")
                .font(.system(size: 26, weight: .regular))
                .foregroundStyle(Theme.textTertiary)
            Text("Nothing made yet")
                .font(SanctumFont.body(16, weight: .semibold))
                .foregroundStyle(Theme.textPrimary)
            Text("What you keep from Studio and the editor shows up here and in your library.")
                .font(SanctumFont.body(14))
                .foregroundStyle(Theme.textSecondary)
                .multilineTextAlignment(.center)
        }
        .padding(24)
        .frame(maxWidth: .infinity)
        .sanctumCard()
    }

    private func label(for item: MediaItem) -> String {
        let kind: String
        switch item.kind {
        case .photo, .livePhoto: kind = "Image"
        case .video: kind = "Video"
        case .gif: kind = "Animation"
        case .audio: kind = "Audio"
        }
        if let prompt = item.generation?.prompt, !prompt.isEmpty {
            return "\(kind): \(prompt)"
        }
        return kind
    }

    private func openInLibrary(_ id: UUID) {
        Haptics.tap()
        app.selectedTab = .library
        Task { @MainActor in
            // Let the library tab appear before it is asked to open the item.
            try? await Task.sleep(nanoseconds: 250_000_000)
            NotificationCenter.default.post(name: Notification.Name("sanctum.openItem"), object: id)
        }
    }
}

// MARK: - Provider card

private struct ProviderCard: View {
    let provider: any StudioProvider
    let isReady: Bool
    let onOpen: () -> Void
    let onSetUp: () -> Void

    var body: some View {
        Button {
            Haptics.tap()
            if isReady { onOpen() } else { onSetUp() }
        } label: {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Image(systemName: provider.symbol)
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(Theme.accent)
                        .frame(width: 38, height: 38)
                        .background(Circle().fill(Theme.surfaceRaised))
                    Spacer(minLength: 4)
                    if isReady {
                        Image(systemName: "checkmark.circle.fill")
                            .foregroundStyle(Theme.success)
                            .accessibilityHidden(true)
                    }
                }
                Text(provider.displayName)
                    .font(SanctumFont.body(16, weight: .semibold))
                    .foregroundStyle(Theme.textPrimary)
                    .lineLimit(1)
                Text(capabilitySummary)
                    .font(SanctumFont.body(13))
                    .foregroundStyle(Theme.textSecondary)
                    .lineLimit(2, reservesSpace: true)
                LocalityBadge(locality: provider.locality)
                Text(isReady ? "Ready" : (provider.requiresAPIKey ? "Add key" : "Set up"))
                    .font(SanctumFont.body(13, weight: .semibold))
                    .foregroundStyle(isReady ? Theme.textSecondary : Theme.accent)
            }
            .padding(14)
            .frame(width: 176, alignment: .leading)
            .sanctumCard()
            .contentShape(RoundedRectangle(cornerRadius: Theme.corner, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(provider.displayName), \(capabilitySummary)")
        .accessibilityHint(isReady ? "Opens the composer with \(provider.displayName)"
                                   : (provider.requiresAPIKey ? "Add an API key in Studio settings" : "Set up in Studio settings"))
    }

    private var capabilitySummary: String {
        let caps = provider.capabilities
        var parts: [String] = []
        if caps.contains(.textToImage) || caps.contains(.editImage) { parts.append("Images") }
        if caps.contains(.textToVideo) || caps.contains(.imageToVideo) { parts.append("Video") }
        if caps.contains(.speech) { parts.append("Voice") }
        if caps.contains(.soundEffect) { parts.append("Sound") }
        if caps.contains(.music) { parts.append("Music") }
        return parts.isEmpty ? "Creative tools" : parts.joined(separator: " · ")
    }
}

// MARK: - Creation tile

private struct CreationTile: View {
    let item: MediaItem
    let store: VaultStore

    var body: some View {
        Color.clear
            .aspectRatio(1, contentMode: .fit)
            .overlay {
                if item.kind == .audio {
                    ZStack {
                        RoundedRectangle(cornerRadius: Theme.cornerSmall, style: .continuous)
                            .fill(Theme.surfaceRaised)
                        Image(systemName: "waveform")
                            .font(.system(size: 24, weight: .medium))
                            .foregroundStyle(Theme.accent)
                    }
                } else {
                    VaultThumbnail(itemID: item.id, store: store)
                }
            }
            .overlay(alignment: .bottomLeading) {
                if let badge {
                    HStack(spacing: 4) {
                        Image(systemName: badge.symbol)
                        if let text = badge.text { Text(text) }
                    }
                    .font(SanctumFont.body(11, weight: .semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 3)
                    .background(Capsule().fill(Color.black.opacity(0.55)))
                    .padding(6)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: Theme.cornerSmall, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: Theme.cornerSmall, style: .continuous))
    }

    private var badge: (symbol: String, text: String?)? {
        switch item.kind {
        case .video:
            return ("play.fill", item.duration.map { Format.duration($0) })
        case .audio:
            return ("speaker.wave.2.fill", item.duration.map { Format.duration($0) })
        case .gif:
            return ("square.stack.3d.forward.dottedline", nil)
        case .photo, .livePhoto:
            return nil
        }
    }
}
