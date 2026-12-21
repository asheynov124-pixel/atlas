import SwiftUI

@main
struct SanctumApp: App {
    var body: some Scene {
        WindowGroup {
            Text("Sanctum")
                .font(.largeTitle)
                .accessibilityIdentifier("bootstrap.title")
        }
    }
}
