import SwiftUI

/// The unlocked app: four tabs plus every app-level sheet and full-screen cover.
struct MainTabsView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        @Bindable var app = app
        TabView(selection: $app.selectedTab) {
            Tab(value: MainTab.library) {
                LibraryView()
            } label: {
                Label("Library", systemImage: "photo.on.rectangle.angled")
                    .accessibilityIdentifier(AXID.tabLibrary)
            }

            Tab(value: MainTab.collections) {
                CollectionsView()
            } label: {
                Label("Collections", systemImage: "rectangle.stack")
                    .accessibilityIdentifier(AXID.tabCollections)
            }

            Tab(value: MainTab.studio) {
                StudioHomeView()
            } label: {
                Label("Studio", systemImage: "sparkles")
                    .accessibilityIdentifier(AXID.tabStudio)
            }

            Tab(value: MainTab.search, role: .search) {
                SearchView()
            } label: {
                Label("Search", systemImage: "magnifyingglass")
                    .accessibilityIdentifier(AXID.tabSearch)
            }
        }
        .minimizesTabBarOnScroll()
        .onChange(of: app.selectedTab) { _, _ in
            Haptics.tap()
        }
        .sheet(item: sheetBinding) { sheet in
            switch sheet {
            case .importer:
                ImportSheet()
                    .presentationDetents([.large])
                    .presentationDragIndicator(.visible)
            case .settings:
                SettingsView()
            case .recoveryKey(let isFirstKey):
                RecoveryKeyReplacementView(isFirstKey: isFirstKey) { app.sheet = nil }
            case .nightShift(let ids):
                NightShiftView(itemIDs: ids, slot: vaultSlot)
            case .bringToLife(let id):
                BringToLifeSheet(itemID: id, slot: vaultSlot)
                    .presentationDetents([.large])
                    .presentationDragIndicator(.visible)
            default:
                EmptyView()
            }
        }
        .fullScreenCover(item: coverBinding) { sheet in
            switch sheet {
            case .camera:
                PrivateCameraView()
            case .editor(let id):
                EditorView(itemID: id)
            case .studioComposer(let seed):
                StudioComposerView(seedItemID: seed, slot: vaultSlot)
            case .multiverse(let seed):
                MultiverseView(seedItemID: seed, slot: vaultSlot)
            default:
                EmptyView()
            }
        }
    }

    /// The open vault. Studio screens are bound to it when they appear, so their Draw Things and ComfyUI
    /// addresses are that vault's own (`LocalBackendSettings` is per slot).
    private var vaultSlot: VaultSlot { app.store?.session.slot ?? .primary }

    // `AppModel.sheet` is one value; split it by presentation style.

    private static func isCover(_ sheet: AppSheet) -> Bool {
        switch sheet {
        case .camera, .editor, .studioComposer, .multiverse: return true
        case .importer, .settings, .recoveryKey, .nightShift, .bringToLife: return false
        }
    }

    private var sheetBinding: Binding<AppSheet?> {
        Binding(
            get: {
                guard let sheet = app.sheet, !Self.isCover(sheet) else { return nil }
                return sheet
            },
            set: { newValue in
                if let newValue {
                    app.sheet = newValue
                } else if let current = app.sheet, !Self.isCover(current) {
                    app.sheet = nil
                }
            }
        )
    }

    private var coverBinding: Binding<AppSheet?> {
        Binding(
            get: {
                guard let sheet = app.sheet, Self.isCover(sheet) else { return nil }
                return sheet
            },
            set: { newValue in
                if let newValue {
                    app.sheet = newValue
                } else if let current = app.sheet, Self.isCover(current) {
                    app.sheet = nil
                }
            }
        )
    }
}

private extension View {
    @ViewBuilder
    func minimizesTabBarOnScroll() -> some View {
        // The UI screenshot tour (-SanctumStillMotion) keeps the bar full size: a shrunk bar hides the tabs it
        // needs to switch between, and restoring it by gesture is unreliable on CI.
        if #available(iOS 26.0, *), !MotionPolicy.isStill {
            self.tabBarMinimizeBehavior(.onScrollDown)
        } else {
            self
        }
    }
}
