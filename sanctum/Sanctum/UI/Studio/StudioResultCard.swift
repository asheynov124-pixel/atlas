// A generated result with Keep / Discard / Use as input / Re-roll.

import SwiftUI
import AVKit

struct StudioResultCard: View {
    let result: StudioResult
    let audio: AudioPreviewPlayer
    var canUseAsInput: Bool
    var canReroll: Bool
    let onKeep: () -> Void
    let onDiscard: () -> Void
    let onUseAsInput: () -> Void
    let onReroll: () -> Void

    var body: some View {
        VStack(spacing: 14) {
            media
                .frame(maxWidth: .infinity)
                .frame(height: 300)
                .clipShape(RoundedRectangle(cornerRadius: Theme.corner, style: .continuous))
                .overlay(alignment: .topLeading) {
                    LocalityBadge(locality: result.locality)
                        .padding(10)
                }
                .overlay(alignment: .topTrailing) {
                    if result.keptItemID != nil {
                        Label("In vault", systemImage: "lock.fill")
                            .font(SanctumFont.body(12, weight: .semibold))
                            .foregroundStyle(Color.black)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(Capsule().fill(Theme.accent))
                            .padding(10)
                            .transition(.scale.combined(with: .opacity))
                    }
                }

            VStack(alignment: .leading, spacing: 4) {
                Text(result.output.revisedPrompt ?? result.request.prompt)
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.textSecondary)
                    .lineLimit(2)
                Text("\(result.providerName) · \(result.modelID)")
                    .font(SanctumFont.body(12))
                    .foregroundStyle(Theme.textTertiary)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            actions
        }
        .padding(14)
        .sanctumCard()
        .animation(Theme.spring, value: result.keptItemID)
    }

    @ViewBuilder
    private var media: some View {
        switch result.output.kind {
        case .photo, .livePhoto, .gif:
            if let image = result.image {
                ZStack {
                    Color.black
                    Image(uiImage: image).resizable().scaledToFit()
                }
                .accessibilityLabel("Generated image")
            } else {
                unavailable("This image couldn't be shown.")
            }
        case .video:
            if let url = result.videoURL {
                ResultVideoView(url: url)
                    .accessibilityLabel("Generated video")
            } else {
                unavailable("This video couldn't be prepared for playback.")
            }
        case .audio:
            AudioResultView(id: result.id, data: result.output.data, audio: audio)
        }
    }

    private func unavailable(_ text: String) -> some View {
        ZStack {
            Theme.surfaceRaised
            Text(text).font(SanctumFont.body(14)).foregroundStyle(Theme.textSecondary).padding()
        }
    }

    private var actions: some View {
        HStack(spacing: 10) {
            Button(action: onKeep) {
                HStack(spacing: 6) {
                    if result.isSaving {
                        ProgressView().controlSize(.small).tint(.black)
                    } else {
                        Image(systemName: result.keptItemID == nil ? "lock" : "checkmark")
                    }
                    Text(result.keptItemID == nil ? "Keep" : "Kept")
                }
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(SanctumButtonStyle(kind: .primary))
            .disabled(result.keptItemID != nil || result.isSaving)
            .accessibilityHint("Encrypts this result into your vault.")

            if canUseAsInput {
                Button(action: onUseAsInput) {
                    Image(systemName: "arrow.uturn.up").font(.system(size: 16, weight: .semibold)).frame(width: 48, height: 44)
                }
                .buttonStyle(SanctumButtonStyle(kind: .secondary))
                .accessibilityLabel("Use as input")
            }

            if canReroll {
                Button(action: onReroll) {
                    Image(systemName: "dice").font(.system(size: 17, weight: .semibold)).frame(width: 48, height: 44)
                }
                .buttonStyle(SanctumButtonStyle(kind: .secondary))
                .accessibilityLabel("Re-roll")
            }

            Button(action: onDiscard) {
                Image(systemName: "trash").font(.system(size: 16, weight: .semibold)).frame(width: 48, height: 44)
            }
            .buttonStyle(SanctumButtonStyle(kind: .secondary))
            .accessibilityLabel("Discard")
        }
    }
}

private struct ResultVideoView: View {
    let url: URL
    @State private var player: AVPlayer?

    var body: some View {
        ZStack {
            Color.black
            if let player {
                VideoPlayer(player: player)
            }
        }
        .onAppear {
            if player == nil {
                let newPlayer = AVPlayer(url: url)
                newPlayer.isMuted = false
                player = newPlayer
            }
        }
        .onDisappear { player?.pause() }
    }
}

private struct AudioResultView: View {
    let id: UUID
    let data: Data
    let audio: AudioPreviewPlayer

    var body: some View {
        let isPlaying = audio.isPlaying(id)
        ZStack {
            LinearGradient(colors: [Theme.surfaceRaised, Theme.accentDeep.opacity(0.35)],
                           startPoint: .topLeading, endPoint: .bottomTrailing)
            VStack(spacing: 18) {
                Waveform(seed: id.hashValue, progress: isPlaying ? audio.progress : 0)
                    .frame(height: 64)
                    .padding(.horizontal, 24)
                Button {
                    Haptics.tap()
                    audio.toggle(id: id, data: data)
                } label: {
                    Image(systemName: isPlaying ? "pause.fill" : "play.fill")
                        .font(.system(size: 26, weight: .semibold))
                        .foregroundStyle(Color.black)
                        .frame(width: 68, height: 68)
                        .background(Circle().fill(Theme.accent))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(isPlaying ? "Pause" : "Play")
            }
        }
    }
}

/// Decorative bars; fills champagne as the clip plays.
private struct Waveform: View {
    let seed: Int
    let progress: Double

    var body: some View {
        Canvas { context, size in
            let bars = 48
            let gap: CGFloat = 3
            let width = max(1, (size.width - gap * CGFloat(bars - 1)) / CGFloat(bars))
            var generator = SeededGenerator(seed: UInt64(bitPattern: Int64(seed)))
            for index in 0..<bars {
                let level = 0.25 + 0.75 * Double(generator.next() % 1000) / 1000
                let height = max(4, size.height * CGFloat(level))
                let rect = CGRect(x: CGFloat(index) * (width + gap), y: (size.height - height) / 2, width: width, height: height)
                let played = Double(index) / Double(bars) < progress
                context.fill(Path(roundedRect: rect, cornerRadius: width / 2),
                             with: .color(played ? Theme.accent : Color.white.opacity(0.35)))
            }
        }
        .accessibilityHidden(true)
    }
}

private struct SeededGenerator: RandomNumberGenerator {
    private var state: UInt64
    init(seed: UInt64) { state = seed == 0 ? 0x9E3779B97F4A7C15 : seed }
    mutating func next() -> UInt64 {
        state ^= state << 13
        state ^= state >> 7
        state ^= state << 17
        return state
    }
}
