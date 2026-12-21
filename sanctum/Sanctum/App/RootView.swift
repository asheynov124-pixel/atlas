import SwiftUI
import UIKit
import Combine
import LocalAuthentication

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

    /// Fallback for `PrivacyShieldWindow` (which covers sheets and covers too). AppModel already leaves the
    /// lock screen, splash and early onboarding uncovered: the Face ID sheet makes the scene inactive, and
    /// covering them would only flash the shield behind the system prompt.
    private var showsShield: Bool {
        app.isPrivacyShieldVisible
    }

    var body: some View {
        ZStack {
            content
                .transition(.opacity)

            if showsShield {
                Group {
                    // The calculator cover hides the Sanctum mark from the app switcher too.
                    if DisguiseSettings.isCalculatorCoverEnabled {
                        DisguiseShieldView()
                    } else {
                        PrivacyShieldView(isScreenCaptured: app.isScreenCaptured)
                    }
                }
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
        .alert(biometricNoticeTitle, isPresented: biometricNoticeBinding) {
            Button("Open Settings") {
                app.lock.acknowledgeBiometricEnrolmentNotice()
                app.sheet = .settings
            }
            Button("OK", role: .cancel) {
                app.lock.acknowledgeBiometricEnrolmentNotice()
            }
        } message: {
            Text(biometricNoticeMessage)
        }
        // Face-down / shake panic: runs only while unlocked, in front, with a trigger on. Locks via lockNow().
        .sanctumPanicMonitor()
    }

    // MARK: Face ID turned off (CK-2)

    /// Shown once, in the real vault only, after Face ID / Touch ID was switched off because the enrolled faces or
    /// fingers changed. Only the buttons acknowledge it: if a lock dismisses the alert, it comes back next time.
    private var biometricNoticeBinding: Binding<Bool> {
        Binding(
            get: {
                phase == .main && app.lock.session?.slot == .primary && app.lock.biometricEnrolmentNoticePending
            },
            set: { _ in }
        )
    }

    private var biometryName: String { BiometryInfo.name(for: app.lock.biometryType) }

    private var biometricNoticeTitle: String { "\(biometryName) was turned off" }

    private var biometricNoticeMessage: String {
        let enrolled = app.lock.biometryType == .touchID ? "fingerprints" : "faces"
        return "\(biometryName) was turned off because the \(enrolled) enrolled on this iPhone changed. Turn it on again in Settings."
    }

    @ViewBuilder
    private var content: some View {
        switch phase {
        case .splash, .opening:
            SplashView()
        case .onboarding:
            OnboardingView()
        case .locked:
            // The calculator cover when disguise is on, otherwise (or once revealed) the lock screen.
            DisguisedLockScreen()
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
