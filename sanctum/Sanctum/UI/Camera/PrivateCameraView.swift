import SwiftUI
import UIKit
import AVFoundation

/// Entry point for `AppSheet.camera`: a full-screen camera whose photos and videos are encrypted
/// straight into the vault. Camera and microphone permission are requested only here.
struct PrivateCameraView: View {
    @Environment(AppModel.self) private var app
    @State private var camera = PrivateCameraModel()
    @State private var flashOpacity: Double = 0
    @State private var focusPoint: CGPoint?

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            switch camera.access {
            case .unknown:
                ProgressView().tint(Theme.accent)
            case .denied:
                CameraAccessDeniedView(onClose: close)
            case .granted:
                cameraInterface
            }
        }
        .preferredColorScheme(.dark)
        .statusBarHidden(true)
        .task {
            guard let store = app.store else { return }
            await camera.start(store: store)
        }
        .onDisappear { camera.stop() }
        .onChange(of: camera.shutterCount) { _, _ in
            flashShutter()
        }
        .onChange(of: camera.message) { _, newValue in
            guard let newValue else { return }
            Task {
                try? await Task.sleep(for: .seconds(2.5))
                if camera.message == newValue {
                    withAnimation(Theme.spring) { camera.message = nil }
                }
            }
        }
    }

    // MARK: Layout

    private var cameraInterface: some View {
        VStack(spacing: 0) {
            topBar
                .padding(.horizontal, Theme.gutter)
                .padding(.top, 8)
            Spacer(minLength: 8)
            preview
            Spacer(minLength: 8)
            bottomControls
                .padding(.horizontal, Theme.gutter)
                .padding(.bottom, 12)
        }
        .overlay(alignment: .top) {
            if let message = camera.message {
                Text(message)
                    .font(SanctumFont.body(14, weight: .medium))
                    .foregroundStyle(Theme.textPrimary)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .sanctumGlass(cornerRadius: 18)
                    .padding(.top, 64)
                    .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
    }

    private var topBar: some View {
        HStack {
            GlassIconButton(systemName: "xmark", label: "Close camera", action: close)
            Spacer()
            if let startedAt = camera.recordingStartedAt {
                RecordingTimer(startedAt: startedAt)
            } else {
                Text("PRIVATE · NEVER IN CAMERA ROLL")
                    .font(SanctumFont.eyebrow(11))
                    .foregroundStyle(Theme.textTertiary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            Spacer()
            if camera.hasFlash {
                GlassIconButton(
                    systemName: camera.isFlashOn ? "bolt.fill" : "bolt.slash.fill",
                    label: camera.isFlashOn ? "Flash on" : "Flash off",
                    action: { camera.toggleFlash() }
                )
            } else {
                Color.clear.frame(width: 44, height: 44)
            }
        }
    }

    private var preview: some View {
        PrivateCameraPreview(session: camera.engine.session, deviceID: camera.deviceID) { devicePoint, viewPoint in
            camera.focus(at: devicePoint)
            showFocusRing(at: viewPoint)
        }
        .aspectRatio(camera.mode == .photo ? 3.0 / 4.0 : 9.0 / 16.0, contentMode: .fit)
        .overlay {
            if let focusPoint {
                RoundedRectangle(cornerRadius: 6, style: .continuous)
                    .strokeBorder(Theme.accent, lineWidth: 1.5)
                    .frame(width: 74, height: 74)
                    .position(focusPoint)
                    .allowsHitTesting(false)
                    .transition(.scale(scale: 1.3).combined(with: .opacity))
            }
        }
        .overlay {
            Color.white
                .opacity(flashOpacity)
                .allowsHitTesting(false)
        }
        .overlay(alignment: .bottom) {
            if camera.zoomOptions.count > 1 {
                CameraZoomPills(options: camera.zoomOptions, selection: camera.zoom) { option in
                    camera.setZoom(option)
                }
                .padding(.bottom, 14)
            }
        }
        .opacity(camera.isReconfiguring ? 0.35 : 1)
        .animation(Theme.spring, value: camera.mode)
        .animation(Theme.snappy, value: camera.isReconfiguring)
        .accessibilityLabel("Camera preview")
    }

    private var bottomControls: some View {
        VStack(spacing: 14) {
            CameraModePicker(selection: camera.mode, isEnabled: !camera.isRecording) { mode in
                Task { await camera.setMode(mode) }
            }
            HStack {
                CameraLastShotTile(
                    image: camera.lastThumbnail,
                    isSaving: camera.pendingSaves > 0,
                    action: openLastShot
                )
                Spacer()
                CameraShutterButton(mode: camera.mode, isRecording: camera.isRecording) {
                    camera.shutter()
                }
                Spacer()
                GlassIconButton(
                    systemName: "arrow.triangle.2.circlepath",
                    label: camera.position == .back ? "Switch to front camera" : "Switch to back camera",
                    action: { Task { await camera.flip() } }
                )
                .disabled(camera.isRecording)
                .opacity(camera.isRecording ? 0.4 : 1)
            }
        }
    }

    // MARK: Actions

    private func close() {
        camera.stop()
        app.sheet = nil
    }

    /// Opens the vault viewer on the last capture.
    private func openLastShot() {
        guard let itemID = camera.lastItemID, !camera.isRecording else { return }
        Haptics.tap()
        camera.stop()
        app.selectedTab = .library
        app.sheet = nil
        NotificationCenter.default.post(name: Notification.Name("sanctum.openItem"), object: itemID)
    }

    private func flashShutter() {
        flashOpacity = 0.85
        Task {
            try? await Task.sleep(for: .milliseconds(50))
            withAnimation(.easeOut(duration: 0.3)) { flashOpacity = 0 }
        }
    }

    private func showFocusRing(at point: CGPoint) {
        Haptics.tap()
        withAnimation(Theme.snappy) { focusPoint = point }
        Task {
            try? await Task.sleep(for: .seconds(1))
            if focusPoint == point {
                withAnimation(Theme.spring) { focusPoint = nil }
            }
        }
    }
}

/// Red dot + elapsed time while recording.
private struct RecordingTimer: View {
    let startedAt: Date

    var body: some View {
        TimelineView(.periodic(from: startedAt, by: 1)) { context in
            HStack(spacing: 6) {
                Circle()
                    .fill(Theme.danger)
                    .frame(width: 8, height: 8)
                Text(Format.duration(max(0, context.date.timeIntervalSince(startedAt))))
                    .font(SanctumFont.mono(15))
                    .foregroundStyle(Color.white)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(Capsule().fill(Theme.danger.opacity(0.25)))
        }
        .accessibilityLabel("Recording")
    }
}
