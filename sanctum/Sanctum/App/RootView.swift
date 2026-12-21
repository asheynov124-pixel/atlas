import SwiftUI
import UIKit
import Combine

/// Top of the view tree: picks onboarding / lock / main tabs from the lock state, and owns the
/// privacy shield, toasts, auto-lock and screen-recording handling.
struct RootView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.scenePhase) private var scenePhase

    private enum Phase: Equatable {
        case splash, onboarding, locked, opening, chooseNewPIN, main
    }

    private var phase: Phase {
        if app.isBootstrapping { return .splash }
        if app.isCompletingOnboarding { return .onboarding }
        switch app.lock.state {
        case .needsSetup:
            return .onboarding
        case .locked:
            return .locked
        case .unlocked:
            if app.lock.mustChooseNewPIN && !app.hasChosenNewPIN { return .chooseNewPIN }
            return app.store == nil ? .opening : .main
        }
    }

    /// The lock screen, splash and early onboarding have nothing private on them, and the Face ID sheet
    /// makes the scene inactive, so covering them would only flash the shield behind the system prompt.
    private var showsShield: Bool {
        guard app.isPrivacyShieldVisible else { return false }
        switch phase {
        case .main, .opening, .chooseNewPIN: return true
        case .onboarding: return app.isCompletingOnboarding   // the Recovery Key is on screen
        case .locked, .splash: return false
        }
    }

    var body: some View {
        ZStack {
            content
                .transition(.opacity)

            if showsShield {
                PrivacyShieldView(isScreenCaptured: app.isScreenCaptured)
                    .zIndex(10)
            }

            ToastOverlay(text: app.toast)
                .zIndex(20)
        }
        .animation(Theme.spring, value: phase)
        .preferredColorScheme(.dark)
        .tint(Theme.accent)
        .onChange(of: scenePhase) { _, newPhase in
            app.scenePhaseChanged(to: newPhase)
        }
        .onReceive(NotificationCenter.default.publisher(for: UIScreen.capturedDidChangeNotification)) { _ in
            app.screenCaptureChanged(UIScreen.main.isCaptured)
        }
        .onAppear {
            app.screenCaptureChanged(UIScreen.main.isCaptured)
        }
    }

    @ViewBuilder
    private var content: some View {
        switch phase {
        case .splash, .opening:
            SplashView()
        case .onboarding:
            OnboardingView()
        case .locked:
            LockScreenView()
        case .chooseNewPIN:
            ChooseNewPINView()
        case .main:
            MainTabsView()
        }
    }
}

/// Shown for the moment it takes to prepare or decrypt the vault.
struct SplashView: View {
    var body: some View {
        VStack(spacing: 18) {
            SanctumMark(size: 84)
            ProgressView()
                .tint(Theme.textTertiary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .sanctumBackground()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Opening Sanctum"))
    }
}
