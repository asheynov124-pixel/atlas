import SwiftUI
import AVFoundation
import UIKit

/// Live camera preview. Tapping reports the point in both capture-device (0...1) and view coordinates.
struct PrivateCameraPreview: UIViewRepresentable {
    let session: AVCaptureSession
    /// Unique ID of the active camera, used to keep the preview upright as the phone rotates.
    let deviceID: String?
    var onTapToFocus: (_ devicePoint: CGPoint, _ viewPoint: CGPoint) -> Void

    func makeUIView(context: Context) -> PrivateCameraPreviewView {
        let view = PrivateCameraPreviewView()
        view.previewLayer.session = session
        view.previewLayer.videoGravity = .resizeAspectFill
        view.onTapToFocus = onTapToFocus
        view.bindRotation(toDeviceWithID: deviceID)
        return view
    }

    func updateUIView(_ view: PrivateCameraPreviewView, context: Context) {
        view.onTapToFocus = onTapToFocus
        view.bindRotation(toDeviceWithID: deviceID)
    }
}

final class PrivateCameraPreviewView: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }

    // `layerClass` guarantees the type.
    var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }

    var onTapToFocus: ((CGPoint, CGPoint) -> Void)?

    private var rotationCoordinator: AVCaptureDevice.RotationCoordinator?
    private var rotationObservation: NSKeyValueObservation?
    private var boundDeviceID: String?

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .black
        let tap = UITapGestureRecognizer(target: self, action: #selector(handleTap(_:)))
        addGestureRecognizer(tap)
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        backgroundColor = .black
    }

    func bindRotation(toDeviceWithID deviceID: String?) {
        guard deviceID != boundDeviceID else { return }
        boundDeviceID = deviceID
        rotationObservation?.invalidate()
        rotationObservation = nil
        rotationCoordinator = nil

        guard let deviceID, let device = AVCaptureDevice(uniqueID: deviceID) else { return }
        let coordinator = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: previewLayer)
        rotationCoordinator = coordinator
        applyPreviewAngle(coordinator.videoRotationAngleForHorizonLevelPreview)
        rotationObservation = coordinator.observe(\.videoRotationAngleForHorizonLevelPreview, options: [.new]) { @Sendable [weak self] observed, _ in
            let angle = observed.videoRotationAngleForHorizonLevelPreview
            // A `let` copy: a @Sendable Task may not capture the outer closure's weak binding.
            let view = self
            Task { @MainActor in
                view?.applyPreviewAngle(angle)
            }
        }
    }

    private func applyPreviewAngle(_ angle: CGFloat) {
        guard let connection = previewLayer.connection, connection.isVideoRotationAngleSupported(angle) else { return }
        connection.videoRotationAngle = angle
    }

    @objc private func handleTap(_ recognizer: UITapGestureRecognizer) {
        let viewPoint = recognizer.location(in: self)
        let devicePoint = previewLayer.captureDevicePointConverted(fromLayerPoint: viewPoint)
        onTapToFocus?(devicePoint, viewPoint)
    }
}
