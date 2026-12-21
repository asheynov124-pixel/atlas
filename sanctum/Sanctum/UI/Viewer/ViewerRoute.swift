import SwiftUI
import Observation

/// Which slice of the vault a viewer pages through.
enum ViewerListContext: Hashable, Sendable {
    /// Normal items; actions are Share / Favourite / Edit / Studio / Info / Delete.
    case standard
    /// Recently Deleted; actions are Restore / Info / Delete Forever.
    case trash
}

/// Navigation value that opens the full-screen viewer. Push it onto a NavigationStack that registers
/// `.navigationDestination(for: ViewerRoute.self) { MediaViewer(route: $0, namespace: …, tracker: …) }`.
struct ViewerRoute: Hashable {
    /// The list the viewer pages through, in display order (usually the grid's current filtered list).
    var itemIDs: [UUID]
    var startID: UUID
    var context: ViewerListContext = .standard
}

/// Shared between a grid and the viewer it opened: the item currently on screen in the viewer,
/// so the grid can keep that cell visible for the zoom transition back.
@MainActor
@Observable
final class ViewerTracker {
    var currentID: UUID?

    init() {}
}
