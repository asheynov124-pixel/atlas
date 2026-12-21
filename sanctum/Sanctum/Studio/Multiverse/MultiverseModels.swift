// Multiverse ("Wayfold's Portal for images"): value types for one fan-out.
// One prompt (and an optional source photo) goes to up to four Studio providers at once; each provider's
// run is a "universe". A fan-out is a "generation"; forking a universe's output starts the next one.
// Everything here lives in memory only. Plaintext never touches disk until the user taps Keep, which seals
// the bytes through `VaultStore.add(data:metadata:)`.

import Foundation
import UIKit

/// Where one universe is in its life.
enum UniverseState {
    case queued
    /// `progress` is 0...1, or -1 while the provider can't tell.
    case running(progress: Double, status: String)
    case done([StudioOutput])
    case failed(String)

    /// Queued or running.
    var isActive: Bool {
        switch self {
        case .queued, .running: return true
        case .done, .failed: return false
        }
    }

    var isDone: Bool {
        if case .done = self { return true }
        return false
    }

    var isFailed: Bool {
        if case .failed = self { return true }
        return false
    }

    var outputs: [StudioOutput] {
        if case .done(let outputs) = self { return outputs }
        return []
    }

    var failureMessage: String? {
        if case .failed(let message) = self { return message }
        return nil
    }

    /// Known progress (0...1) while running, nil otherwise or when the provider can't tell.
    var knownProgress: Double? {
        if case .running(let progress, _) = self, progress >= 0 { return min(progress, 1) }
        return nil
    }

    var statusLine: String? {
        switch self {
        case .queued: return "Waiting…"
        case .running(_, let status): return status.isEmpty ? nil : status
        case .done, .failed: return nil
        }
    }
}

/// One provider's take on the generation's prompt.
struct Universe: Identifiable {
    let id: UUID
    /// Position in the 2×2 grid, 0...3.
    let slot: Int
    let providerID: String
    let providerName: String
    /// SF Symbol of the provider.
    let providerSymbol: String
    let locality: Locality
    let modelID: String
    let modelName: String

    var state: UniverseState = .queued
    /// Display copies decoded from the outputs (long edge ≤ 1600 px), same order as `state.outputs`.
    var images: [UIImage?] = []
    var startedAt: Date? = nil
    var finishedAt: Date? = nil
    /// Output index → vault item id, once kept.
    var keptItemIDs: [Int: UUID] = [:]
    /// Output indices being sealed right now.
    var savingOutputs: Set<Int> = []
    /// Bumped on every (re)run, so late answers from an earlier run are ignored.
    var attempt: Int = 0

    /// Seconds since the run started (frozen once it finished).
    func elapsed(at now: Date = Date()) -> TimeInterval? {
        guard let startedAt else { return nil }
        return max(0, (finishedAt ?? now).timeIntervalSince(startedAt))
    }

    var firstImage: UIImage? {
        for image in images {
            if let image { return image }
        }
        return nil
    }

    func image(at index: Int) -> UIImage? {
        guard images.indices.contains(index) else { return nil }
        return images[index]
    }

    func isKept(_ index: Int) -> Bool { keptItemIDs[index] != nil }
    func isSaving(_ index: Int) -> Bool { savingOutputs.contains(index) }
}

/// The photo every universe of a generation edits.
struct MultiverseSource {
    /// Display copy.
    let image: UIImage
    /// Upright JPEG (or the provider's own PNG/JPEG when forking) sent as `StudioRequest.inputImages`.
    let data: Data
    /// The vault item the photo is (or came from), recorded as `GenerationMeta.parentItemID` on Keep.
    let parentItemID: UUID?
    /// True when the user picked the photo from the vault (false for a forked result).
    let isUserPhoto: Bool
}

/// Why a generation exists.
enum MultiverseOrigin: Equatable {
    case prompt
    case fork(generationNumber: Int, providerName: String)
}

/// One fan-out: the same prompt in up to four universes.
struct MultiverseGeneration: Identifiable {
    let id: UUID
    /// 1-based, shown as "Gen 1", "Gen 2"…
    let number: Int
    let prompt: String
    let capability: StudioCapability
    let aspect: StudioAspect
    let source: MultiverseSource?
    let origin: MultiverseOrigin
    var universes: [Universe]

    var title: String { "Gen \(number)" }

    var isRunning: Bool { universes.contains { $0.state.isActive } }

    var finishedCount: Int { universes.filter { !$0.state.isActive }.count }

    var subtitle: String {
        switch origin {
        case .prompt:
            return source == nil ? "New prompt" : "New prompt on your photo"
        case .fork(let number, let providerName):
            return "Forked from Gen \(number) · \(providerName)"
        }
    }

    /// Width / height of the requested frame.
    var aspectRatio: CGFloat {
        let size = aspect.size
        return CGFloat(size.width) / CGFloat(max(size.height, 1))
    }
}

/// A transient message for the screen's toast.
struct MultiverseNotice: Equatable, Identifiable {
    let id = UUID()
    let text: String
}

enum MultiverseFormat {
    /// "3.4s" under a minute, "1:04" after.
    static func elapsed(_ seconds: TimeInterval) -> String {
        guard seconds.isFinite, seconds >= 0 else { return "0.0s" }
        if seconds < 60 { return String(format: "%.1fs", seconds) }
        return Format.duration(seconds)
    }
}

extension Locality {
    /// Ordering for the universe picker: on this iPhone, then your Mac, then the cloud.
    var multiverseRank: Int {
        switch self {
        case .onDevice: return 0
        case .yourComputer: return 1
        case .cloud: return 2
        }
    }
}
