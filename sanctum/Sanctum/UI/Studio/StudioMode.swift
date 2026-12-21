// What the composer makes, and how other Studio screens hand it a starting point.

import Foundation

enum StudioMode: String, CaseIterable, Identifiable, Sendable {
    case image, edit, video, voice, sound, music

    var id: String { rawValue }

    var title: String {
        switch self {
        case .image: return "Image"
        case .edit: return "Edit"
        case .video: return "Video"
        case .voice: return "Voice"
        case .sound: return "Sound"
        case .music: return "Music"
        }
    }

    var symbol: String {
        switch self {
        case .image: return "photo"
        case .edit: return "paintbrush.pointed"
        case .video: return "film"
        case .voice: return "waveform"
        case .sound: return "speaker.wave.2"
        case .music: return "music.note"
        }
    }

    /// Provider capabilities that can serve this mode, in order of preference.
    var capabilities: [StudioCapability] {
        switch self {
        case .image: return [.textToImage]
        case .edit: return [.editImage]
        case .video: return [.imageToVideo, .textToVideo]
        case .voice: return [.speech]
        case .sound: return [.soundEffect]
        case .music: return [.music]
        }
    }

    var promptPlaceholder: String {
        switch self {
        case .image: return "A quiet harbour at dawn, shot on medium-format film…"
        case .edit: return "Describe the change: “make it golden hour”, “turn it into a watercolour”…"
        case .video: return "What happens? “Slow push-in as the leaves start to fall”…"
        case .voice: return "Type what the voice should say…"
        case .sound: return "Rain on a tin roof, distant thunder…"
        case .music: return "Warm lo-fi piano, slow and hopeful, 80 bpm…"
        }
    }

    var isAudio: Bool { self == .voice || self == .sound || self == .music }

    /// Legacy UserDefaults key earlier builds stored the last prompt under (plaintext). Only used to delete
    /// those values: prompts now live in memory only (`StudioPromptMemory`).
    var lastPromptKey: String { "studio.lastPrompt.\(rawValue)" }

    static func mode(for capability: StudioCapability) -> StudioMode {
        switch capability {
        case .textToImage: return .image
        case .editImage: return .edit
        case .textToVideo, .imageToVideo: return .video
        case .speech: return .voice
        case .soundEffect: return .sound
        case .music: return .music
        }
    }
}

/// A starting point for the composer, set just before `app.sheet = .studioComposer(...)`.
struct StudioComposerDraft: Sendable {
    var mode: StudioMode? = nil
    var providerID: String? = nil
    var prompt: String? = nil
    var aspect: StudioAspect? = nil
}

@MainActor
enum StudioComposerHandoff {
    static var pending: StudioComposerDraft?

    /// Returns the pending draft once and clears it.
    static func take() -> StudioComposerDraft? {
        let draft = pending
        pending = nil
        return draft
    }

    /// Opens the composer with a draft, closing any other full-screen sheet first.
    static func open(_ draft: StudioComposerDraft?, seed: UUID?, app: AppModel) {
        pending = draft
        if app.sheet == nil {
            app.sheet = .studioComposer(seed)
        } else {
            app.sheet = nil
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 450_000_000)
                app.sheet = .studioComposer(seed)
            }
        }
    }
}
