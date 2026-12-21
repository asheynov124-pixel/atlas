import SwiftUI
import UIKit

/// White ring shutter: solid disc for photos, red disc that morphs into a stop square while recording.
struct CameraShutterButton: View {
    let mode: PrivateCameraModel.Mode
    let isRecording: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            ZStack {
                Circle()
                    .strokeBorder(Color.white, lineWidth: 4)
                    .frame(width: 78, height: 78)
                switch mode {
                case .photo:
                    Circle()
                        .fill(Color.white)
                        .frame(width: 64, height: 64)
                case .video:
                    RoundedRectangle(cornerRadius: isRecording ? 8 : 32, style: .continuous)
                        .fill(Theme.danger)
                        .frame(width: isRecording ? 30 : 64, height: isRecording ? 30 : 64)
                }
            }
            .animation(Theme.snappy, value: isRecording)
            .animation(Theme.snappy, value: mode)
        }
        .buttonStyle(ShutterPressStyle())
        .accessibilityLabel(mode == .photo ? "Take photo" : (isRecording ? "Stop recording" : "Start recording"))
        .accessibilityIdentifier("camera.shutter")
    }
}

private struct ShutterPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.92 : 1)
            .animation(Theme.snappy, value: configuration.isPressed)
    }
}

/// "PHOTO  VIDEO" switcher.
struct CameraModePicker: View {
    let selection: PrivateCameraModel.Mode
    let isEnabled: Bool
    let onSelect: (PrivateCameraModel.Mode) -> Void

    var body: some View {
        HStack(spacing: 28) {
            ForEach(PrivateCameraModel.Mode.allCases) { mode in
                Button {
                    onSelect(mode)
                } label: {
                    Text(mode.title)
                        .font(SanctumFont.eyebrow(13))
                        .foregroundStyle(mode == selection ? Theme.accent : Theme.textSecondary)
                        .frame(minWidth: 44, minHeight: 44)
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(mode == selection ? .isSelected : [])
            }
        }
        .disabled(!isEnabled)
        .opacity(isEnabled ? 1 : 0.4)
    }
}

/// 0.5× / 1× / 2× lens pills.
struct CameraZoomPills: View {
    let options: [Double]
    let selection: Double
    let onSelect: (Double) -> Void

    var body: some View {
        HStack(spacing: 8) {
            ForEach(options, id: \.self) { option in
                let isSelected = option == selection
                Button {
                    onSelect(option)
                } label: {
                    Text(label(for: option, selected: isSelected))
                        .font(.system(size: 13, weight: .semibold).monospacedDigit())
                        .foregroundStyle(isSelected ? Theme.accent : Color.white)
                        .frame(width: isSelected ? 44 : 36, height: isSelected ? 44 : 36)
                        .background(Circle().fill(Color.black.opacity(0.5)))
                        .frame(width: 44, height: 44)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Zoom \(label(for: option, selected: true))")
            }
        }
        .padding(4)
        .background(Capsule().fill(Color.black.opacity(0.25)))
        .animation(Theme.snappy, value: selection)
    }

    private func label(for option: Double, selected: Bool) -> String {
        let number = option < 1 ? ".5" : String(format: "%g", option)
        return selected ? "\(number)×" : number
    }
}

/// Rounded corner tile with the last capture; shows a spinner while it is being encrypted.
struct CameraLastShotTile: View {
    let image: UIImage?
    let isSaving: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            ZStack {
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .fill(Theme.surfaceRaised)
                if let image {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                }
                if isSaving {
                    Color.black.opacity(0.35)
                    ProgressView().tint(.white)
                }
            }
            .frame(width: 52, height: 52)
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .strokeBorder(Color.white.opacity(0.25), lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
        .disabled(image == nil)
        .accessibilityLabel("Last shot")
        .accessibilityIdentifier("camera.lastShot")
    }
}

/// Shown when camera access is off.
struct CameraAccessDeniedView: View {
    let onClose: () -> Void
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(spacing: 18) {
            Spacer()
            Image(systemName: "camera.fill")
                .font(.system(size: 40, weight: .light))
                .foregroundStyle(Theme.accent)
            Text("Camera access is off")
                .font(SanctumFont.display(28))
                .foregroundStyle(Theme.textPrimary)
            Text("The private camera saves straight into your encrypted vault, never to your camera roll. Turn on Camera for Sanctum in Settings to use it.")
                .font(SanctumFont.body(16))
                .foregroundStyle(Theme.textSecondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            Spacer()
            Button {
                Haptics.tap()
                if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
            } label: {
                Text("Open Settings").frame(maxWidth: .infinity)
            }
            .buttonStyle(SanctumButtonStyle(kind: .primary))
            Button(action: onClose) {
                Text("Not Now").frame(maxWidth: .infinity)
            }
            .buttonStyle(SanctumButtonStyle(kind: .secondary))
        }
        .padding(Theme.gutter)
    }
}
