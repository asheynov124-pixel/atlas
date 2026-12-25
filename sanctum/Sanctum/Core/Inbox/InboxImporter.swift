// Opens Sealed Inbox items (share-extension drops in the App Group, Night-shift results on Harbor)
// and imports them into the unlocked vault. App target only (uses app types).

import Foundation
import CryptoKit
import UniformTypeIdentifiers
import os

private let inboxLogger = Logger(subsystem: "app.sanctum", category: "inbox")

/// The unlocked slot's inbox key pair (the same X25519 pair as break-in photos).
enum InboxKeys {
    /// Reads keys.json in the session folder and unwraps the private key with the session's master key.
    static func forSession(_ session: VaultSession) -> (publicKey: Data, privateKey: Curve25519.KeyAgreement.PrivateKey)? {
        let url = session.directory.appendingPathComponent(VaultKeyFile.fileName, isDirectory: false)
        guard let file = try? VaultKeyFile.load(from: url),
              let privateKey = file.intruderPrivateKey(using: session.masterKey) else { return nil }
        return (publicKey: privateKey.publicKey.rawRepresentation, privateKey: privateKey)
    }

    /// The public key only (not secret; readable while locked).
    static func publicKey(slotDirectory: URL) -> Data? {
        let url = slotDirectory.appendingPathComponent(VaultKeyFile.fileName, isDirectory: false)
        guard let file = try? VaultKeyFile.load(from: url), file.intruderPublicKey.count == 32 else { return nil }
        return file.intruderPublicKey
    }
}

/// Header → ImportMetadata, with safe fallbacks. Pure so tests can call it from any context.
enum InboxMetadataMapper {
    static func metadata(for header: InboxHeader, now: Date = Date()) -> ImportMetadata {
        let uti = header.uti.trimmingCharacters(in: .whitespacesAndNewlines)
        let type = UTType(uti)
        var generation = generationMeta(from: header.generationJSON)
        if generation != nil, generation?.parentItemID == nil {
            generation?.parentItemID = header.parentItemID
        }
        return ImportMetadata(
            kind: kind(raw: header.kind, type: type),
            uti: (uti.isEmpty || type == nil) ? UTType.data.identifier : uti,
            source: source(raw: header.source),
            createdAt: min(header.createdAt, now),
            originalFilename: sanitizedFilename(header.filename),
            location: nil,
            generation: generation,
            pairedVideoURL: nil,
            albumIDs: []
        )
    }

    static func kind(raw: String, type: UTType?) -> MediaKind {
        if let kind = MediaKind(rawValue: raw) {
            // A single payload can't carry a Live Photo's paired motion, so it lands as a still.
            return kind == .livePhoto ? .photo : kind
        }
        guard let type else { return .photo }
        if type.conforms(to: .gif) { return .gif }
        if type.conforms(to: .movie) || type.conforms(to: .video) { return .video }
        if type.conforms(to: .audio) { return .audio }
        return .photo
    }

    /// Anyone with the (public) inbox key can write an item, so it may never claim to be a break-in photo or demo.
    static func source(raw: String) -> MediaSource {
        guard let source = MediaSource(rawValue: raw) else { return .files }
        switch source {
        case .intruder, .demo: return .files
        default: return source
        }
    }

    static func sanitizedFilename(_ raw: String?) -> String? {
        guard let raw else { return nil }
        var name = (raw as NSString).lastPathComponent
            .replacingOccurrences(of: ":", with: "-")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        while name.hasPrefix(".") { name.removeFirst() }
        guard !name.isEmpty else { return nil }
        return String(name.prefix(200))
    }

    /// Lenient GenerationMeta: Harbor sends numbers in `parameters` and may omit `createdAt`.
    static func generationMeta(from json: Data?) -> GenerationMeta? {
        guard let json,
              case .object(let object)? = try? JSONDecoder().decode(InboxJSONValue.self, from: json) else { return nil }
        func string(_ key: String) -> String? { object[key]?.stringValue }

        let providerID = string("providerID") ?? "inbox"
        var meta = GenerationMeta(providerID: String(providerID.prefix(100)),
                                  model: String((string("model") ?? "").prefix(200)),
                                  prompt: String((string("prompt") ?? "").prefix(8000)))
        if let negative = string("negativePrompt"), !negative.isEmpty { meta.negativePrompt = String(negative.prefix(8000)) }
        if case .number(let seed)? = object["seed"], seed.isFinite, abs(seed) < 9e15 { meta.seed = Int(seed) }
        if case .string(let seedText)? = object["seed"], let seed = Int(seedText) { meta.seed = seed }
        if case .object(let parameters)? = object["parameters"] {
            var flat: [String: String] = [:]
            for (key, value) in parameters.prefix(64) {
                if let text = value.stringValue { flat[String(key.prefix(64))] = String(text.prefix(2000)) }
            }
            meta.parameters = flat
        }
        if let parent = string("parentItemID"), let id = UUID(uuidString: parent) { meta.parentItemID = id }
        if let created = string("createdAt"), let date = InboxWire.date(fromISO8601: created) { meta.createdAt = date }
        return meta
    }
}

/// One sealed item waiting in an inbox.
struct InboxDrop {
    /// File name of the sealed copy.
    let name: String
    let origin: InboxProblem.Origin
    /// The sealed bytes, or nil when they can't be read right now.
    let load: @MainActor () async -> Data?
    /// Deletes the sealed copy.
    let delete: @MainActor () async -> Void
}

@MainActor
enum InboxImporter {
    /// One-call hook for `AppModel` after the store has loaded. Publishes the primary inbox public key for the
    /// share extension, then imports everything waiting. Returns the number of items imported; `report(for:)` has
    /// the rest.
    @discardableResult
    static func runAfterUnlock(store: VaultStore) async -> Int {
        guard let keys = InboxKeys.forSession(store.session) else {
            inboxLogger.error("Inbox key unavailable for this vault")
            return 0
        }
        if store.session.slot == .primary { publishPublicKey(keys.publicKey) }
        // This vault's own Mac only: another vault's pairing is never asked for this vault's inbox.
        return await importPending(store: store, inboxPrivateKey: keys.privateKey,
                                   harbor: HarborClient.paired(slot: store.session.slot))
    }

    /// True while an import is walking the inbox. Every import goes through `importPending`, which holds it.
    private(set) static var isRunning = false

    /// Opens every `*.snx` in `localInbox` (primary slot only: the extension seals to the primary key) and, when
    /// paired, every item in Harbor's `/v1/inbox/{vault}`. Imports through `store.add(data:metadata:)` and deletes a
    /// sealed copy only once the item is in the saved vault index.
    /// One import at a time (the post-unlock run, Night shift's Collect, a quick lock/unlock): a second caller
    /// returns 0 at once, so the same sealed item is never opened and added twice.
    static func importPending(store: VaultStore,
                              inboxPrivateKey: Curve25519.KeyAgreement.PrivateKey,
                              harbor: HarborClient?,
                              localInbox: URL? = AppGroup.inboxDirectory) async -> Int {
        guard !isRunning else { return 0 }
        isRunning = true
        defer { isRunning = false }
        lastReport = InboxImportReport()
        lastReportStore = store
        var drops: [InboxDrop] = []
        if store.session.slot == .primary, let localInbox {
            drops += localDrops(in: localInbox)
        }
        if let harbor, let vault = HarborVaultID.existing(for: store.session.slot) {
            drops += await remoteDrops(harbor: harbor, vault: vault)
        }
        let report = await importDrops(drops, store: store, rawKey: inboxPrivateKey.rawRepresentation)
        lastReport = report
        return report.imported
    }

    private static var lastReport = InboxImportReport()
    private weak static var lastReportStore: VaultStore?

    /// What the last import left waiting for this vault. Empty for every other vault, so one vault never shows
    /// what arrived for another.
    static func report(for store: VaultStore) -> InboxImportReport {
        lastReportStore === store ? lastReport : InboxImportReport()
    }

    // MARK: Items that can't be opened

    /// Opens a waiting share-sheet item and writes its file to the plaintext temp area, so the owner can keep it
    /// somewhere else. The caller hands the copy to `LibrarySharePresenter`, which deletes it afterwards.
    static func plaintextCopy(of problem: InboxProblem, store: VaultStore,
                              localInbox: URL? = AppGroup.inboxDirectory) async throws -> URL {
        guard problem.canSaveCopy, let file = localFile(for: problem, in: localInbox),
              let keys = InboxKeys.forSession(store.session) else { throw VaultStoreError.notFound }
        return try await plaintextCopy(ofSealedFileAt: file, rawKey: keys.privateKey.rawRepresentation)
    }

    static func plaintextCopy(ofSealedFileAt file: URL, rawKey: Data) async throws -> URL {
        try await Task.detached(priority: .userInitiated) { () -> URL in
            let sealed = try Data(contentsOf: file, options: [.mappedIfSafe])
            guard case .opened(let header, let payload) = Self.openSealed(sealed, rawKey: rawKey) else {
                throw VaultStoreError.notFound
            }
            let folder = VaultPaths.plaintextDirectory(for: UUID())
                .appendingPathComponent(UUID().uuidString.lowercased(), isDirectory: true)
            try VaultFiles.createProtectedDirectory(at: folder)
            var name = InboxMetadataMapper.sanitizedFilename(header.filename) ?? "Shared item"
            if (name as NSString).pathExtension.isEmpty, let ext = UTType(header.uti)?.preferredFilenameExtension {
                name += ".\(ext)"
            }
            let copy = folder.appendingPathComponent(name, isDirectory: false)
            do {
                try payload.write(to: copy, options: [.completeFileProtection])
            } catch {
                try? FileManager.default.removeItem(at: folder)
                throw VaultStoreError.io("Could not prepare a temporary copy.")
            }
            return copy
        }.value
    }

    /// Deletes a waiting item the owner no longer wants, and takes it off the list.
    static func discard(_ problem: InboxProblem, store: VaultStore,
                        localInbox: URL? = AppGroup.inboxDirectory) async throws {
        switch problem.origin {
        case .shareSheet:
            guard let file = localFile(for: problem, in: localInbox) else { throw VaultStoreError.notFound }
            if FileManager.default.fileExists(atPath: file.path) {
                try FileManager.default.removeItem(at: file)
            }
        case .mac:
            let slot = store.session.slot
            guard let harbor = HarborClient.paired(slot: slot),
                  let vault = HarborVaultID.existing(for: slot) else { throw VaultStoreError.notFound }
            try await harbor.deleteInboxItem(vault: vault, name: problem.id)
        }
        if lastReportStore === store {
            lastReport.problems.removeAll { $0 == problem }
        }
    }

    private static func localFile(for problem: InboxProblem, in directory: URL?) -> URL? {
        guard problem.origin == .shareSheet, let directory else { return nil }
        return directory.appendingPathComponent(problem.id, isDirectory: false)
    }

    // MARK: Shared with the extension

    /// Erase everything: removes the published public key, every drop waiting in the App Group and the extension's
    /// scratch copies. The drops were
    /// sealed to the erased vault's key and can never be opened; without the key file the share extension stops
    /// sealing to it until a new vault publishes its own.
    static func eraseSharedState() {
        let fileManager = FileManager.default
        if let url = AppGroup.publicKeyURL { try? fileManager.removeItem(at: url) }
        if let directory = AppGroup.inboxDirectory,
           let contents = try? fileManager.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil) {
            for url in contents { try? fileManager.removeItem(at: url) }
        }
        if let scratch = AppGroup.shareScratchDirectory { ShareScratch.wipe(scratch) }
        lastReport = InboxImportReport()
    }

    /// Writes the raw 32-byte public key to `AppGroup.publicKeyURL` atomically (skips identical content).
    static func publishPublicKey(_ raw: Data) {
        guard raw.count == 32, let url = AppGroup.publicKeyURL else { return }
        if let existing = try? Data(contentsOf: url), existing == raw { return }
        do {
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try raw.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } catch {
            inboxLogger.error("Could not publish the inbox public key")
        }
    }

    // MARK: Sources

    /// The share extension's sealed files.
    private static func localDrops(in directory: URL) -> [InboxDrop] {
        let files: [URL] = (try? FileManager.default.contentsOfDirectory(
            at: directory, includingPropertiesForKeys: [.isRegularFileKey], options: [.skipsHiddenFiles]
        ))?.filter { $0.pathExtension.lowercased() == "snx" }.sorted { $0.lastPathComponent < $1.lastPathComponent } ?? []
        return files.map { file in
            InboxDrop(
                name: file.lastPathComponent,
                origin: .shareSheet,
                load: {
                    await Task.detached(priority: .userInitiated) { () -> Data? in
                        try? Data(contentsOf: file, options: [.mappedIfSafe])
                    }.value
                },
                delete: { try? FileManager.default.removeItem(at: file) }
            )
        }
    }

    /// Night shift results waiting on the paired Mac.
    private static func remoteDrops(harbor: HarborClient, vault: String) async -> [InboxDrop] {
        let items: [HarborInboxItem]
        do {
            items = try await harbor.inbox(vault: vault)
        } catch {
            inboxLogger.notice("Harbor inbox unavailable: \(String(describing: error), privacy: .private)")
            return []
        }
        return items.map { item in
            InboxDrop(
                name: item.name,
                origin: .mac,
                load: {
                    do {
                        return try await harbor.inboxItem(vault: vault, name: item.name)
                    } catch {
                        inboxLogger.notice("Harbor inbox item not downloaded")
                        return nil
                    }
                },
                delete: { try? await harbor.deleteInboxItem(vault: vault, name: item.name) }
            )
        }
    }

    // MARK: Importing

    /// Opens, stores and confirms each item in turn. The sealed copy is often the only one there is, so it is
    /// deleted only after the item is in the vault index on disk with its blobs beside it.
    static func importDrops(_ drops: [InboxDrop], store: VaultStore, rawKey: Data) async -> InboxImportReport {
        var report = InboxImportReport()
        func note(_ drop: InboxDrop, _ reason: InboxProblem.Reason, filename: String? = nil) {
            report.problems.append(InboxProblem(id: drop.name, origin: drop.origin, filename: filename, reason: reason))
        }
        for drop in drops {
            if Task.isCancelled { break }
            guard let sealed = await drop.load() else {
                // A result the Mac couldn't send now is simply fetched next time.
                if drop.origin == .shareSheet { note(drop, .unreadable) }
                continue
            }
            let opened = await Task.detached(priority: .userInitiated) { Self.openSealed(sealed, rawKey: rawKey) }.value
            switch opened {
            case .opened(let header, let payload):
                switch await add(payload, header: header, to: store) {
                case .saved:
                    await drop.delete()
                    report.imported += 1
                case .cannotOpen(let reason):
                    note(drop, reason, filename: InboxMetadataMapper.sanitizedFilename(header.filename))
                case .notAdded:
                    report.notSaved += 1
                case .indexNotSaved:
                    // Every further item would meet the same failure; they all stay sealed for the next unlock.
                    report.notSaved += 1
                    return report
                }
            case .garbage:
                // Not an SNX1 file at all; it can never be opened by any key.
                await drop.delete()
            case .otherKey:
                // Sealed to another vault: left where it is. The share sheet only ever seals to this one, so there
                // it means the vault has been replaced since.
                if drop.origin == .shareSheet { note(drop, .otherVault) }
            case .unreadable:
                note(drop, .unreadable)
            }
        }
        return report
    }

    private enum OpenOutcome: Sendable {
        case opened(InboxHeader, Data)
        case garbage
        case otherKey
        case unreadable
    }

    private enum AddOutcome {
        /// In the vault index on disk, with its blobs: the sealed copy is no longer needed.
        case saved
        /// It will never import as it is.
        case cannotOpen(InboxProblem.Reason)
        /// This item couldn't be written now.
        case notAdded
        /// The vault index couldn't be written and confirmed.
        case indexNotSaved
    }

    private nonisolated static func openSealed(_ sealed: Data, rawKey: Data) -> OpenOutcome {
        guard let key = try? Curve25519.KeyAgreement.PrivateKey(rawRepresentation: rawKey) else { return .unreadable }
        do {
            let opened = try InboxSeal.open(sealed, privateKey: key)
            return .opened(opened.header, opened.payload)
        } catch let error as InboxSealError {
            switch error {
            case .badMagic: return .garbage
            case .authenticationFailed: return .otherKey
            case .truncated, .badHeader, .tooLarge: return .unreadable
            }
        } catch {
            return .unreadable
        }
    }

    private static func add(_ payload: Data, header: InboxHeader, to store: VaultStore) async -> AddOutcome {
        guard !payload.isEmpty else { return .cannotOpen(.empty) }
        let metadata = InboxMetadataMapper.metadata(for: header)
        let itemID: UUID
        do {
            if let existing = await itemAlreadyStored(payload, metadata: metadata, in: store) {
                itemID = existing
            } else {
                itemID = try await store.add(data: payload, metadata: metadata).id
            }
        } catch VaultStoreError.unsupportedMedia(_) {
            return .cannotOpen(.unsupported)
        } catch {
            inboxLogger.error("Inbox item import failed: \(String(describing: error), privacy: .private)")
            return .notAdded
        }
        do {
            try await store.flushDurably(verifying: [itemID])
        } catch {
            inboxLogger.error("Inbox item not confirmed in the vault index: \(String(describing: error), privacy: .private)")
            return .indexNotSaved
        }
        return store.hasCompleteBlobs(for: itemID) ? .saved : .notAdded
    }

    /// A sealed copy can outlive its import (the vault locked before the save was confirmed, or the Mac was away
    /// when it should have been deleted). The store recognises files and Photos imports it already has; Studio
    /// results are always new to it, so the same bytes under the same name are recognised here.
    private static func itemAlreadyStored(_ payload: Data, metadata: ImportMetadata, in store: VaultStore) async -> UUID? {
        guard metadata.source != .files, metadata.source != .photosLibrary else { return nil }
        let candidates = store.allItems.filter {
            $0.source == metadata.source && $0.byteSize == Int64(payload.count)
                && $0.originalFilename == metadata.originalFilename
        }
        for candidate in candidates where store.hasCompleteBlobs(for: candidate.id) {
            if let stored = try? await store.originalData(for: candidate.id), stored == payload { return candidate.id }
        }
        return nil
    }
}
