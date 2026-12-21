import SwiftUI
import UIKit
import AVFoundation
import ImageIO
import UniformTypeIdentifiers

/// State and actions for the private camera. Captures go straight into the vault through
/// `VaultStore.add` with source `.camera`; the photo library is never touched.
@MainActor
@Observable
final class PrivateCameraModel {
    enum Mode: String, CaseIterable, Identifiable {
        case photo, video
        var id: String { rawValue }
        var title: String { self == .photo ? "PHOTO" : "VIDEO" }
    }

    enum Access {
        case unknown, granted, denied
    }

    private(set) var access: Access = .unknown
    private(set) var mode: Mode = .photo
    private(set) var position: AVCaptureDevice.Position = .back
    private(set) var isFlashOn = false
    /// Flash for photos, torch for video.
    private(set) var hasFlash = false
    private(set) var zoomOptions: [Double] = [1]
    private(set) var zoom: Double = 1
    private(set) var isRecording = false
    private(set) var recordingStartedAt: Date?
    private(set) var isReconfiguring = false
    private(set) var deviceID: String?
    private(set) var pendingSaves = 0
    private(set) var lastThumbnail: UIImage?
    private(set) var lastItemID: UUID?
    /// Bumped on every shutter press in photo mode; drives the white flash.
    private(set) var shutterCount = 0
    var message: String?

    let engine = PrivateCaptureEngine()
    @ObservationIgnored private weak var store: VaultStore?
    @ObservationIgnored private var hasStarted = false

    // MARK: Lifecycle

    func start(store: VaultStore) async {
        self.store = store
        guard !hasStarted else { return }
        hasStarted = true
        access = await Self.requestCameraAccess()
        guard access == .granted else { return }
        await reconfigure()
        engine.startRunning()
    }

    func stop() {
        if isRecording { engine.stopRecording() }
        engine.stopRunning()
        hasStarted = false
    }

    // MARK: Controls

    func setMode(_ newMode: Mode) async {
        guard newMode != mode, !isRecording, !isReconfiguring else { return }
        Haptics.tap()
        mode = newMode
        await reconfigure()
    }

    func flip() async {
        guard !isRecording, !isReconfiguring else { return }
        Haptics.tap()
        position = position == .back ? .front : .back
        await reconfigure()
    }

    func setZoom(_ option: Double) {
        guard option != zoom else { return }
        Haptics.tap()
        zoom = option
        engine.setZoom(displayFactor: option)
    }

    func toggleFlash() {
        guard hasFlash else { return }
        Haptics.tap()
        isFlashOn.toggle()
    }

    func focus(at devicePoint: CGPoint) {
        engine.focus(at: devicePoint)
    }

    func shutter() {
        guard access == .granted, !isReconfiguring else { return }
        switch mode {
        case .photo:
            Haptics.tap()
            shutterCount += 1
            engine.capturePhoto(flashOn: isFlashOn) { result in
                Task { @MainActor in self.handlePhoto(result) }
            }
        case .video:
            Haptics.tap()
            if isRecording {
                engine.stopRecording()
            } else {
                isRecording = true
                recordingStartedAt = Date()
                engine.startRecording(torchOn: isFlashOn) { result in
                    Task { @MainActor in self.handleMovie(result) }
                }
            }
        }
    }

    // MARK: Configuration

    private func reconfigure() async {
        isReconfiguring = true
        defer { isReconfiguring = false }

        var includesAudio = false
        if mode == .video {
            includesAudio = await Self.microphoneAllowed()
        }
        do {
            let info = try await engine.configure(
                position: position,
                recordsVideo: mode == .video,
                includesAudio: includesAudio
            )
            deviceID = info.deviceID
            zoomOptions = info.zoomOptions
            zoom = 1
            hasFlash = mode == .video ? info.hasTorch : info.hasFlash
            if !hasFlash { isFlashOn = false }
        } catch {
            message = "The camera isn't available right now."
        }
    }

    private static func requestCameraAccess() async -> Access {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            return .granted
        case .notDetermined:
            return await AVCaptureDevice.requestAccess(for: .video) ? .granted : .denied
        default:
            return .denied
        }
    }

    /// Asked the first time the user switches to video. Without it, videos are recorded silent.
    private static func microphoneAllowed() async -> Bool {
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized:
            return true
        case .notDetermined:
            return await AVCaptureDevice.requestAccess(for: .audio)
        default:
            return false
        }
    }

    // MARK: Saving

    private func handlePhoto(_ result: Result<PrivateCapturedPhoto, Error>) {
        switch result {
        case .failure:
            Haptics.error()
            message = "That photo didn't take. Try again."
        case .success(let photo):
            save(photo)
        }
    }

    private func save(_ photo: PrivateCapturedPhoto) {
        guard let store else { return }
        pendingSaves += 1
        Task {
            if let quick = await Self.quickThumbnail(from: photo.data) {
                lastThumbnail = quick
            }
            do {
                let metadata = ImportMetadata(kind: .photo, uti: photo.uti, source: .camera, createdAt: Date())
                let item = try await store.add(data: photo.data, metadata: metadata)
                lastItemID = item.id
                if let thumbnail = await store.thumbnail(for: item.id) {
                    lastThumbnail = thumbnail
                }
            } catch {
                Haptics.error()
                message = "Couldn't secure that photo."
            }
            pendingSaves -= 1
        }
    }

    private func handleMovie(_ result: Result<URL, Error>) {
        isRecording = false
        recordingStartedAt = nil
        switch result {
        case .failure:
            Haptics.error()
            message = "The video couldn't be saved."
        case .success(let url):
            guard let store else {
                ImportTempStorage.remove(url)
                return
            }
            pendingSaves += 1
            Task {
                do {
                    let metadata = ImportMetadata(
                        kind: .video,
                        uti: UTType.quickTimeMovie.identifier,
                        source: .camera,
                        createdAt: Date()
                    )
                    let item = try await store.add(fileAt: url, metadata: metadata)
                    lastItemID = item.id
                    if let thumbnail = await store.thumbnail(for: item.id) {
                        lastThumbnail = thumbnail
                    }
                    Haptics.success()
                } catch {
                    ImportTempStorage.remove(url)
                    Haptics.error()
                    message = "Couldn't secure that video."
                }
                pendingSaves -= 1
            }
        }
    }

    /// A small decoded preview for the corner, made off the main thread while the store encrypts.
    nonisolated private static func quickThumbnail(from data: Data) async -> UIImage? {
        let box = await Task.detached(priority: .userInitiated) {
            ImportUncheckedBox(PrivateCameraModel.makeThumbnail(from: data))
        }.value
        return box.value
    }

    nonisolated private static func makeThumbnail(from data: Data) -> UIImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 240
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        return UIImage(cgImage: image)
    }
}
