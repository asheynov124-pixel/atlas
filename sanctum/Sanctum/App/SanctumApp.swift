import SwiftUI

@main
struct SanctumApp: App {
    @State private var appModel = AppModel()

    init() {
        // Background tasks must be registered before launch finishes. The night-time Mac Mirror reads only the
        // primary slot's ciphertext folder: LockManager's default root (Application Support/Vaults) + "primary".
        MirrorBackground.register(slotDirectory: {
            FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
                .appendingPathComponent("Vaults", isDirectory: true)
                .appendingPathComponent(VaultSlot.primary.rawValue, isDirectory: true)
        })
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(appModel)
        }
    }
}
