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
        }
        if let audio = types.first(where: { $0.conforms(to: .audio) }) {
            return ShareItemChoice(typeIdentifier: audio.identifier, kind: "audio")
        }
        // A file of some other declared type: load it as data and decide from its extension.
        // Text snippets and URLs (public.file-url included) conform to public.data too; they are not
        // file contents, so a bare file URL is loaded as public.data instead.
        if let file = types.first(where: { $0.conforms(to: .data) && !$0.conforms(to: .text) && !$0.conforms(to: .url) }) {
            return ShareItemChoice(typeIdentifier: file.identifier, kind: nil)
        }
        if types.contains(where: { $0.conforms(to: .fileURL) }) {
            return ShareItemChoice(typeIdentifier: UTType.data.identifier, kind: nil)
        }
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
