import Foundation
import UniformTypeIdentifiers

/// Fallback for picker results without a usable PHAsset (no library access): copies the best file
/// representation the item provider offers into the import temp area.
enum ItemProviderFileLoader {
    static func load(
        _ provider: NSItemProvider,
        progress: @escaping ImportProgressHandler
    ) async throws -> ImportPreparedFile {
        // Registered types are ordered from highest to lowest fidelity.
        let types = provider.registeredTypeIdentifiers.compactMap { UTType($0) }
        guard let type = types.first(where: { $0.conforms(to: .movie) })
                ?? types.first(where: { $0.conforms(to: .gif) })
                ?? types.first(where: { $0.conforms(to: .image) }),
              let kind = ImportMediaClassifier.kind(for: type) else {
            throw SanctumImportError.unsupportedType(provider.suggestedName ?? "This item")
        }

        let ext = type.preferredFilenameExtension ?? "dat"
        let destination = ImportTempStorage.newFileURL(pathExtension: ext)
        do {
            try await copyFileRepresentation(of: provider, type: type, to: destination, progress: progress)
        } catch {
            ImportTempStorage.remove(destination)
            throw error
        }
        progress(1)

        let info = await ImportCaptureInfoReader.read(from: destination, kind: kind)
        let filename = provider.suggestedName.map { "\($0).\(ext)" }
        let metadata = ImportMetadata(
            kind: kind,
            uti: type.identifier,
            source: .photosLibrary,
            createdAt: info.date ?? Date(),
            originalFilename: filename,
            location: info.location
        )
        return ImportPreparedFile(
            fileURL: destination,
            metadata: metadata,
            bytes: ImportTempStorage.fileSize(at: destination),
            displayName: filename ?? (kind == .video ? "A video" : "A photo")
        )
    }

    /// The provider's file only lives for the duration of the callback, so it is copied inside it.
    private static func copyFileRepresentation(
        of provider: NSItemProvider,
        type: UTType,
        to destination: URL,
        progress: @escaping ImportProgressHandler
    ) async throws {
        var observation: NSKeyValueObservation?
        defer { observation?.invalidate() }

        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            let loadProgress = provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, error in
                guard let url else {
                    continuation.resume(throwing: error ?? SanctumImportError.unreadable)
                    return
                }
                do {
                    try FileManager.default.copyItem(at: url, to: destination)
                    continuation.resume()
                } catch {
                    continuation.resume(throwing: error)
                }
            }
            observation = loadProgress.observe(\.fractionCompleted, options: [.new]) { observed, _ in
                progress(observed.fractionCompleted)
            }
        }
    }
}
