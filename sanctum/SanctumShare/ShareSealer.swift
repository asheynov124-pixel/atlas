// Off-main work for one shared item: copy the host's file representation into the extension's
// scratch folder, work out kind / date / name, seal it to the vault's inbox public key (SNX1, see
// docs/HARBOR_PROTOCOL.md) and write "<uuid>.snx" atomically into the App Group inbox.
// The plaintext copy lives only in the extension's own tmp folder and is deleted right after.

import Foundation
import UniformTypeIdentifiers
import ImageIO
import AVFoundation
import os

/// One attachment from the share sheet, classified before anything is loaded.
struct ShareJob {
    let provider: NSItemProvider
    let choice: ShareItemChoice?
    let suggestedName: String?
}

enum ShareOutcome: Equatable, Sendable {
    case sealed(kind: String)
    case tooLarge
    case unsupported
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

enum ShareSealer {
    private static let logger = Logger(subsystem: "app.sanctum.share", category: "seal")

    /// A fresh folder under the extension's own tmp directory for plaintext copies.
    static func makeScratchDirectory() -> URL {
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("sanctum-share", isDirectory: true)
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    /// Removes every plaintext copy, including ones left by an earlier run that was killed.
    static func removeAllScratch() {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("sanctum-share", isDirectory: true)
        try? FileManager.default.removeItem(at: root)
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

        let captured = await captureDate(of: loaded.url, kind: kind)
        let header = InboxHeader(
            kind: kind,
            uti: uti,
            source: "files",
            createdAt: captured ?? loaded.fileDate ?? Date(),
            filename: ShareItemClassifier.filename(suggestedName: job.suggestedName,
                                                   loadedName: loaded.originalName, uti: uti)
        )

        do {
            // Detached so the heavy synchronous work never lands on the main actor, whatever the
            // target's default isolation settings are.
            let fileURL = loaded.url
            try await Task.detached(priority: .userInitiated) {
                try ShareSealer.sealAndWrite(fileAt: fileURL, header: header, recipientPublicKey: recipientPublicKey, inbox: inbox)
            }.value
            return .sealed(kind: kind)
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
                    let folder = scratch.appendingPathComponent(UUID().uuidString, isDirectory: true)
                    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                    let name = url.lastPathComponent
                    let target = folder.appendingPathComponent(name.isEmpty ? "shared-item" : name, isDirectory: false)
                    try FileManager.default.copyItem(at: url, to: target)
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
