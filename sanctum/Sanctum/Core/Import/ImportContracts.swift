// SHARED CONTRACT (signatures) — implementation owned by the import-camera agent.

import Foundation
import PhotosUI
import Observation

struct ImportReport: Sendable {
    var imported: [UUID] = []
    /// PHAsset local identifiers that were imported successfully and can be deleted from Photos.
    var deletableAssetIdentifiers: [String] = []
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
    init(store: VaultStore) { fatalError("unimplemented") }

    private(set) var phase: ImportPhase = .idle
    private(set) var report: ImportReport = ImportReport()
    /// 0...1 including bytes of large videos.
    private(set) var progress: Double = 0

    /// Imports picker results (needs `PHPickerConfiguration(photoLibrary: .shared())` so assetIdentifier is set).
    /// Pulls original resources via PHAssetResourceManager (Live Photo pairs, RAW, full-size edits, iCloud downloads),
    /// up to 4 in parallel, and seals each through the store.
    func importFromPhotos(_ results: [PHPickerResult]) async { fatalError("unimplemented") }
    func importFiles(_ urls: [URL], into albumID: UUID? = nil) async { fatalError("unimplemented") }
    /// Asks Photos to delete the imported originals (system confirmation sheet). Returns how many were deleted.
    func deleteOriginalsFromPhotos() async throws -> Int { fatalError("unimplemented") }
    func cancel() { fatalError("unimplemented") }
    func reset() { fatalError("unimplemented") }
}
