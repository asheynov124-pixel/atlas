import AVFoundation
import Observation
import SwiftUI
import UIKit

/// A small AVPlayer wrapper for the viewer: lazy loading from the vault (decrypted stream, no plaintext
/// on disk), play/pause, scrubbing and end-of-playback. One instance per page.
@MainActor
@Observable
final class ViewerPlayerModel {
    private(set) var player: AVPlayer?
    private(set) var isPlaying = false
    private(set) var currentTime: Double = 0
    private(set) var duration: Double = 0
    private(set) var loadError: String?

    /// Called on the main actor when playback reaches the end (the player rewinds and pauses first).
    @ObservationIgnored var onPlaybackEnded: (() -> Void)?

    @ObservationIgnored private var timeObserver: Any?
    @ObservationIgnored private var endObserver: NSObjectProtocol?
    @ObservationIgnored private var isScrubbing = false
    @ObservationIgnored private var wasPlayingBeforeScrub = false

    init() {}

    var progress: Double {
        guard duration > 0 else { return 0 }
        return min(1, max(0, currentTime / duration))
    }

    func load(store: VaultStore, itemID: UUID, variant: BlobVariant = .original, knownDuration: Double?) {
        guard player == nil else { return }
        do {
            let item = try store.playerItem(for: itemID, variant: variant)
            let player = AVPlayer(playerItem: item)
            player.actionAtItemEnd = .pause
            self.player = player
            loadError = nil
            currentTime = 0
            duration = knownDuration ?? 0

            timeObserver = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 10), queue: .main) { [weak self] time in
                MainActor.assumeIsolated { self?.handleTick(time) }
            }
            endObserver = NotificationCenter.default.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification,
                                                                 object: item,
                                                                 queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.handleEnd() }
            }
        } catch {
            loadError = "This can’t be played."
        }
    }

    func play() {
        guard let player else { return }
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)
        player.play()
        isPlaying = true
    }

    /// Plays from the start (Live Photo motion).
    func restart() {
        guard let player else { return }
        player.seek(to: .zero)
        currentTime = 0
        play()
    }

    func pause() {
        player?.pause()
        isPlaying = false
    }

    func togglePlayback() {
        isPlaying ? pause() : play()
    }

    func beginScrubbing() {
        guard !isScrubbing else { return }
        isScrubbing = true
        wasPlayingBeforeScrub = isPlaying
        player?.pause()
    }

    func scrub(to fraction: Double) {
        guard let player, duration > 0 else { return }
        if !isScrubbing { beginScrubbing() }
        let seconds = min(1, max(0, fraction)) * duration
        currentTime = seconds
        let tolerance = CMTime(value: 1, timescale: 30)
        player.seek(to: CMTime(seconds: seconds, preferredTimescale: 600),
                    toleranceBefore: tolerance, toleranceAfter: tolerance)
    }

    func endScrubbing() {
        guard isScrubbing else { return }
        isScrubbing = false
        if wasPlayingBeforeScrub { play() }
    }

    func tearDown() {
        if let timeObserver, let player { player.removeTimeObserver(timeObserver) }
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        timeObserver = nil
        endObserver = nil
        player?.pause()
        player = nil
        isPlaying = false
        currentTime = 0
    }

    private func handleTick(_ time: CMTime) {
        if duration <= 0, let itemDuration = player?.currentItem?.duration, itemDuration.isNumeric {
            let seconds = itemDuration.seconds
            if seconds.isFinite, seconds > 0 { duration = seconds }
        }
        guard !isScrubbing, time.isNumeric else { return }
        let seconds = time.seconds
        if seconds.isFinite, abs(seconds - currentTime) > 0.05 { currentTime = seconds }
    }

    private func handleEnd() {
        isPlaying = false
        player?.seek(to: .zero)
        currentTime = 0
        onPlaybackEnded?()
    }
}

/// Hosts an `AVPlayerLayer` (no system controls) so the viewer can draw its own glass chrome.
struct ViewerPlayerLayerView: UIViewRepresentable {
    let player: AVPlayer?
    var videoGravity: AVLayerVideoGravity = .resizeAspect

    func makeUIView(context: Context) -> ViewerPlayerUIView {
        let view = ViewerPlayerUIView()
        view.backgroundColor = .clear
        view.isUserInteractionEnabled = false
        view.playerLayer?.videoGravity = videoGravity
        view.playerLayer?.player = player
        return view
    }

    func updateUIView(_ view: ViewerPlayerUIView, context: Context) {
        if view.playerLayer?.player !== player { view.playerLayer?.player = player }
        if view.playerLayer?.videoGravity != videoGravity { view.playerLayer?.videoGravity = videoGravity }
    }
}

final class ViewerPlayerUIView: UIView {
    override class var layerClass: AnyClass { AVPlayerLayer.self }
    var playerLayer: AVPlayerLayer? { layer as? AVPlayerLayer }
}
