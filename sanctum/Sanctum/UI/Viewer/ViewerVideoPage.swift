import SwiftUI
import UIKit

/// Video (and Studio audio) page: decrypted stream into an AVPlayerLayer, autoplay when current,
/// glass play button and scrubber that follow the viewer chrome.
struct ViewerVideoPage: View {
    let item: MediaItem
    let store: VaultStore
    let isCurrent: Bool
    let chromeVisible: Bool
    let onToggleChrome: () -> Void

    @State private var model = ViewerPlayerModel()
    @State private var poster: UIImage?

    init(item: MediaItem, store: VaultStore, isCurrent: Bool, chromeVisible: Bool, onToggleChrome: @escaping () -> Void) {
        self.item = item
        self.store = store
        self.isCurrent = isCurrent
        self.chromeVisible = chromeVisible
        self.onToggleChrome = onToggleChrome
        _poster = State(initialValue: store.cachedThumbnail(for: item.id))
    }

    var body: some View {
        ZStack {
            Color.black
            if item.kind == .audio {
                ViewerAudioArtwork(item: item, isPlaying: model.isPlaying)
            } else {
                if let poster {
                    Image(uiImage: poster)
                        .resizable()
                        .aspectRatio(contentMode: .fit)
                }
                ViewerPlayerLayerView(player: model.player)
            }
        }
        .ignoresSafeArea()
        .contentShape(Rectangle())
        .onTapGesture { onToggleChrome() }
        .overlay { centerControl }
        .overlay(alignment: .bottom) {
            if chromeVisible && model.player != nil {
                ViewerScrubber(model: model)
                    .padding(.horizontal, Theme.gutter)
                    .padding(.bottom, 84)
                    .transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.2), value: chromeVisible)
        .accessibilityElement(children: .contain)
        .task(id: item.id) {
            if let preview = await store.preview(for: item.id), !Task.isCancelled { poster = preview }
        }
        .onChange(of: isCurrent, initial: true) { _, current in
            if current {
                model.load(store: store, itemID: item.id, knownDuration: item.duration)
                model.play()
            } else {
                model.pause()
            }
        }
        .onDisappear { model.tearDown() }
    }

    @ViewBuilder
    private var centerControl: some View {
        if let message = model.loadError {
            Label(message, systemImage: "exclamationmark.triangle")
                .font(SanctumFont.body(15, weight: .medium))
                .foregroundStyle(Theme.textSecondary)
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .sanctumGlass(cornerRadius: 18)
        } else if !model.isPlaying && model.player != nil {
            Button {
                model.togglePlayback()
                Haptics.tap()
            } label: {
                Image(systemName: "play.fill")
                    .font(.system(size: 28, weight: .semibold))
                    .foregroundStyle(Theme.textPrimary)
                    .frame(width: 76, height: 76)
                    .sanctumGlass(cornerRadius: 38, interactive: true)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Play")
            .transition(.scale(scale: 0.85).combined(with: .opacity))
        }
    }
}

/// Glass transport bar: play/pause, elapsed, scrubber (a UISlider-backed `Slider`, which plays well
/// with the paging scroll view), duration.
struct ViewerScrubber: View {
    let model: ViewerPlayerModel

    var body: some View {
        HStack(spacing: 12) {
            Button {
                model.togglePlayback()
            } label: {
                Image(systemName: model.isPlaying ? "pause.fill" : "play.fill")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(Theme.textPrimary)
                    .frame(width: 36, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(model.isPlaying ? "Pause" : "Play")

            Text(Format.duration(model.currentTime))
                .font(SanctumFont.mono(12))
                .foregroundStyle(Theme.textSecondary)
                .monospacedDigit()

            Slider(value: Binding(get: { model.progress }, set: { model.scrub(to: $0) }),
                   in: 0...1,
                   onEditingChanged: { editing in
                       if editing { model.beginScrubbing() } else { model.endScrubbing() }
                   })
                .tint(Theme.accent)
                .accessibilityLabel("Playback position")

            Text(Format.duration(model.duration))
                .font(SanctumFont.mono(12))
                .foregroundStyle(Theme.textSecondary)
                .monospacedDigit()
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 2)
        .sanctumGlass(cornerRadius: 24)
    }
}

/// Artwork for Studio audio items: a breathing waveform and the generation prompt or file name.
struct ViewerAudioArtwork: View {
    let item: MediaItem
    let isPlaying: Bool

    var body: some View {
        VStack(spacing: 22) {
            Image(systemName: "waveform")
                .font(.system(size: 84, weight: .light))
                .foregroundStyle(Theme.accent)
                .symbolEffect(.variableColor.iterative, isActive: isPlaying)
            Text(title)
                .font(SanctumFont.title(20))
                .foregroundStyle(Theme.textPrimary)
                .multilineTextAlignment(.center)
                .lineLimit(3)
                .padding(.horizontal, 40)
        }
    }

    private var title: String {
        if let prompt = item.generation?.prompt, !prompt.isEmpty { return prompt }
        return item.originalFilename ?? "Audio"
    }
}
