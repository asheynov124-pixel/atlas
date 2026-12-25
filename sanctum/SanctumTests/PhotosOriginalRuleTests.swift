import XCTest
import UIKit
@testable import Sanctum

/// Which Photos originals may be offered for deletion: only those whose every part is in the vault.
final class PhotosOriginalRuleTests: XCTestCase {
    private func select(_ roles: [PhotosResourceRole], video: Bool = false, live: Bool = false, unedited: Bool = false,
                        burst: PhotosOriginalRule.Burst = .none) throws -> PhotosOriginalRule.Selection {
        try XCTUnwrap(PhotosOriginalRule.select(from: roles, isVideo: video, isLivePhoto: live,
                                                preferUnedited: unedited, burst: burst))
    }

    func testCompleteAssetsAreDeletable() throws {
        XCTAssertEqual(try select([.photo]), .init(main: 0))
        XCTAssertEqual(try select([.video], video: true), .init(main: 0))
        XCTAssertEqual(try select([.photo, .pairedVideo], live: true), .init(main: 0, paired: 1))
        XCTAssertEqual(try select([.pairedVideo, .photo], live: true), .init(main: 1, paired: 0))
        XCTAssertEqual(try select([.alternatePhoto]), .init(main: 0), "a RAW on its own is the original")
    }

    func testEditedAssetsStayWhicheverVersionIsStored() throws {
        let photo: [PhotosResourceRole] = [.photo, .adjustmentData, .fullSizePhoto]
        XCTAssertEqual(try select(photo),
                       .init(main: 2, keepReason: "it's edited in Photos, and Sanctum stored only the edited version"))
        XCTAssertEqual(try select(photo, unedited: true),
                       .init(main: 0, keepReason: "it's edited in Photos, and Sanctum stored only the unedited original"))

        let video: [PhotosResourceRole] = [.video, .adjustmentData, .fullSizeVideo]
        XCTAssertEqual(try select(video, video: true).main, 2)
        XCTAssertEqual(try select(video, video: true, unedited: true).main, 0)

        // An edit stays even when Photos lists nothing but its edit data beside the picture.
        for role in PhotosResourceRole.allCases where role.comesFromAnEdit {
            XCTAssertNotNil(try select([.photo, role]).keepReason, "\(role)")
        }
    }

    func testLivePhotoMotionMatchesTheStoredStill() throws {
        let roles: [PhotosResourceRole] = [.photo, .pairedVideo, .fullSizePhoto, .fullSizePairedVideo]
        XCTAssertEqual(try select(roles, live: true).paired, 3)
        XCTAssertEqual(try select(roles, live: true, unedited: true).paired, 1)
        XCTAssertNotNil(try select(roles, live: true).keepReason)
    }

    func testAssetsWithPartsLeftOutStay() throws {
        XCTAssertEqual(try select([.photo, .alternatePhoto]).keepReason, "it has a RAW file Sanctum doesn't store")
        XCTAssertEqual(try select([.photo], live: true).keepReason, "its Live Photo motion couldn't be found")
        XCTAssertEqual(try select([.photo, .other]).keepReason, "it has parts Sanctum doesn't store")
        XCTAssertEqual(try select([.photo, .photo]).keepReason, "it has parts Sanctum doesn't store",
                       "a second file of the same kind is still a part")
        XCTAssertEqual(try select([.photo, .pairedVideo]).keepReason, "it has parts Sanctum doesn't store",
                       "motion that wasn't taken is a part")
    }

    func testNothingToExport() {
        XCTAssertNil(PhotosOriginalRule.select(from: [.adjustmentData], isVideo: false, isLivePhoto: false,
                                               preferUnedited: false, burst: .none))
        XCTAssertNil(PhotosOriginalRule.select(from: [], isVideo: true, isLivePhoto: false,
                                               preferUnedited: false, burst: .none))
    }

    func testBurstsStay() throws {
        XCTAssertEqual(try select([.photo], burst: .shots(12)).keepReason,
                       "it's one of 12 shots in a burst, and Sanctum stored only this one")
        XCTAssertNotNil(try select([.photo], burst: .unknownSize).keepReason)
        XCTAssertNil(try select([.photo], burst: .shots(1)).keepReason, "the only shot left of a burst is complete")
    }

    func testReasonToKeepAfterStoring() {
        XCTAssertNil(PhotosOriginalRule.reasonToKeep(exportReason: nil, fromLibrary: true, imported: .photo, stored: .photo))
        XCTAssertNil(PhotosOriginalRule.reasonToKeep(exportReason: nil, fromLibrary: true, imported: .livePhoto, stored: .livePhoto))
        XCTAssertEqual(PhotosOriginalRule.reasonToKeep(exportReason: "edited", fromLibrary: true, imported: .photo, stored: .photo),
                       "edited")
        XCTAssertNotNil(PhotosOriginalRule.reasonToKeep(exportReason: nil, fromLibrary: false, imported: .photo, stored: .photo),
                        "the picker's own copy may lack parts")
        XCTAssertNotNil(PhotosOriginalRule.reasonToKeep(exportReason: nil, fromLibrary: true, imported: .livePhoto, stored: .photo),
                        "a still already in the vault doesn't hold the motion")
    }
}

/// From an import report to what may be deleted.
@MainActor
final class ImportReportTests: XCTestCase {
    private func makeStore() async throws -> VaultStore {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("ImportReportTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        addTeardownBlock {
            try? FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: directory.path)
            try? FileManager.default.removeItem(at: directory)
        }
        let store = VaultStore(session: VaultSession(slot: .primary, masterKey: MasterKey.generate(), directory: directory))
        try await store.load()
        return store
    }

    private func addPhoto(to store: VaultStore) async throws -> MediaItem {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let size = CGSize(width: 16, height: 12)
        let png = UIGraphicsImageRenderer(size: size, format: format).pngData { context in
            UIColor.blue.setFill()
            context.fill(CGRect(origin: .zero, size: size))
        }
        return try await store.add(data: png, metadata: ImportMetadata(kind: .photo, uti: "public.png", source: .photosLibrary,
                                                                       originalFilename: "blue.png"))
    }

    private func report(asset: String, itemID: UUID) -> ImportReport {
        var report = ImportReport()
        report.recordSecured(ImportItemOutcome(itemID: itemID, assetIdentifier: asset, bytes: 10), itemID: itemID)
        return report
    }

    private func assertBlocked(_ identifiers: [String], in report: ImportReport, store: VaultStore, line: UInt = #line) async {
        do {
            try await ImportCoordinator.confirmVaultCopies(of: identifiers, in: report, store: store)
            XCTFail("deletion must be blocked", line: line)
        } catch {
            XCTAssertTrue(error is SanctumImportError, "\(error)", line: line)
        }
    }

    func testOnlyNamedAssetsBecomeDeletable() {
        let first = UUID(), second = UUID(), kept = UUID()
        var report = ImportReport()
        report.recordSecured(ImportItemOutcome(itemID: first, assetIdentifier: "A", bytes: 5), itemID: first)
        report.recordSecured(ImportItemOutcome(itemID: second, assetIdentifier: "A", bytes: 5), itemID: second)
        report.recordSecured(ImportItemOutcome(itemID: kept, bytes: 5, keptInPhotosNote: "IMG_1: it's edited."), itemID: kept)

        XCTAssertEqual(report.imported, [first, second, kept])
        XCTAssertEqual(report.bytes, 15)
        XCTAssertEqual(report.deletableAssetIdentifiers, ["A"])
        XCTAssertEqual(report.deletableItemIDs, ["A": first])
        XCTAssertEqual(report.keptInPhotos, ["IMG_1: it's edited."])
    }

    func testStoredItemMayBeDeletedFromPhotos() async throws {
        let store = try await makeStore()
        let item = try await addPhoto(to: store)
        try await ImportCoordinator.confirmVaultCopies(of: ["A"], in: report(asset: "A", itemID: item.id), store: store)
    }

    func testUnmappedAssetBlocksDeletion() async throws {
        let store = try await makeStore()
        let item = try await addPhoto(to: store)
        await assertBlocked(["A", "B"], in: report(asset: "A", itemID: item.id), store: store)
    }

    func testMissingBlobBlocksDeletion() async throws {
        let store = try await makeStore()
        let item = try await addPhoto(to: store)
        try FileManager.default.removeItem(at: store.paths.blobURL(for: item.id, variant: .original))
        await assertBlocked(["A"], in: report(asset: "A", itemID: item.id), store: store)
    }

    func testItemNoLongerInTheVaultBlocksDeletion() async throws {
        let store = try await makeStore()
        await assertBlocked(["A"], in: report(asset: "A", itemID: UUID()), store: store)
    }

    func testFailedIndexWriteBlocksDeletion() async throws {
        let store = try await makeStore()
        let item = try await addPhoto(to: store)
        let root = store.paths.root
        try FileManager.default.setAttributes([.posixPermissions: 0o500], ofItemAtPath: root.path)
        if (try? Data([1]).write(to: root.appendingPathComponent("probe"))) != nil {
            throw XCTSkip("This account can write to a read-only folder")
        }
        await assertBlocked(["A"], in: report(asset: "A", itemID: item.id), store: store)
    }
}
