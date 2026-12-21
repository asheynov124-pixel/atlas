import SwiftUI
import UIKit

/// Hosts `PrivacyShieldView` in its own window above every sheet, full-screen cover, alert and share sheet
/// (PRIV-1, LOCK-01). A SwiftUI overlay in RootView would sit underneath every presented controller.
/// AppModel shows and hides it synchronously; RootView keeps its own overlay as a fallback.
@MainActor
final class PrivacyShieldWindow {
    private var window: UIWindow?
    private var host: UIHostingController<ShieldRoot>?

    /// Above system-style alerts (`.alert`) so nothing the app presents can sit on top of it.
    static let level = UIWindow.Level(rawValue: UIWindow.Level.alert.rawValue + 1)

    var isShowing: Bool { window.map { !$0.isHidden } ?? false }

    func show(isScreenCaptured: Bool) {
        // With the calculator cover on, the shield is the calculator too, so the app switcher never shows the mark.
        let root = ShieldRoot(isScreenCaptured: isScreenCaptured,
                              isDisguised: DisguiseSettings.isCalculatorCoverEnabled)
        if let window, let host, window.windowScene != nil {
            if host.rootView != root {
                host.rootView = root
            }
            if window.isHidden { window.isHidden = false }
            return
        }
        hide()
        guard let scene = Self.currentScene() else { return }
        let host = UIHostingController(rootView: root)
        host.view.backgroundColor = .black
        let window = UIWindow(windowScene: scene)
        window.windowLevel = Self.level
        window.backgroundColor = .black
        window.overrideUserInterfaceStyle = .dark
        window.rootViewController = host
        // Shown without becoming key, so keyboard focus and the key window stay with the app.
        window.isHidden = false
        host.view.setNeedsLayout()
        host.view.layoutIfNeeded()
        self.window = window
        self.host = host
    }

    func hide() {
        window?.isHidden = true
        window?.rootViewController = nil
        window = nil
        host = nil
    }

    /// True for the shield's own window (excluded when walking the app's presentations).
    func owns(_ candidate: UIWindow) -> Bool {
        candidate === window
    }

    private static func currentScene() -> UIWindowScene? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.first { $0.activationState == .foregroundActive }
            ?? scenes.first { $0.activationState == .foregroundInactive }
            ?? scenes.first { $0.activationState == .background }
            ?? scenes.first
    }
}

/// Opaque backing so the system snapshot never sees through the material.
private struct ShieldRoot: View, Equatable {
    let isScreenCaptured: Bool
    let isDisguised: Bool

    var body: some View {
        ZStack {
            if isDisguised {
                Color.black
                    .ignoresSafeArea()
                DisguiseShieldView()
            } else {
                Theme.background
                    .ignoresSafeArea()
                PrivacyShieldView(isScreenCaptured: isScreenCaptured)
            }
        }
        .preferredColorScheme(.dark)
    }
}
