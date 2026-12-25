// Pure decisions for the share extension: which representation of a shared item to load, what vault
// kind it becomes, and whether it can be sealed inside the extension's memory budget.
// Foundation + UniformTypeIdentifiers only, so SanctumTests can compile this file directly.

import Foundation
import UniformTypeIdentifiers

/// What to load from one `NSItemProvider`.
struct ShareItemChoice: Equatable, Sendable {
    /// The type identifier passed to `loadFileRepresentation(forTypeIdentifier:)`.
    var typeIdentifier: String
    /// `MediaKind` raw value ("photo", "gif", "video", "audio"), or nil for a generic file whose
    /// kind is decided from its file extension once it is loaded.
    var kind: String?
}

/// A part of the original that isn't in the copy the share sheet takes. One file is sealed per item.
enum ShareLeftOut: Equatable, Sendable {
    /// A Live Photo's motion.
    case motion
    /// The still picture that came with a video.
    case still
    case raw
}

enum ShareItemVerdict: Equatable, Sendable {
    case ok
    case tooLarge
}

enum ShareLimits {
    /// Videos above this are refused with "Too large for the share sheet — use Import in Sanctum".
    static let videoMaxBytes: Int64 = 400 * 1024 * 1024
    /// SNX1 cap (`InboxSeal.maxPayloadBytes`, docs/HARBOR_PROTOCOL.md).
    static let formatMaxBytes: Int64 = 512 * 1024 * 1024
    /// `InboxSeal.seal` works on whole `Data` values: the plaintext (header + payload) and the sealed
    /// output are both resident while it runs, plus the output being written. Budget three times the
    /// payload plus a margin for the extension's own UI.
    static let sealMemoryMultiplier: Int64 = 3
    static let sealMemoryMargin: Int64 = 24 * 1024 * 1024
}

enum ShareItemClassifier {
    /// Original-quality image formats, preferred over whatever else a host app offers.
    static let preferredImageTypes: [UTType] = [.heic, .heif, .jpeg, .png]

    /// Picks what to load from a provider's registered type identifiers (highest fidelity first,
    /// as `NSItemProvider.registeredTypeIdentifiers` lists them). Returns nil for things the
    /// vault cannot keep (text, links, contacts…).
    static func choose(registeredTypeIdentifiers identifiers: [String]) -> ShareItemChoice? {
        let types = identifiers.compactMap { UTType($0) }
        guard !types.isEmpty else { return nil }

        // The first visual representation decides between photo and video, so a Live Photo (whose
        // provider may also carry its motion clip) is kept as its still.
        let leading = types.first { isImage($0) || isMovie($0) }
        if let leading {
            if isMovie(leading) {
                return ShareItemChoice(typeIdentifier: leading.identifier, kind: "video")
            }
            if let gif = types.first(where: { $0.conforms(to: .gif) }) {
                return ShareItemChoice(typeIdentifier: gif.identifier, kind: "gif")
            }
            for preferred in preferredImageTypes {
                if let match = types.first(where: { $0.conforms(to: preferred) }) {
                    return ShareItemChoice(typeIdentifier: match.identifier, kind: "photo")
                }
            }
            if let image = types.first(where: { $0.conforms(to: .image) }) {
                return ShareItemChoice(typeIdentifier: image.identifier, kind: "photo")
            }
            // A Live Photo offered without its still: the motion is all there is to take.
            if let movie = types.first(where: isMovie) {
                return ShareItemChoice(typeIdentifier: movie.identifier, kind: "video")
            }
        }
        if let audio = types.first(where: { $0.conforms(to: .audio) }) {
            return ShareItemChoice(typeIdentifier: audio.identifier, kind: "audio")
        }
        // A file of some other declared type: load it as data and decide from its extension.
        // Text snippets and URLs (public.file-url included) conform to public.data too; they are not
        // file contents, so a bare file URL is loaded as public.data instead.
        if let file = types.first(where: {
            $0.conforms(to: .data) && !$0.conforms(to: .text) && !$0.conforms(to: .url) && !$0.conforms(to: .livePhoto)
        }) {
            return ShareItemChoice(typeIdentifier: file.identifier, kind: nil)
        }
        if types.contains(where: { $0.conforms(to: .fileURL) }) {
            return ShareItemChoice(typeIdentifier: UTType.data.identifier, kind: nil)
        }
        return nil
    }

    /// What the provider offered beside `choice` that the sealed copy won't have. Nil doesn't promise the copy is
    /// complete: an app may not say what else the original holds.
    static func leftOut(registeredTypeIdentifiers identifiers: [String], choice: ShareItemChoice?) -> ShareLeftOut? {
        guard let choice, let chosen = UTType(choice.typeIdentifier) else { return nil }
        let others = identifiers.compactMap { UTType($0) }
        if isMovie(chosen) {
            return others.contains(where: isImage) ? .still : nil
        }
        // An animation is often offered beside a video of the same thing; that isn't a Live Photo.
        guard chosen.conforms(to: .image), !chosen.conforms(to: .gif) else { return nil }
        if others.contains(where: { $0.conforms(to: .livePhoto) || isMovie($0) }) { return .motion }
        if !chosen.conforms(to: .rawImage), others.contains(where: { $0.conforms(to: .rawImage) }) { return .raw }
        return nil
    }

    private static func isImage(_ type: UTType) -> Bool {
        type.conforms(to: .image) || type.conforms(to: .livePhoto)
    }

    /// Audio-only MPEG-4 (m4a) conforms to public.movie through public.mpeg-4, so audio is excluded.
    private static func isMovie(_ type: UTType) -> Bool {
        type.conforms(to: .movie) && !type.conforms(to: .audio)
    }

    /// The vault kind for a concrete file type, or nil when the vault cannot keep it.
    static func kind(for type: UTType) -> String? {
        if type.conforms(to: .gif) { return "gif" }
        if type.conforms(to: .image) { return "photo" }
        if type.conforms(to: .audio) { return "audio" }
        if type.conforms(to: .movie) { return "video" }
        return nil
    }

    /// Kind and UTI for a loaded generic file, from its file extension.
    static func classify(fileExtension: String) -> (kind: String, uti: String)? {
        guard !fileExtension.isEmpty,
              let type = UTType(filenameExtension: fileExtension.lowercased()),
              let kind = kind(for: type) else { return nil }
        return (kind, type.identifier)
    }

    /// Whether an item of `byteSize` bytes may be sealed here. `availableMemory` is
    /// `os_proc_available_memory()`; 0 means unknown (Simulator) and skips the memory check.
    static func verdict(kind: String, byteSize: Int64, availableMemory: Int) -> ShareItemVerdict {
        if byteSize > ShareLimits.formatMaxBytes { return .tooLarge }
        if kind == "video" && byteSize > ShareLimits.videoMaxBytes { return .tooLarge }
        if availableMemory > 0 {
            let needed = byteSize * ShareLimits.sealMemoryMultiplier + ShareLimits.sealMemoryMargin
            if needed > Int64(availableMemory) { return .tooLarge }
        }
        return .ok
    }

    /// Display name for the header: the host's suggested name with an extension, or the loaded file's name.
    static func filename(suggestedName: String?, loadedName: String, uti: String) -> String? {
        let loadedExtension = (loadedName as NSString).pathExtension
        if let suggested = suggestedName?.trimmingCharacters(in: .whitespacesAndNewlines), !suggested.isEmpty {
            if !(suggested as NSString).pathExtension.isEmpty { return suggested }
            let ext = loadedExtension.isEmpty ? (UTType(uti)?.preferredFilenameExtension ?? "") : loadedExtension
            return ext.isEmpty ? suggested : suggested + "." + ext
        }
        return loadedName.isEmpty ? nil : loadedName
    }

    /// "3 photos · 1 video" style summary.
    static func summary(kinds: [String?]) -> String {
        var photos = 0, videos = 0, audio = 0, files = 0
        for kind in kinds {
            switch kind {
            case "photo"?, "gif"?: photos += 1
            case "video"?: videos += 1
            case "audio"?: audio += 1
            default: files += 1
            }
        }
        var parts: [String] = []
        if photos > 0 { parts.append(photos == 1 ? "1 photo" : "\(photos) photos") }
        if videos > 0 { parts.append(videos == 1 ? "1 video" : "\(videos) videos") }
        if audio > 0 { parts.append(audio == 1 ? "1 recording" : "\(audio) recordings") }
        if files > 0 { parts.append(files == 1 ? "1 file" : "\(files) files") }
        return parts.isEmpty ? "Nothing selected" : parts.joined(separator: " · ")
    }
}

/// Counts for one run of the share sheet.
struct ShareTally: Equatable, Sendable {
    var sealed = 0
    var tooLarge = 0
    var unsupported = 0
    /// The file came through but can't be opened as a photo, video or recording.
    var unreadable = 0
    var failed = 0
    /// Sealed items known to be missing a part of the original.
    var withoutMotion = 0
    var withoutStill = 0
    var withoutRAW = 0

    mutating func countLeftOut(_ part: ShareLeftOut?) {
        switch part {
        case .motion?: withoutMotion += 1
        case .still?: withoutStill += 1
        case .raw?: withoutRAW += 1
        case nil: break
        }
    }
}

struct ShareNote: Equatable, Sendable {
    enum Tone: Equatable, Sendable { case info, skipped, incomplete, problem }
    var tone: Tone
    var text: String
}

/// The words on the finished card. The extension can't know whether an item will be the whole original, or when
/// and where it will be opened, so the card says only what has happened and never suggests deleting anything.
enum ShareCopy {
    static func finishedTitle(_ tally: ShareTally) -> String {
        tally.sealed > 0 ? "✓ Sealed for Sanctum" : "Nothing was sealed"
    }

    static func notes(_ tally: ShareTally) -> [ShareNote] {
        var notes: [ShareNote] = []
        if tally.withoutMotion > 0 {
            notes.append(ShareNote(tone: .incomplete, text: tally.withoutMotion == 1
                ? "1 Live Photo was sealed as a still. Its motion isn't included."
                : "\(tally.withoutMotion) Live Photos were sealed as stills. Their motion isn't included."))
        }
        if tally.withoutStill > 0 {
            notes.append(ShareNote(tone: .incomplete, text: tally.withoutStill == 1
                ? "1 item was sealed as a video. The still picture that came with it isn't included."
                : "\(tally.withoutStill) items were sealed as videos. The still pictures that came with them aren't included."))
        }
        if tally.withoutRAW > 0 {
            notes.append(ShareNote(tone: .incomplete, text: tally.withoutRAW == 1
                ? "1 photo was sealed without its RAW file."
                : "\(tally.withoutRAW) photos were sealed without their RAW files."))
        }
        if tally.tooLarge > 0 {
            notes.append(ShareNote(tone: .info, text: tally.tooLarge == 1
                ? "Too large for the share sheet — use Import in Sanctum"
                : "\(tally.tooLarge) items: too large for the share sheet — use Import in Sanctum"))
        }
        if tally.unsupported > 0 {
            notes.append(ShareNote(tone: .skipped, text: tally.unsupported == 1
                ? "1 item was skipped. The share sheet takes photo, video and audio files."
                : "\(tally.unsupported) items were skipped. The share sheet takes photo, video and audio files."))
        }
        if tally.unreadable > 0 {
            notes.append(ShareNote(tone: .problem, text: tally.unreadable == 1
                ? "1 item wasn't sealed because Sanctum can't open its format. Keep the original."
                : "\(tally.unreadable) items weren't sealed because Sanctum can't open their format. Keep the originals."))
        }
        if tally.failed > 0 {
            notes.append(ShareNote(tone: .problem, text: tally.failed == 1
                ? "1 item couldn't be read from the app you shared from."
                : "\(tally.failed) items couldn't be read from the app you shared from."))
        }
        if tally.sealed > 0 {
            notes.append(ShareNote(tone: .info, text: "The originals stay where they were. A shared copy can leave out "
                + "Live Photo motion, RAW files and edits. To move something out of Photos, use Import in Sanctum: "
                + "it checks that everything was kept."))
        }
        return notes
    }
}
