import AVFoundation
import UIKit

enum PrivateCaptureError: LocalizedError {
    case cameraUnavailable
    case configurationFailed
    case captureFailed

    var errorDescription: String? {
        switch self {
        case .cameraUnavailable: return "No camera is available."
        case .configurationFailed: return "The camera couldn't be set up."
        case .captureFailed: return "The capture didn't finish."
        }
    }
}

struct PrivateCaptureDeviceInfo: Sendable {
    var deviceID: String
    /// Display zoom levels, e.g. [0.5, 1, 2].
    var zoomOptions: [Double]
    var hasFlash: Bool
    var hasTorch: Bool
}

struct PrivateCapturedPhoto: Sendable {
    var data: Data
    var uti: String
}

/// Owns the AVCaptureSession. Every session, device and output call happens on `queue`, so the
/// blocking `startRunning()` / configuration work never touches the main thread.
/// Nothing captured here is written to the photo library: photos arrive as in-memory HEIC data,
/// videos as files in `tmp/sanctum-import/`.
final class PrivateCaptureEngine: NSObject, @unchecked Sendable {
    let session = AVCaptureSession()

    private let queue = DispatchQueue(label: "app.sanctum.camera.session", qos: .userInitiated)
    private let photoOutput = AVCapturePhotoOutput()
    private let movieOutput = AVCaptureMovieFileOutput()

    // Touched only on `queue`.
    private var videoInput: AVCaptureDeviceInput?
    private var audioInput: AVCaptureDeviceInput?
    private var rotationCoordinator: AVCaptureDevice.RotationCoordinator?
    private var baseZoomFactor: CGFloat = 1
    private var photoProcessors: [Int64: PrivatePhotoCaptureProcessor] = [:]
    private var movieCompletion: (@Sendable (Result<URL, Error>) -> Void)?

    // MARK: Session

    func configure(
        position: AVCaptureDevice.Position,
        recordsVideo: Bool,
        includesAudio: Bool
    ) async throws -> PrivateCaptureDeviceInfo {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<PrivateCaptureDeviceInfo, Error>) in
            queue.async {
                do {
                    let info = try self.applyConfiguration(
                        position: position,
                        recordsVideo: recordsVideo,
                        includesAudio: includesAudio
                    )
                    continuation.resume(returning: info)
                } catch {
                    continuation.resume(throwing: error)
                }
            }
        }
    }

    func startRunning() {
        queue.async {
            if !self.session.isRunning { self.session.startRunning() }
        }
    }

    func stopRunning() {
        queue.async {
            if self.movieOutput.isRecording { self.movieOutput.stopRecording() }
            if self.session.isRunning { self.session.stopRunning() }
        }
    }

    // MARK: Controls

    /// `displayFactor` is what the user sees (0.5, 1, 2), relative to the main wide lens.
    func setZoom(displayFactor: Double) {
        queue.async {
            guard let device = self.videoInput?.device else { return }
            let target = CGFloat(displayFactor) * self.baseZoomFactor
            let clamped = min(max(target, device.minAvailableVideoZoomFactor), device.maxAvailableVideoZoomFactor)
            do {
                try device.lockForConfiguration()
                device.ramp(toVideoZoomFactor: clamped, withRate: 8)
                device.unlockForConfiguration()
            } catch {
                // Zoom is cosmetic; keep the current factor.
            }
        }
    }

    /// `devicePoint` is in capture-device coordinates (0...1), from the preview layer.
    func focus(at devicePoint: CGPoint) {
        queue.async {
            guard let device = self.videoInput?.device else { return }
            do {
                try device.lockForConfiguration()
                if device.isFocusPointOfInterestSupported, device.isFocusModeSupported(.autoFocus) {
                    device.focusPointOfInterest = devicePoint
                    device.focusMode = .autoFocus
                }
                if device.isExposurePointOfInterestSupported, device.isExposureModeSupported(.autoExpose) {
                    device.exposurePointOfInterest = devicePoint
                    device.exposureMode = .autoExpose
                }
                device.isSubjectAreaChangeMonitoringEnabled = true
                device.unlockForConfiguration()
            } catch {
                // Focus is best-effort.
            }
        }
    }

    // MARK: Photo

    func capturePhoto(
        flashOn: Bool,
        completion: @escaping @Sendable (Result<PrivateCapturedPhoto, Error>) -> Void
    ) {
        queue.async {
            guard self.session.outputs.contains(self.photoOutput) else {
                completion(.failure(PrivateCaptureError.configurationFailed))
                return
            }
            let isHEVC = self.photoOutput.availablePhotoCodecTypes.contains(.hevc)
            let settings = isHEVC
                ? AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.hevc])
                : AVCapturePhotoSettings()
            let flash: AVCaptureDevice.FlashMode = flashOn ? .on : .off
            if self.photoOutput.supportedFlashModes.contains(flash) {
                settings.flashMode = flash
            }
            settings.photoQualityPrioritization = .balanced
            self.applyCaptureRotation(to: self.photoOutput.connection(with: .video))

            let uniqueID = settings.uniqueID
            let processor = PrivatePhotoCaptureProcessor(
                uti: isHEVC ? "public.heic" : "public.jpeg",
                completion: completion,
                // Strong capture is fine: the engine drops the processor (and this closure) right here.
                onFinished: {
                    self.queue.async { self.photoProcessors[uniqueID] = nil }
                }
            )
            self.photoProcessors[uniqueID] = processor
            self.photoOutput.capturePhoto(with: settings, delegate: processor)
        }
    }

    // MARK: Video

    func startRecording(torchOn: Bool, completion: @escaping @Sendable (Result<URL, Error>) -> Void) {
        queue.async {
            guard self.session.outputs.contains(self.movieOutput), !self.movieOutput.isRecording else {
                completion(.failure(PrivateCaptureError.configurationFailed))
                return
            }
            if let connection = self.movieOutput.connection(with: .video) {
                self.applyCaptureRotation(to: connection)
                if connection.isVideoStabilizationSupported {
                    connection.preferredVideoStabilizationMode = .auto
                }
            }
            if torchOn { self.setTorch(true) }
            self.movieCompletion = completion
            let url = ImportTempStorage.newFileURL(pathExtension: "mov")
            self.movieOutput.startRecording(to: url, recordingDelegate: self)
        }
    }

    func stopRecording() {
        queue.async {
            if self.movieOutput.isRecording { self.movieOutput.stopRecording() }
        }
    }

    // MARK: Private (queue only)

    private func applyConfiguration(
        position: AVCaptureDevice.Position,
        recordsVideo: Bool,
        includesAudio: Bool
    ) throws -> PrivateCaptureDeviceInfo {
        guard let device = Self.bestCamera(for: position) else {
            throw PrivateCaptureError.cameraUnavailable
        }
        try configureSession(device: device, recordsVideo: recordsVideo, includesAudio: includesAudio)

        // Virtual multi-lens cameras start at the ultra wide (factor 1); "1×" is the first switch-over.
        let hasUltraWide = device.constituentDevices.contains { $0.deviceType == .builtInUltraWideCamera }
        let base: CGFloat = hasUltraWide
            ? CGFloat(device.virtualDeviceSwitchOverVideoZoomFactors.first?.doubleValue ?? 2)
            : 1
        baseZoomFactor = base
        do {
            try device.lockForConfiguration()
            device.videoZoomFactor = min(max(base, device.minAvailableVideoZoomFactor), device.maxAvailableVideoZoomFactor)
            device.unlockForConfiguration()
        } catch {
            // Leave the default zoom.
        }

        rotationCoordinator = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: nil)

        var zoomOptions: [Double] = []
        if hasUltraWide { zoomOptions.append(0.5) }
        zoomOptions.append(1)
        if device.maxAvailableVideoZoomFactor >= base * 2 { zoomOptions.append(2) }

        return PrivateCaptureDeviceInfo(
            deviceID: device.uniqueID,
            zoomOptions: zoomOptions,
            hasFlash: device.hasFlash,
            hasTorch: device.hasTorch
        )
    }

    private func configureSession(device: AVCaptureDevice, recordsVideo: Bool, includesAudio: Bool) throws {
        session.beginConfiguration()
        defer { session.commitConfiguration() }

        let preset: AVCaptureSession.Preset = recordsVideo ? .high : .photo
        if session.canSetSessionPreset(preset) {
            session.sessionPreset = preset
        }

        if videoInput?.device.uniqueID != device.uniqueID {
            if let current = videoInput {
                session.removeInput(current)
                videoInput = nil
            }
            let input = try AVCaptureDeviceInput(device: device)
            guard session.canAddInput(input) else { throw PrivateCaptureError.configurationFailed }
            session.addInput(input)
            videoInput = input
        }

        if recordsVideo && includesAudio {
            if audioInput == nil,
               let microphone = AVCaptureDevice.default(for: .audio),
               let input = try? AVCaptureDeviceInput(device: microphone),
               session.canAddInput(input) {
                session.addInput(input)
                audioInput = input
            }
        } else if let input = audioInput {
            session.removeInput(input)
            audioInput = nil
        }

        if !session.outputs.contains(photoOutput) {
            guard session.canAddOutput(photoOutput) else { throw PrivateCaptureError.configurationFailed }
            session.addOutput(photoOutput)
            photoOutput.maxPhotoQualityPrioritization = .quality
        }

        if recordsVideo {
            if !session.outputs.contains(movieOutput), session.canAddOutput(movieOutput) {
                session.addOutput(movieOutput)
            }
        } else if session.outputs.contains(movieOutput) {
            session.removeOutput(movieOutput)
        }
    }

    private func applyCaptureRotation(to connection: AVCaptureConnection?) {
        guard let connection, let coordinator = rotationCoordinator else { return }
        let angle = coordinator.videoRotationAngleForHorizonLevelCapture
        if connection.isVideoRotationAngleSupported(angle) {
            connection.videoRotationAngle = angle
        }
    }

    private func setTorch(_ on: Bool) {
        guard let device = videoInput?.device, device.hasTorch else { return }
        let mode: AVCaptureDevice.TorchMode = on ? .on : .off
        guard device.isTorchModeSupported(mode), device.torchMode != mode else { return }
        do {
            try device.lockForConfiguration()
            device.torchMode = mode
            device.unlockForConfiguration()
        } catch {
            // Torch is optional.
        }
    }

    private static func bestCamera(for position: AVCaptureDevice.Position) -> AVCaptureDevice? {
        let types: [AVCaptureDevice.DeviceType] = position == .front
            ? [.builtInTrueDepthCamera, .builtInWideAngleCamera]
            : [.builtInTripleCamera, .builtInDualWideCamera, .builtInDualCamera, .builtInWideAngleCamera]
        let discovery = AVCaptureDevice.DiscoverySession(deviceTypes: types, mediaType: .video, position: position)
        for type in types {
            if let device = discovery.devices.first(where: { $0.deviceType == type }) { return device }
        }
        return discovery.devices.first
    }
}

extension PrivateCaptureEngine: AVCaptureFileOutputRecordingDelegate {
    func fileOutput(
        _ output: AVCaptureFileOutput,
        didFinishRecordingTo outputFileURL: URL,
        from connections: [AVCaptureConnection],
        error: Error?
    ) {
        // A recording can end with an error (e.g. interrupted) and still have produced a usable file.
        let nsError = error as NSError?
        let succeeded = nsError.map { ($0.userInfo[AVErrorRecordingSuccessfullyFinishedKey] as? Bool) ?? false } ?? true
        queue.async {
            self.setTorch(false)
            let completion = self.movieCompletion
            self.movieCompletion = nil
            if succeeded {
                completion?(.success(outputFileURL))
            } else {
                ImportTempStorage.remove(outputFileURL)
                completion?(.failure(error ?? PrivateCaptureError.captureFailed))
            }
        }
    }
}

/// One delegate per photo request, kept alive by the engine until capture finishes.
final class PrivatePhotoCaptureProcessor: NSObject, AVCapturePhotoCaptureDelegate, @unchecked Sendable {
    private let uti: String
    private let completion: @Sendable (Result<PrivateCapturedPhoto, Error>) -> Void
    private let onFinished: @Sendable () -> Void
    /// Delegate callbacks for one request arrive serially.
    private var hasDelivered = false

    init(
        uti: String,
        completion: @escaping @Sendable (Result<PrivateCapturedPhoto, Error>) -> Void,
        onFinished: @escaping @Sendable () -> Void
    ) {
        self.uti = uti
        self.completion = completion
        self.onFinished = onFinished
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        guard !hasDelivered else { return }
        hasDelivered = true
        if let error {
            completion(.failure(error))
        } else if let data = photo.fileDataRepresentation() {
            completion(.success(PrivateCapturedPhoto(data: data, uti: uti)))
        } else {
            completion(.failure(PrivateCaptureError.captureFailed))
        }
    }

    func photoOutput(
        _ output: AVCapturePhotoOutput,
        didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings,
        error: Error?
    ) {
        if !hasDelivered {
            hasDelivered = true
            completion(.failure(error ?? PrivateCaptureError.captureFailed))
        }
        onFinished()
    }
}
