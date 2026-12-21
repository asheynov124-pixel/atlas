import SwiftUI

/// Collections the vault builds by itself from item properties.
enum SmartCollection: String, Hashable, CaseIterable, Identifiable {
    case favorites, videos, livePhotos, studio, breakIns, recentlyDeleted

    var id: String { rawValue }

    var title: String {
        switch self {
        case .favorites: return "Favourites"
        case .videos: return "Videos"
        case .livePhotos: return "Live Photos"
        case .studio: return "Studio"
        case .breakIns: return "Break-ins"
        case .recentlyDeleted: return "Recently Deleted"
        }
    }

    /// Compact name for the two-column smart tiles, where the full title would truncate.
    var shortTitle: String {
        switch self {
        case .livePhotos: return "Live"
        case .recentlyDeleted: return "Deleted"
        default: return title
        }
    }

    /// Empty smart collections are hidden from Collections, except Recently Deleted (shown dimmed) so the
    /// way back to deleted items never disappears.
    var showsWhenEmpty: Bool {
        self == .recentlyDeleted
    }

    var symbol: String {
        switch self {
        case .favorites: return "heart.fill"
        case .videos: return "video.fill"
        case .livePhotos: return "livephoto"
        case .studio: return "sparkles"
        case .breakIns: return "exclamationmark.shield.fill"
        case .recentlyDeleted: return "trash"
        }
    }

    var tint: Color {
        switch self {
        case .breakIns: return Theme.danger
        case .recentlyDeleted: return Theme.textSecondary
        default: return Theme.accent
        }
    }

    var emptyMessage: String {
        switch self {
        case .favorites: return "Tap the heart on anything you love and it collects here."
        case .videos: return "Videos you bring into Sanctum appear here."
        case .livePhotos: return "Live Photos keep their motion in the vault and gather here."
        case .studio: return "Everything you make in Studio is kept here."
        case .breakIns: return "No one has tried to get in."
        case .recentlyDeleted: return "Nothing deleted. Items you delete stay here for 30 days."
        }
    }

    /// Bulk actions offered while selecting in this collection.
    var selectionActions: [MediaSelectionAction] {
        switch self {
        case .breakIns: return [.share, .export, .trash]
        case .recentlyDeleted: return [.restore, .deleteForever]
        default: return [.share, .addToAlbum, .favorite, .export, .trash]
        }
    }

    var viewerContext: ViewerListContext {
        self == .recentlyDeleted ? .trash : .standard
    }

    var grouping: MediaGridGrouping {
        self == .recentlyDeleted ? .none : .adaptive
    }

    /// Items in display order: newest first, Recently Deleted by most recently deleted.
    @MainActor
    func items(in store: VaultStore) -> [MediaItem] {
        switch self {
        case .favorites: return store.favorites
        case .videos: return store.videos
        case .livePhotos: return store.livePhotos
        case .studio: return store.studioCreations
        case .breakIns: return store.intruderPhotos
        case .recentlyDeleted:
            return store.trash.sorted { ($0.deletedAt ?? .distantPast) > ($1.deletedAt ?? .distantPast) }
        }
    }
}

/// Navigation value pushed from the Collections tab. Also the zoom-transition source id of its card.
enum CollectionRoute: Hashable {
    case album(UUID)
    case smart(SmartCollection)
}

enum CollectionCovers {
    /// The album's chosen cover if it still exists, else its newest item.
    @MainActor
    static func coverID(for album: Album, items: [MediaItem], store: VaultStore) -> UUID? {
        if let cover = album.coverItemID, let item = store.item(id: cover), !item.isTrashed,
           item.albumIDs.contains(album.id) {
            return cover
        }
        return items.first?.id
    }

    /// Items of an album that are not in Recently Deleted, in vault order (newest first).
    @MainActor
    static func visibleItems(of album: Album, store: VaultStore) -> [MediaItem] {
        store.items(in: album)
    }
}
