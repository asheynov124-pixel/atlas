import Foundation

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

extension ImportReport {
    /// Adds an item that is in the vault. Its Photos original becomes deletable only when the outcome names the
    /// asset; the first item secured for an asset is the one checked before deleting it.
    mutating func recordSecured(_ outcome: ImportItemOutcome, itemID: UUID) {
        imported.append(itemID)
        bytes += outcome.bytes
        if let assetIdentifier = outcome.assetIdentifier, deletableItemIDs[assetIdentifier] == nil {
            deletableAssetIdentifiers.append(assetIdentifier)
            deletableItemIDs[assetIdentifier] = itemID
        }
        if let note = outcome.keptInPhotosNote {
            keptInPhotos.append(note)
        }
    }

    /// The vault items that must be confirmed on disk before `identifiers` may be deleted from Photos.
    /// Throws when any of them has no vault item: then nothing may be deleted.
    func itemsToConfirm(for identifiers: [String]) throws -> [UUID] {
        let itemIDs = identifiers.compactMap { deletableItemIDs[$0] }
        guard itemIDs.count == identifiers.count else {
            throw SanctumImportError.vaultCopiesMissing(identifiers.count - itemIDs.count)
        }
        return itemIDs
    }
}
