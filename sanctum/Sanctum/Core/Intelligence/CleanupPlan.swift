import Foundation

/// Exactly what one Clean Up action moves to Recently Deleted, fixed at the moment it is offered. The confirmation
/// shows this plan and carries out this plan: items found while the dialog is open are not added to it.
struct CleanupPlan: Identifiable, Equatable, Sendable {
    struct Group: Equatable, Sendable {
        let keeper: UUID
        let others: [UUID]
    }

    let id = UUID()
    /// Look-alikes, each with the item that stays.
    let groups: [Group]
    /// Items moved on their own (screenshots, large videos).
    let singles: [UUID]

    init(groups: [Group] = [], singles: [UUID] = []) {
        self.groups = groups
        self.singles = singles
    }

    var count: Int { groups.reduce(0) { $0 + $1.others.count } + singles.count }

    /// The plan against the vault as it is now. Items gone or already trashed are left out, and a group is skipped
    /// when the item it keeps is gone or trashed, so a look-alike never loses its last copy.
    func move(item: (UUID) -> MediaItem?) -> CleanupMove {
        func current(_ id: UUID) -> MediaItem? {
            guard let found = item(id), !found.isTrashed else { return nil }
            return found
        }
        let keepers = Set(groups.map(\.keeper))
        var seen = Set<UUID>()
        var move = CleanupMove()
        for group in groups {
            guard let keeper = current(group.keeper) else { continue }
            let others = group.others.compactMap(current).filter { !keepers.contains($0.id) && seen.insert($0.id).inserted }
            move.trashed += others.map(\.id)

            // The kept copy stands in for its identical copies, so it takes over their heart and albums.
            let copies = others.filter { DuplicateFinder.isSameOriginal($0, keeper) }
            if !keeper.isFavorite, copies.contains(where: { $0.isFavorite }) { move.newFavorites.append(keeper.id) }
            let albums = copies.reduce(into: Set<UUID>()) { $0.formUnion($1.albumIDs) }.subtracting(keeper.albumIDs)
            move.albumAdditions += albums.map { CleanupMove.AlbumAddition(itemID: keeper.id, albumID: $0) }
        }
        move.trashed += singles.compactMap(current).map(\.id).filter { !keepers.contains($0) && seen.insert($0).inserted }
        return move
    }
}

/// The changes a plan comes down to; also what Undo takes back.
struct CleanupMove: Equatable, Sendable {
    struct AlbumAddition: Equatable, Sendable {
        let itemID: UUID
        let albumID: UUID
    }

    var trashed: [UUID] = []
    var newFavorites: [UUID] = []
    var albumAdditions: [AlbumAddition] = []
}
