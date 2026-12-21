// SHARED CONTRACT (signatures) — implementation owned by the import-camera agent.

import Foundation
import Photos
import PhotosUI
import Observation
import os

struct ImportReport: Sendable {
    var imported: [UUID] = []
    /// PHAsset local identifiers that were imported successfully and can be deleted from Photos.
    /// Only full-fidelity library exports that hold every resource of the asset are listed (DL-3, DL-4).
    var deletableAssetIdentifiers: [String] = []
    /// The vault item secured for each deletable asset; checked on disk before anything is deleted (DL-1).
    var deletableItemIDs: [String: UUID] = [:]
    /// Items secured in the vault whose Photos original is kept on purpose, with the reason
    /// ("IMG_0042.HEIC: it's edited in Photos, and Sanctum stored only the edited version.").
    var keptInPhotos: [String] = []
    var failures: [String] = []
    var bytes: Int64 = 0
    var startedAt: Date = Date()
    var finishedAt: Date? = nil
}

enum ImportPhase: Equatable {
    case idle
    case preparing(count: Int)
    case importing(done: Int, total: Int)
    case finished
    case failed(String)
}

@MainActor
@Observable
final class ImportCoordinator {
    init(store: VaultStore) {
        self.store = store
        // Leftover plaintext from an interrupted import or recording; nothing can be in flight before unlock.
        // (Also wiped at launch, on store load and on lock; see VaultStore.wipeAllPlaintextTemp.)
        ImportTempStorage.wipe()
    }

    private(set) var phase: ImportPhase = .idle
    private(set) var report: ImportReport = ImportReport()
    /// 0...1 including bytes of large videos.
    private(set) var progress: Double = 0

    /// When true, Photos imports keep the unedited original instead of the current edit.
    var prefersUneditedOriginals = false

    var isRunning: Bool {
        switch phase {
        case .preparing, .importing: return true
        case .idle, .finished, .failed: return false
        }
    }

    private let store: VaultStore
    private let logger = Logger(subsystem: "app.sanctum", category: "import")
    private static let maxConcurrentJobs = 4

    @ObservationIgnored private var currentTask: Task<Void, Never>?
    @ObservationIgnored private var inFlightFractions: [Int: Double] = [:]
    @ObservationIgnored private var finishedJobs: Set<Int> = []
    @ObservationIgnored private var cancelledJobs = 0
    @ObservationIgnored private var jobTotal = 0

    /// Imports picker results (needs `PHPickerConfiguration(photoLibrary: .shared())` so assetIdentifier is set).
    /// Pulls original resources via PHAssetResourceManager (Live Photo pairs, RAW, full-size edits, iCloud downloads),
    /// up to 4 in parallel, and seals each through the store.
    func importFromPhotos(_ results: [PHPickerResult]) async {
        guard !isRunning, !results.isEmpty else { return }
        begin(count: results.count)
        let picks = results.map { ImportUncheckedBox($0) }
        let task = Task { await self.runPhotosImport(picks) }
        await track(task)
    }

    func importFiles(_ urls: [URL], into albumID: UUID? = nil) async {
        guard !isRunning, !urls.isEmpty else { return }
        begin(count: urls.count)
        let task = Task { await self.runFilesImport(urls, albumID: albumID) }
        await track(task)
    }

    /// Asks Photos to delete the imported originals (system confirmation sheet). Returns how many were deleted.
    /// First makes sure the vault really holds them: the index is written, fsync'd and re-read
    /// (`VaultStore.flushDurably`), and every item's sealed original (plus motion for Live Photos) is on disk.
    /// If any check fails nothing is deleted and the error says why.
    func deleteOriginalsFromPhotos() async throws -> Int {
        let identifiers = report.deletableAssetIdentifiers
        guard !identifiers.isEmpty else { return 0 }
        try await confirmVaultCopies(of: identifiers)

        var status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        if status == .notDetermined {
            status = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
        }
        guard status == .authorized || status == .limited else {
            throw SanctumImportError.photosAccessDenied
        }

        let count = PHAsset.fetchAssets(withLocalIdentifiers: identifiers, options: nil).count
        guard count > 0 else {
            report.deletableAssetIdentifiers = []
            return 0
        }
        do {
            try await Self.deleteAssets(withIdentifiers: identifiers)
        } catch {
            // PHPhotosError.userCancelled and NSUserCancelledError are both 3072: the user said no.
            if (error as NSError).code == 3072 { return 0 }
            logger.error("Deleting originals failed: \(error.localizedDescription, privacy: .private)")
            throw error
        }
        report.deletableAssetIdentifiers = []
        report.deletableItemIDs = [:]
        return count
    }

    func cancel() {
        currentTask?.cancel()
    }

    /// Throws unless every identifier maps to an item that is in the saved index with complete blobs.
    private func confirmVaultCopies(of identifiers: [String]) async throws {
        var itemIDs: [UUID] = []
        var unmapped = 0
        for identifier in identifiers {
            if let itemID = report.deletableItemIDs[identifier] {
                itemIDs.append(itemID)
            } else {
                unmapped += 1
            }
        }
        guard unmapped == 0 else { throw SanctumImportError.vaultCopiesMissing(unmapped) }
        do {
            try await store.flushDurably(verifying: itemIDs)
        } catch {
            logger.error("Vault index could not be confirmed before deleting originals: \(String(describing: error), privacy: .public)")
            throw SanctumImportError.vaultNotSaved
        }
        let missing = itemIDs.filter { !store.hasCompleteBlobs(for: $0) }.count
        guard missing == 0 else { throw SanctumImportError.vaultCopiesMissing(missing) }
    }

    /// Back to `.idle` with an empty report. While an import runs this only stops it; call again once it ends.
    func reset() {
        guard !isRunning else {
            cancel()
            return
        }
        currentTask = nil
        phase = .idle
        report = ImportReport()
        progress = 0
        inFlightFractions = [:]
        finishedJobs = []
        cancelledJobs = 0
        jobTotal = 0
    }

    // MARK: - Runs

    private func runPhotosImport(_ picks: [ImportUncheckedBox<PHPickerResult>]) async {
        // Full-fidelity export (originals, Live Photo pairs) needs library access; without it every item
        // falls back to the picker's item provider.
        if PHPhotoLibrary.authorizationStatus(for: .readWrite) == .notDetermined {
            _ = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
        }
        let store = self.store
        let preferUnedited = prefersUneditedOriginals
        let skipped = await runJobs(total: picks.count) { index, progress in
            await ImportWorkers.importPicked(picks[index], store: store, preferUnedited: preferUnedited, progress: progress)
        }
        finish(skipped: skipped)
    }

    private func runFilesImport(_ urls: [URL], albumID: UUID?) async {
        let store = self.store
        let skipped = await runJobs(total: urls.count) { index, progress in
            await ImportWorkers.importFile(urls[index], albumID: albumID, store: store, progress: progress)
        }
        finish(skipped: skipped)
    }

    private func track(_ task: Task<Void, Never>) async {
        currentTask = task
        await withTaskCancellationHandler {
            await task.value
        } onCancel: {
            task.cancel()
        }
        currentTask = nil
    }

    private func begin(count: Int) {
        report = ImportReport()
        progress = 0
        inFlightFractions = [:]
        finishedJobs = []
        cancelledJobs = 0
        jobTotal = count
        phase = .preparing(count: count)
    }

    /// Runs `work` for indices 0..<total with at most `maxConcurrentJobs` in flight.
    /// Returns how many jobs were never started because the run was cancelled.
    private func runJobs(
        total: Int,
        work: @escaping @Sendable (Int, @escaping ImportProgressHandler) async -> ImportItemOutcome
    ) async -> Int {
        phase = .importing(done: 0, total: total)
        var nextIndex = 0

        await withTaskGroup(of: ImportJobResult.self) { group in
            while nextIndex < total && nextIndex < Self.maxConcurrentJobs {
                let index = nextIndex
                let onProgress = makeProgressHandler(forJob: index)
                group.addTask { ImportJobResult(index: index, outcome: await work(index, onProgress)) }
                nextIndex += 1
            }
            while let result = await group.next() {
                record(result.outcome, forJob: result.index)
                guard nextIndex < total, !Task.isCancelled else { continue }
                let index = nextIndex
                let onProgress = makeProgressHandler(forJob: index)
                group.addTask { ImportJobResult(index: index, outcome: await work(index, onProgress)) }
                nextIndex += 1
            }
        }
        return total - nextIndex
    }

    private func makeProgressHandler(forJob index: Int) -> ImportProgressHandler {
        inFlightFractions[index] = 0
        return { fraction in
            Task { @MainActor in
                self.noteProgress(fraction, forJob: index)
            }
        }
    }

    private func noteProgress(_ fraction: Double, forJob index: Int) {
        guard !finishedJobs.contains(index), inFlightFractions[index] != nil else { return }
        inFlightFractions[index] = min(max(fraction, 0), 1)
        recomputeProgress()
    }

    private func record(_ outcome: ImportItemOutcome, forJob index: Int) {
        inFlightFractions[index] = nil
        finishedJobs.insert(index)

        if let itemID = outcome.itemID {
            report.imported.append(itemID)
            report.bytes += outcome.bytes
            if let assetIdentifier = outcome.assetIdentifier, report.deletableItemIDs[assetIdentifier] == nil {
                report.deletableAssetIdentifiers.append(assetIdentifier)
                report.deletableItemIDs[assetIdentifier] = itemID
            }
            if let note = outcome.keptInPhotosNote {
                report.keptInPhotos.append(note)
            }
        } else if outcome.wasCancelled {
            cancelledJobs += 1
        } else if let failure = outcome.failure {
            report.failures.append(failure)
            logger.error("Import item failed: \(failure, privacy: .private)")
        }

        if case .importing(_, let total) = phase {
            phase = .importing(done: finishedJobs.count, total: total)
        }
        recomputeProgress()
    }

    private func recomputeProgress() {
        guard jobTotal > 0 else {
            progress = 0
            return
        }
        let partial = inFlightFractions.values.reduce(0, +)
        progress = min(1, (Double(finishedJobs.count) + partial) / Double(jobTotal))
    }

    private func finish(skipped: Int) {
        let notImported = skipped + cancelledJobs
        if notImported > 0 {
            report.failures.append(notImported == 1
                ? "The import stopped before 1 item was secured."
                : "The import stopped before \(notImported) items were secured.")
        }
        report.finishedAt = Date()
        inFlightFractions = [:]
        progress = 1

        if !report.imported.isEmpty {
            phase = .finished
        } else if notImported > 0 {
            phase = .failed("Import stopped.")
        } else if jobTotal == 1 {
            phase = .failed("That item couldn't be imported.")
        } else {
            phase = .failed("None of the \(jobTotal) items could be imported.")
        }
    }

    /// Built outside the main actor so Photos may run the change block on its own queue.
    nonisolated private static func deleteAssets(withIdentifiers identifiers: [String]) async throws {
        try await PHPhotoLibrary.shared().performChanges {
            let assets = PHAsset.fetchAssets(withLocalIdentifiers: identifiers, options: nil)
            PHAssetChangeRequest.deleteAssets(assets as NSFastEnumeration)
        }
    }
}

private struct ImportJobResult: Sendable {
    let index: Int
    let outcome: ImportItemOutcome
}
