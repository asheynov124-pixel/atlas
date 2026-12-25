// Off-main work for one shared item: copy the host's file representation into the
// scratch folder, work out kind / date / name, seal it to the vault's inbox public key (SNX1, see
// docs/HARBOR_PROTOCOL.md) and write "<uuid>.snx" atomically into the App Group inbox.
// The plaintext copy lives in the App Group's scratch folder (`ShareScratch`) and is deleted right after; the app
// wipes that folder too, in case the extension is killed first.

import Foundation
import UniformTypeIdentifiers
import ImageIO
import AVFoundation
import os

/// One attachment from the share sheet, classified before anything is loaded.
struct ShareJob {
    let provider: NSItemProvider
    let choice: ShareItemChoice?
    /// A part of the original the provider offers beside `choice`.
    let leftOut: ShareLeftOut?
    let suggestedName: String?
}

enum ShareOutcome: Equatable, Sendable {
    case sealed(kind: String, leftOut: ShareLeftOut?)
    case tooLarge
    case unsupported
    /// A photo, video or recording by name that iOS can't open. Not sealed: the vault couldn't show it either.
    case unreadable
    case failed
}

private enum ShareSealError: Error {
    case noFile
    case tooLarge
}

/// A plaintext copy the extension owns until it is sealed.
private struct LoadedFile: Sendable {
    let url: URL
    let originalName: String
    let fileDate: Date?
    let byteSize: Int64
}

/// Tells the provider's callback, which runs outside the task, that the task was cancelled.
private final class ShareCancellation: @unchecked Sendable {
    private let lock = NSLock()
    private var cancelled = false

    var isCancelled: Bool {
        lock.lock()
        defer { lock.unlock() }
        return cancelled
    }

    func cancel() {
        lock.lock()
        cancelled = true
        lock.unlock()
    }
}

enum ShareSealer {
    private static let logger = Logger(subsystem: "app.sanctum.share", category: "seal")

    /// A fresh folder for this run's plaintext copies.
    static func makeScratchDirectory() throws -> URL {
        guard let root = AppGroup.shareScratchDirectory else { throw ShareSealError.noFile }
        return try ShareScratch.makeRunDirectory(in: root)
    }

    /// Removes every plaintext copy, including ones left by an earlier run that was killed.
    static func removeAllScratch() {
        if let root = AppGroup.shareScratchDirectory { ShareScratch.wipe(root) }
        // Where versions before the App Group scratch folder kept their copies.
        ShareScratch.wipe(FileManager.default.temporaryDirectory.appendingPathComponent("sanctum-share", isDirectory: true))
    }

    /// Loads, seals and writes one item. Never throws: every failure becomes an outcome.
    static func process(_ job: ShareJob, recipientPublicKey: Data, inbox: URL, scratch: URL) async -> ShareOutcome {
        guard let choice = job.choice else { return .unsupported }
        let sizeLimit = choice.kind == "video" ? ShareLimits.videoMaxBytes : ShareLimits.formatMaxBytes

        let loaded: LoadedFile
        do {
            loaded = try await loadCopy(from: job.provider, typeIdentifier: choice.typeIdentifier,
                                        maxBytes: sizeLimit, into: scratch)
        } catch ShareSealError.tooLarge {
            return .tooLarge
        } catch {
            logger.error("Could not load a shared item (\(String(describing: type(of: error)), privacy: .public))")
            return .failed
        }
        defer { try? FileManager.default.removeItem(at: loaded.url.deletingLastPathComponent()) }

        // Kind and UTI.
        let kind: String
        let uti: String
        if let known = choice.kind {
            kind = known
            uti = choice.typeIdentifier
        } else if let resolved = ShareItemClassifier.classify(fileExtension: loaded.url.pathExtension) {
            kind = resolved.kind
            uti = resolved.uti
        } else {
            return .unsupported
        }

        if ShareItemClassifier.verdict(kind: kind, byteSize: loaded.byteSize,
                                       availableMemory: Int(os_proc_available_memory())) == .tooLarge {
            return .tooLarge
        }

        guard await canOpen(loaded.url, kind: kind) else { return .unreadable }
        let captured = await captureDate(of: loaded.url, kind: kind)
        let header = InboxHeader(
            kind: kind,
            uti: uti,
            source: "files",
            createdAt: captured ?? loaded.fileDate ?? Date(),
            filename: ShareItemClassifier.filename(suggestedName: job.suggestedName,
                                                   loadedName: loaded.originalName, uti: uti)
        )

        guard !Task.isCancelled else { return .failed }

        let leftOut = job.leftOut ?? (kind == "photo" && isLivePhotoStill(loaded.url) ? .motion : nil)
        do {
            // Detached so the heavy synchronous work never lands on the main actor, whatever the
            // target's default isolation settings are.
            let fileURL = loaded.url
            try await Task.detached(priority: .userInitiated) {
                try ShareSealer.sealAndWrite(fileAt: fileURL, header: header, recipientPublicKey: recipientPublicKey, inbox: inbox)
            }.value
            return .sealed(kind: kind, leftOut: leftOut)
        } catch {
            logger.error("Could not seal a shared item (\(String(describing: type(of: error)), privacy: .public))")
            return .failed
        }
    }

    // MARK: Loading

    /// Copies the host's file representation inside the completion handler (the system deletes
    /// its file as soon as the handler returns). Refuses files above `maxBytes` before copying.
    private static func loadCopy(from provider: NSItemProvider, typeIdentifier: String,
                                 maxBytes: Int64, into scratch: URL) async throws -> LoadedFile {
        let cancellation = ShareCancellation()
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<LoadedFile, Error>) in
                _ = provider.loadFileRepresentation(forTypeIdentifier: typeIdentifier) { url, error in
                    guard let url else {
                        continuation.resume(throwing: error ?? (ShareSealError.noFile as Error))
                        return
                    }
                    let values = try? url.resourceValues(forKeys: [.fileSizeKey, .creationDateKey, .contentModificationDateKey])
                    let byteSize = Int64(values?.fileSize ?? 0)
                    if byteSize > maxBytes {
                        continuation.resume(throwing: ShareSealError.tooLarge)
                        return
                    }
                    do {
                        // `ShareModel.cancel` has already emptied the scratch folder, so a cancelled load must not
                        // leave a copy behind it.
                        if cancellation.isCancelled { throw CancellationError() }
                        let name = url.lastPathComponent
                        let target = try ShareScratch.copy(url, named: name, into: scratch)
                        if cancellation.isCancelled {
                            try? FileManager.default.removeItem(at: target.deletingLastPathComponent())
                            throw CancellationError()
                        }
                        let copiedSize = (try? target.resourceValues(forKeys: [.fileSizeKey]))?.fileSize
                        continuation.resume(returning: LoadedFile(
                            url: target,
                            originalName: name,
                            fileDate: values?.creationDate ?? values?.contentModificationDate,
                            byteSize: copiedSize.map { Int64($0) } ?? byteSize
                        ))
                    } catch {
                        continuation.resume(throwing: error)
                    }
                }
            }
        } onCancel: {
            cancellation.cancel()
        }
    }

    // MARK: Checks

    /// The first things the vault asks of a file when it imports it: ImageIO lists a picture, or AVFoundation reads a
    /// duration. Nothing is decoded, so it stays inside the extension's memory limit.
    private static func canOpen(_ url: URL, kind: String) async -> Bool {
        switch kind {
        case "photo", "gif":
            let options = [kCGImageSourceShouldCache as String: false] as CFDictionary
            guard let source = CGImageSourceCreateWithURL(url as CFURL, options) else { return false }
            return CGImageSourceGetCount(source) > 0
        default:
            return (try? await AVURLAsset(url: url).load(.duration)) != nil
        }
    }

    /// The camera marks a Live Photo's still with an identifier shared with its motion (Apple maker note 17). Photos
    /// may hand over just that still, without naming the Live Photo type.
    private static func isLivePhotoStill(_ url: URL) -> Bool {
        let options = [kCGImageSourceShouldCache as String: false] as CFDictionary
        guard let source = CGImageSourceCreateWithURL(url as CFURL, options),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, options) as? [String: Any],
              let maker = properties[kCGImagePropertyMakerAppleDictionary as String] as? [String: Any] else { return false }
        return maker["17"] != nil
    }

    // MARK: Capture date

    /// EXIF DateTimeOriginal for images, the movie's creation date for videos.
    private static func captureDate(of url: URL, kind: String) async -> Date? {
        switch kind {
        case "photo", "gif":
            return exifDate(of: url)
        case "video":
            let asset = AVURLAsset(url: url)
            guard let item = try? await asset.load(.creationDate) else { return nil }
            return try? await item.load(.dateValue)
        default:
            return nil
        }
    }

    private static func exifDate(of url: URL) -> Date? {
        let options = [kCGImageSourceShouldCache as String: false] as CFDictionary
        guard let source = CGImageSourceCreateWithURL(url as CFURL, options),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, options) as? [String: Any],
              let exif = properties[kCGImagePropertyExifDictionary as String] as? [String: Any],
              let original = exif[kCGImagePropertyExifDateTimeOriginal as String] as? String else { return nil }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        if let offset = exif[kCGImagePropertyExifOffsetTimeOriginal as String] as? String, !offset.isEmpty {
            formatter.dateFormat = "yyyy:MM:dd HH:mm:ssxxx"
            if let date = formatter.date(from: original + offset) { return date }
        }
        formatter.dateFormat = "yyyy:MM:dd HH:mm:ss"
        formatter.timeZone = TimeZone.current
        return formatter.date(from: original)
    }

    // MARK: Sealing

    /// Reads the copy memory-mapped, seals it and writes the result atomically. Runs inside an
    /// autorelease pool so each item's buffers are gone before the next one starts.
    private static func sealAndWrite(fileAt url: URL, header: InboxHeader,
                                     recipientPublicKey: Data, inbox: URL) throws {
        try autoreleasepool {
            let payload = try Data(contentsOf: url, options: .alwaysMapped)
            let sealed = try InboxSeal.seal(payload: payload, header: header, recipientPublicKey: recipientPublicKey)
            let destination = inbox.appendingPathComponent("\(UUID().uuidString.lowercased()).snx", isDirectory: false)
            try sealed.write(to: destination, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        }
    }
}
