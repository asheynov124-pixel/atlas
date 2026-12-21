import Foundation
import PhotosUI
import UniformTypeIdentifiers

/// Per-item import work. Runs off the main actor inside the coordinator's task group;
/// only the final `store.add` hops to the main actor.
enum ImportWorkers {
    static func importPicked(
        _ pick: ImportUncheckedBox<PHPickerResult>,
        store: VaultStore,
        preferUnedited: Bool,
        progress: @escaping ImportProgressHandler
    ) async -> ImportItemOutcome {
        guard !Task.isCancelled else { return .cancelled }
        let result = pick.value
        do {
            let prepared = try await preparePicked(result, preferUnedited: preferUnedited, progress: progress)
            let file = prepared.file
            // Only a full-fidelity export that holds every resource of the asset may lead to deleting it from
            // Photos (DL-3, DL-4). The item-provider fallback has no paired motion, RAW or unedited original.
            let keepReason: String? = prepared.fromLibrary
                ? file.keepInPhotosReason
                : "Sanctum couldn't get the full original from Photos"
            let deletableIdentifier = keepReason == nil ? result.assetIdentifier : nil
            var outcome = await seal(file, assetIdentifier: deletableIdentifier, store: store)
            if outcome.itemID != nil, result.assetIdentifier != nil, let keepReason {
                outcome.keptInPhotosNote = "\(file.displayName): \(keepReason)."
            }
            return outcome
        } catch {
            return .failed(message(for: error, name: result.itemProvider.suggestedName))
        }
    }

    static func importFile(
        _ url: URL,
        albumID: UUID?,
        store: VaultStore,
        progress: @escaping ImportProgressHandler
    ) async -> ImportItemOutcome {
        guard !Task.isCancelled else { return .cancelled }
        do {
            let file = try await prepareFile(url, albumID: albumID, progress: progress)
            return await seal(file, assetIdentifier: nil, store: store)
        } catch {
            return .failed(message(for: error, name: url.lastPathComponent))
        }
    }

    // MARK: - Staging

    /// Library path first (originals, Live Photo pairs); item provider when the asset can't be reached.
    /// `fromLibrary` tells which path produced the file: only the library path is full fidelity.
    private static func preparePicked(
        _ result: PHPickerResult,
        preferUnedited: Bool,
        progress: @escaping ImportProgressHandler
    ) async throws -> (file: ImportPreparedFile, fromLibrary: Bool) {
        var libraryError: Error?
        if let identifier = result.assetIdentifier {
            do {
                if let file = try await PhotoLibraryResourceExporter.export(
                    localIdentifier: identifier,
                    preferUnedited: preferUnedited,
                    progress: progress
                ) {
                    return (file: file, fromLibrary: true)
                }
            } catch {
                libraryError = error
            }
        }
        guard !Task.isCancelled else { throw CancellationError() }
        do {
            let file = try await ItemProviderFileLoader.load(result.itemProvider, progress: progress)
            return (file: file, fromLibrary: false)
        } catch {
            throw libraryError ?? error
        }
    }

    /// Copies a security-scoped Files URL into the temp area.
    private static func prepareFile(
        _ url: URL,
        albumID: UUID?,
        progress: @escaping ImportProgressHandler
    ) async throws -> ImportPreparedFile {
        let isScoped = url.startAccessingSecurityScopedResource()
        defer {
            if isScoped { url.stopAccessingSecurityScopedResource() }
        }

        guard let type = ImportMediaClassifier.type(forFileAt: url),
              let kind = ImportMediaClassifier.kind(for: type) else {
            throw SanctumImportError.unsupportedType(url.lastPathComponent)
        }
        let ext = url.pathExtension.isEmpty ? (type.preferredFilenameExtension ?? "dat") : url.pathExtension
        let destination = ImportTempStorage.newFileURL(pathExtension: ext)
        do {
            try await coordinatedCopy(from: url, to: destination)
        } catch {
            ImportTempStorage.remove(destination)
            throw error
        }
        progress(1)

        let info = await ImportCaptureInfoReader.read(from: destination, kind: kind)
        let fileDate = (try? url.resourceValues(forKeys: [.creationDateKey]))?.creationDate
        let metadata = ImportMetadata(
            kind: kind,
            uti: type.identifier,
            source: .files,
            createdAt: info.date ?? fileDate ?? Date(),
            originalFilename: url.lastPathComponent,
            location: info.location,
            albumIDs: albumID.map { Set([$0]) } ?? Set<UUID>()
        )
        return ImportPreparedFile(
            fileURL: destination,
            metadata: metadata,
            bytes: ImportTempStorage.fileSize(at: destination),
            displayName: url.lastPathComponent
        )
    }

    /// Coordinated read (downloads iCloud Drive files if needed) on a utility thread, so the
    /// cooperative pool is never blocked by file I/O.
    private static func coordinatedCopy(from source: URL, to destination: URL) async throws {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            DispatchQueue.global(qos: .userInitiated).async {
                let coordinator = NSFileCoordinator(filePresenter: nil)
                var coordinationError: NSError?
                var copyError: Error?
                coordinator.coordinate(readingItemAt: source, options: [.withoutChanges], error: &coordinationError) { readURL in
                    do {
                        try FileManager.default.copyItem(at: readURL, to: destination)
                    } catch {
                        copyError = error
                    }
                }
                if let error = (coordinationError as Error?) ?? copyError {
                    continuation.resume(throwing: error)
                } else {
                    continuation.resume()
                }
            }
        }
    }

    // MARK: - Sealing

    private static func seal(
        _ file: ImportPreparedFile,
        assetIdentifier: String?,
        store: VaultStore
    ) async -> ImportItemOutcome {
        guard !Task.isCancelled else {
            file.discard()
            return .cancelled
        }
        do {
            // The store deletes the staged plaintext (and paired video) after sealing.
            let item = try await store.add(fileAt: file.fileURL, metadata: file.metadata)
            return ImportItemOutcome(itemID: item.id, assetIdentifier: assetIdentifier, bytes: file.bytes)
        } catch {
            file.discard()
            return .failed(message(for: error, name: file.displayName))
        }
    }

    private static func message(for error: Error, name: String?) -> String {
        let subject = (name?.isEmpty == false ? name : nil) ?? "An item"
        if error is CancellationError { return "\(subject) wasn't imported because the import stopped." }
        return "\(subject): \(error.localizedDescription)"
    }
}
