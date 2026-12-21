import Foundation

/// Library filter menu: All / Photos / Videos / Live / Favourites / Studio.
enum LibraryFilter: String, CaseIterable, Identifiable {
    case all, photos, videos, live, favorites, studio

    var id: String { rawValue }

    var title: String {
        switch self {
        case .all: return "All Items"
        case .photos: return "Photos"
        case .videos: return "Videos"
        case .live: return "Live Photos"
        case .favorites: return "Favourites"
        case .studio: return "Studio"
        }
    }

    var symbol: String {
        switch self {
        case .all: return "square.grid.2x2"
        case .photos: return "photo"
        case .videos: return "video"
        case .live: return "livephoto"
        case .favorites: return "heart"
        case .studio: return "sparkles"
        }
    }

    var emptyMessage: String {
        switch self {
        case .all: return "Nothing here yet."
        case .photos: return "No photos yet."
        case .videos: return "No videos yet."
        case .live: return "No Live Photos yet."
        case .favorites: return "Tap the heart on anything you love and it will appear here."
        case .studio: return "Creations you make in Studio appear here."
        }
    }

    @MainActor
    func items(from store: VaultStore) -> [MediaItem] {
        switch self {
        case .all: return store.library
        case .photos: return store.library.filter { $0.kind == .photo || $0.kind == .livePhoto || $0.kind == .gif }
        case .videos: return store.videos
        case .live: return store.livePhotos
        case .favorites: return store.favorites
        case .studio: return store.studioCreations
        }
    }
}
