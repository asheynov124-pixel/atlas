import Foundation

/// What Photos calls one file of an asset, in plain values so the rules below need no photo library.
enum PhotosResourceRole: CaseIterable, Sendable {
    case photo, video, alternatePhoto, pairedVideo
    case fullSizePhoto, fullSizeVideo, fullSizePairedVideo
    case adjustmentData, adjustmentBasePhoto, adjustmentBasePairedVideo, adjustmentBaseVideo
    /// Anything else Photos may list. Sanctum doesn't store it, so it always keeps the original in Photos.
    case other

    /// Roles that only exist because the asset was edited in Photos.
    var comesFromAnEdit: Bool {
        switch self {
        case .fullSizePhoto, .fullSizeVideo, .fullSizePairedVideo, .adjustmentData,
             .adjustmentBasePhoto, .adjustmentBasePairedVideo, .adjustmentBaseVideo:
            return true
        case .photo, .video, .alternatePhoto, .pairedVideo, .other:
            return false
        }
    }
}

/// Decides which files of a Photos asset go into the vault, and whether the original may be offered for deletion
/// afterwards. Deleting an asset removes everything it has, so it is deletable only when the vault holds all of it.
/// Resources are named by their position in the asset's list: an asset can hold two of the same role.
enum PhotosOriginalRule {
    struct Selection: Equatable, Sendable {
        var main: Int
        var paired: Int? = nil
        /// Non-nil when the asset holds something this selection leaves out. Completes "IMG_1.HEIC: …".
        var keepReason: String? = nil
    }

    /// The shots of the burst an asset belongs to.
    enum Burst: Equatable, Sendable {
        case none
        /// Every shot Photos has of it, this one included.
        case shots(Int)
        /// Part of a burst whose other shots can't be counted (limited Photos access).
        case unknownSize
    }

    /// Chooses which resources to keep:
    /// - photos: the current full-size edit, else the original, else the RAW (`.alternatePhoto`) when it is the only one;
    /// - Live Photos: plus the motion that matches the chosen still;
    /// - videos: the full-size edit, else the original.
    /// With `preferUnedited`, originals win over edits. Nil when the asset has nothing to export.
    static func select(from roles: [PhotosResourceRole], isVideo: Bool, isLivePhoto: Bool,
                       preferUnedited: Bool, burst: Burst) -> Selection? {
        func first(_ order: [PhotosResourceRole]) -> Int? {
            for role in order {
                if let index = roles.firstIndex(of: role) { return index }
            }
            return nil
        }

        let order: [PhotosResourceRole]
        if isVideo {
            order = preferUnedited ? [.video, .fullSizeVideo] : [.fullSizeVideo, .video]
        } else {
            order = preferUnedited
                ? [.photo, .fullSizePhoto, .alternatePhoto]
                : [.fullSizePhoto, .photo, .alternatePhoto]
        }
        guard let main = first(order) else { return nil }

        let needsMotion = isLivePhoto && !isVideo
        var paired: Int? = nil
        if needsMotion {
            paired = first(roles[main] == .fullSizePhoto
                ? [.fullSizePairedVideo, .pairedVideo]
                : [.pairedVideo, .fullSizePairedVideo])
        }
        let reason = keepReason(roles: roles, main: main, paired: paired,
                                missingMotion: needsMotion && paired == nil, burst: burst)
        return Selection(main: main, paired: paired, keepReason: reason)
    }

    /// Safest rule (DL-4): every resource must be the exported still/video or its paired motion.
    /// An edited asset always stays in Photos: the vault keeps one version (the edit, or the unedited original
    /// with `preferUnedited`) and Photos keeps the other together with the edit history. A burst stays too: it is
    /// one tile in the picker, and only the shot on top is exported.
    static func keepReason(roles: [PhotosResourceRole], main: Int, paired: Int?, missingMotion: Bool,
                           burst: Burst) -> String? {
        switch burst {
        case .shots(let count) where count > 1:
            return "it's one of \(count) shots in a burst, and Sanctum stored only this one"
        case .unknownSize:
            return "it's part of a burst, and Sanctum stored only this shot"
        case .none, .shots:
            break
        }
        if roles.contains(where: { $0.comesFromAnEdit }) {
            let kept = roles[main].comesFromAnEdit ? "the edited version" : "the unedited original"
            return "it's edited in Photos, and Sanctum stored only \(kept)"
        }
        let leftOut = roles.indices.filter { $0 != main && $0 != paired }
        if leftOut.contains(where: { roles[$0] == .alternatePhoto }) {
            return "it has a RAW file Sanctum doesn't store"
        }
        if missingMotion {
            return "its Live Photo motion couldn't be found"
        }
        if !leftOut.isEmpty {
            return "it has parts Sanctum doesn't store"
        }
        return nil
    }

    /// Why an item that was just secured must stay in Photos, or nil when its original may be offered for deletion.
    /// - `fromLibrary`: only a full export from the photo library can hold everything (DL-3); the picker's own copy
    ///   has no paired motion, RAW or unedited original.
    /// - `stored`: what the vault answered with. An import can resolve to an item that is already there, and that
    ///   item must hold the motion too.
    static func reasonToKeep(exportReason: String?, fromLibrary: Bool, imported: MediaKind, stored: MediaKind) -> String? {
        guard fromLibrary else { return "Sanctum couldn't get the full original from Photos" }
        if let exportReason { return exportReason }
        if imported == .livePhoto && stored != .livePhoto {
            return "the vault already had this photo without its Live Photo motion"
        }
        return nil
    }
}
