// SHARED CONTRACT (signatures) — implementation owned by the design-shell agent.
// Every screen reads app-wide state from `AppModel` via `@Environment(AppModel.self)`.

import SwiftUI
import Observation

enum MainTab: String, Hashable, CaseIterable {
    case library, collections, studio, search
}

/// Something a screen wants to open over everything else.
enum AppSheet: Identifiable, Equatable {
    case importer               // photo picker + progress + delete-originals prompt
    case camera                 // private camera
    case settings
    case editor(UUID)           // on-device touch-up editor for an item
    case studioComposer(UUID?)  // generator, optionally seeded with an item to edit / animate
    var id: String {
        switch self {
        case .importer: return "importer"
        case .camera: return "camera"
        case .settings: return "settings"
        case .editor(let id): return "editor-\(id)"
        case .studioComposer(let id): return "composer-\(id?.uuidString ?? "new")"
        }
    }
}

@MainActor
@Observable
final class AppModel {
    let lock: LockManager
    /// Non-nil only while unlocked.
    private(set) var store: VaultStore? = nil
    private(set) var importer: ImportCoordinator? = nil
    private(set) var indexer: SearchIndexer? = nil

    var selectedTab: MainTab = .library
    var sheet: AppSheet? = nil
    /// Covers the UI when the app is not active (app switcher, Control Centre) or screen recording is on.
    var isPrivacyShieldVisible: Bool = false
    /// A transient banner ("214 items secured", "Saved to Studio").
    var toast: String? = nil

    /// Demo mode (launch argument `-SanctumDemo`): isolated temp vault, PIN "1470", seeded with sample media.
    let isDemo: Bool

    init(isDemo: Bool = ProcessInfo.processInfo.arguments.contains("-SanctumDemo")) { fatalError("unimplemented") }

    /// Call after any successful unlock: builds store/importer/indexer and loads the index.
    func didUnlock() async { fatalError("unimplemented") }
    /// Locks immediately: tears down store, wipes plaintext temp, clears caches.
    func lockNow() { fatalError("unimplemented") }
    func showToast(_ text: String) { fatalError("unimplemented") }
}
