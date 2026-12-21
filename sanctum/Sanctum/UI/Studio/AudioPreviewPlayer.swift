// Plays Studio audio results straight from memory (no plaintext on disk).

import AVFoundation
import Observation

@MainActor
@Observable
final class AudioPreviewPlayer {
    private(set) var playingID: UUID?
    /// 0...1 through the current clip.
    private(set) var progress: Double = 0

    private var player: AVAudioPlayer?
    private var monitor: Task<Void, Never>?

    func isPlaying(_ id: UUID) -> Bool { playingID == id }

    func toggle(id: UUID, data: Data) {
        if playingID == id {
            stop()
            return
        }
        stop()
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default)
            try session.setActive(true)
            let player = try AVAudioPlayer(data: data)
            player.prepareToPlay()
            guard player.play() else { return }
            self.player = player
            playingID = id
            progress = 0
            startMonitoring()
        } catch {
            playingID = nil
        }
    }

    func stop() {
        monitor?.cancel()
        monitor = nil
        player?.stop()
        player = nil
        playingID = nil
        progress = 0
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func startMonitoring() {
        monitor = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 100_000_000)
                guard let self, let player = self.player else { return }
                if player.isPlaying {
                    self.progress = player.duration > 0 ? player.currentTime / player.duration : 0
                } else {
                    self.stop()
                    return
                }
            }
        }
    }
}
