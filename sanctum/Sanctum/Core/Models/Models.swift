// SHARED CONTRACT — owned by the integrator. Do not change existing names or signatures;
// you may ADD new fields only with a default value so old vault indexes still decode.

import Foundation
import CoreGraphics

/// What a vault item is.
enum MediaKind: String, Codable, CaseIterable, Sendable {
    case photo
    case livePhoto      // still in `.original`, paired motion in `.livePhotoVideo`
    case video
    case gif
    case audio          // studio audio (voice, sound effects, music)
}

/// Where an item came from.
enum MediaSource: String, Codable, Sendable {
    case photosLibrary
    case camera
    case files
    case studio
    case intruder       // a break-in photo taken by the lock screen
    case demo
}

struct GeoPoint: Codable, Hashable, Sendable {
    var latitude: Double
    var longitude: Double
}

/// Provenance of anything the Studio made, so the user can re-run or tweak it.
struct GenerationMeta: Codable, Hashable, Sendable {
    var providerID: String
    var model: String
    var prompt: String
    var negativePrompt: String? = nil
    var seed: Int? = nil
    var parameters: [String: String] = [:]
    var parentItemID: UUID? = nil
    var createdAt: Date = Date()
}

struct MediaItem: Codable, Identifiable, Hashable, Sendable {
    var id: UUID
    var kind: MediaKind
    /// Capture date (EXIF / PHAsset creation date / generation date).
    var createdAt: Date
    var importedAt: Date
    var pixelWidth: Int
    var pixelHeight: Int
    /// Seconds, for video / livePhoto motion / audio.
    var duration: Double? = nil
    /// Plaintext byte size of the original.
    var byteSize: Int64
    var originalFilename: String? = nil
    /// UTType identifier of the original, e.g. "public.heic", "com.apple.quicktime-movie".
    var uti: String
    var source: MediaSource
    var isFavorite: Bool = false
    var albumIDs: Set<UUID> = []
    /// Set when moved to the vault's own Recently Deleted. Purged after 30 days.
    var deletedAt: Date? = nil
    var location: GeoPoint? = nil
    var generation: GenerationMeta? = nil
    /// Lowercased on-device Vision labels + recognised text words. Empty until indexed.
    var searchTokens: [String] = []
    var isSearchIndexed: Bool = false
    /// Average colour, "#RRGGBB", used as an instant placeholder while the thumbnail decrypts.
    var placeholderHex: String? = nil
    var caption: String? = nil

    var aspectRatio: CGFloat {
        guard pixelWidth > 0, pixelHeight > 0 else { return 1 }
        return CGFloat(pixelWidth) / CGFloat(pixelHeight)
    }
    var isTrashed: Bool { deletedAt != nil }
    var isVideoLike: Bool { kind == .video || kind == .gif }
}

struct Album: Codable, Identifiable, Hashable, Sendable {
    var id: UUID
    var name: String
    var createdAt: Date
    var coverItemID: UUID? = nil
    var symbol: String = "rectangle.stack"
}

enum DeleteOriginalsPolicy: String, Codable, CaseIterable, Sendable {
    case ask, always, never
}

/// Per-vault settings, stored encrypted inside the index.
struct VaultSettings: Codable, Hashable, Sendable {
    /// Seconds in background before the vault locks. 0 = immediately.
    var autoLockSeconds: Int = 0
    var deleteOriginals: DeleteOriginalsPolicy = .ask
    var intruderCaptureEnabled: Bool = true
    /// Wrong PIN attempts before a break-in photo is taken.
    var intruderAttemptThreshold: Int = 2
    var gridColumns: Int = 4
    var showsCaptions: Bool = false
    var searchIndexingEnabled: Bool = true
    var lockOnScreenRecording: Bool = true
    /// Lock when the phone is put face down (motion), off by default.
    var lockWhenFaceDown: Bool = false
    /// Only in the decoy: what its own Security, Disguise and Mac Mirror rows are set to. Nil in indexes written
    /// before this field, and in the primary, whose rows are the real switches.
    var ownSwitches: OwnSwitches? = nil
}

/// The decoy's own copy of the switches that belong to the real vault or to the whole iPhone. They live and die
/// with the decoy; the real vault never reads them.
struct OwnSwitches: Codable, Hashable, Sendable {
    var passcodeBackup: Bool = false
    var hasSecondPIN: Bool = false
    var mirrorsAtNight: Bool = false
    /// Nil until changed from the decoy: until then its rows show what the lock screen already shows.
    var device: DeviceSwitches? = nil
}

/// The disguise and panic switches that live in UserDefaults because they apply while Sanctum is locked.
struct DeviceSwitches: Codable, Hashable, Sendable {
    var calculatorCover: Bool = false
    var faceDown: Bool = false
    var shake: Bool = false
    /// `PanicAction.rawValue`.
    var panicAction: String = "lock"
}

/// The whole encrypted catalogue of one vault slot.
struct VaultIndex: Codable, Sendable {
    var version: Int = 1
    var items: [MediaItem] = []
    var albums: [Album] = []
    var settings: VaultSettings = VaultSettings()
}

/// Encrypted files kept per item.
enum BlobVariant: String, Codable, CaseIterable, Sendable {
    case original           // bytes exactly as imported
    case livePhotoVideo     // paired .mov for Live Photos
    case preview            // JPEG/HEIC, long edge <= 2048 px, for the viewer
    case thumbnail          // JPEG, long edge <= 512 px, for grids
}

/// Two independent vaults: the real one, and an optional decoy opened by a different PIN.
enum VaultSlot: String, Codable, CaseIterable, Sendable {
    case primary
    case decoy
}

/// Everything an importer / the Studio knows about a new item before it is sealed.
struct ImportMetadata: Sendable {
    var kind: MediaKind
    var uti: String
    var source: MediaSource
    var createdAt: Date = Date()
    var originalFilename: String? = nil
    var location: GeoPoint? = nil
    var generation: GenerationMeta? = nil
    /// Live Photo motion component, if any (plaintext temp file; deleted by the store after sealing).
    var pairedVideoURL: URL? = nil
    var albumIDs: Set<UUID> = []
}
