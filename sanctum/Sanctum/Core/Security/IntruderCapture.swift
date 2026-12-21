import Foundation
import AVFoundation
import CoreImage
import os

private let intruderLogger = Logger(subsystem: "app.sanctum", category: "intruder")

/// Silent front-camera snapshot after wrong PINs, sealed to the slot's public key.
enum IntruderCapture {
    /// Does nothing unless camera access is already authorised: never prompts from the lock screen.
    static func captureIfAllowed(publicKey: Data, into directory: URL) async {
        guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else { return }
        guard let jpeg = await IntruderCameraSnapshot.take() else { return }
        do {
            let now = Date()
            let sealed = try IntruderSeal.seal(jpeg: jpeg, date: now, recipientPublicKey: publicKey)
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            let name = "\(Int64(now.timeIntervalSince1970 * 1000))-\(UUID().uuidString).\(IntruderSeal.fileExtension)"
            try SecureFile.write(sealed, to: directory.appendingPathComponent(name))
        } catch {
            intruderLogger.error("Could not store break-in photo: \(String(describing: error), privacy: .private)")
        }
    }
}

/// Grabs one frame from the front camera through a video data output. Unlike AVCapturePhotoOutput this plays no
/// shutter sound. A few frames are skipped so exposure can settle.
final class IntruderCameraSnapshot: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    private static let warmUpFrames = 12

    private let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "app.sanctum.intruder.session")
    private let videoQueue = DispatchQueue(label: "app.sanctum.intruder.video")
    private let ciContext = CIContext()

    private let lock = NSLock()
    private var continuation: CheckedContinuation<Data?, Never>?   // guarded by `lock`
    private var framesSeen = 0                                       // only touched on `videoQueue`

    static func take(timeout: TimeInterval = 4) async -> Data? {
        let snapshot = IntruderCameraSnapshot()
        guard snapshot.configure() else { return nil }
        return await snapshot.run(timeout: timeout)
    }

    private func configure() -> Bool {
        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front),
              let input = try? AVCaptureDeviceInput(device: device) else { return false }

        session.beginConfiguration()
        defer { session.commitConfiguration() }
        if session.canSetSessionPreset(.hd1280x720) { session.sessionPreset = .hd1280x720 }
        guard session.canAddInput(input) else { return false }
        session.addInput(input)

        let output = AVCaptureVideoDataOutput()
        output.alwaysDiscardsLateVideoFrames = true
        output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
        output.setSampleBufferDelegate(self, queue: videoQueue)
        guard session.canAddOutput(output) else { return false }
        session.addOutput(output)

        if let connection = output.connection(with: .video), connection.isVideoRotationAngleSupported(90) {
            connection.videoRotationAngle = 90   // portrait
        }
        return true
    }

    private func run(timeout: TimeInterval) async -> Data? {
        await withCheckedContinuation { (continuation: CheckedContinuation<Data?, Never>) in
            lock.withLock { self.continuation = continuation }
            sessionQueue.async { self.session.startRunning() }
            sessionQueue.asyncAfter(deadline: .now() + timeout) { self.finish(with: nil) }
        }
    }

    /// Resumes the waiting caller exactly once, then stops the camera.
    private func finish(with jpeg: Data?) {
        let pending: CheckedContinuation<Data?, Never>? = lock.withLock {
            let current = continuation
            continuation = nil
            return current
        }
        guard let pending else { return }
        pending.resume(returning: jpeg)
        sessionQueue.async { self.session.stopRunning() }
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer,
                       from connection: AVCaptureConnection) {
        framesSeen += 1
        guard framesSeen >= Self.warmUpFrames,
              lock.withLock({ continuation != nil }),
              let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        let image = CIImage(cvPixelBuffer: pixelBuffer)
        let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
        guard let jpeg = ciContext.jpegRepresentation(of: image, colorSpace: colorSpace, options: [:]) else { return }
        finish(with: jpeg)
    }
}
