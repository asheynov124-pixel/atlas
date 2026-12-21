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

@MainActor
enum InboxImporter {
    /// One-call hook for `AppModel` after the store has loaded. Publishes the primary inbox public key for the
    /// share extension, then imports everything waiting. Returns the number of items imported.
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

    /// Opens every `*.snx` in `AppGroup.inboxDirectory` (primary slot only: the extension seals to the primary
    /// key) and, when paired, every item in Harbor's `/v1/inbox/{vault}`. Imports through
    /// `store.add(data:metadata:)` and deletes the sealed copy only after a successful add.
    /// One import at a time (the post-unlock run, Night shift's Collect, a quick lock/unlock): a second caller
    /// returns 0 at once, so the same sealed item is never opened and added twice.
    static func importPending(store: VaultStore,
                              inboxPrivateKey: Curve25519.KeyAgreement.PrivateKey,
                              harbor: HarborClient?) async -> Int {
        guard !isRunning else { return 0 }
        isRunning = true
        defer { isRunning = false }
        let rawKey = inboxPrivateKey.rawRepresentation
        var imported = 0
        if store.session.slot == .primary, let directory = AppGroup.inboxDirectory {
            imported += await importLocal(from: directory, store: store, rawKey: rawKey)
        }
        if let harbor, let vault = HarborVaultID.existing(for: store.session.slot) {
            imported += await importRemote(harbor: harbor, vault: vault, store: store, rawKey: rawKey)
        }
        return imported
    }

    /// Erase everything: removes the published public key and every drop waiting in the App Group. The drops were
    /// sealed to the erased vault's key and can never be opened; without the key file the share extension stops
    /// sealing to it until a new vault publishes its own.
    static func eraseSharedState() {
        let fileManager = FileManager.default
        if let url = AppGroup.publicKeyURL { try? fileManager.removeItem(at: url) }
        if let directory = AppGroup.inboxDirectory,
           let contents = try? fileManager.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil) {
            for url in contents { try? fileManager.removeItem(at: url) }
        }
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

    // MARK: Local (share extension)

    private static func importLocal(from directory: URL, store: VaultStore, rawKey: Data) async -> Int {
        let files: [URL] = (try? FileManager.default.contentsOfDirectory(
            at: directory, includingPropertiesForKeys: [.isRegularFileKey], options: [.skipsHiddenFiles]
        ))?.filter { $0.pathExtension.lowercased() == "snx" }.sorted { $0.lastPathComponent < $1.lastPathComponent } ?? []
        var imported = 0
        for file in files {
            if Task.isCancelled { break }
            let opened = await Task.detached(priority: .userInitiated) { () -> OpenOutcome in
                guard let data = try? Data(contentsOf: file, options: [.mappedIfSafe]) else { return .unreadable }
                return Self.openSealed(data, rawKey: rawKey)
            }.value
            switch opened {
            case .opened(let header, let payload):
                if await add(payload, header: header, to: store) {
                    try? FileManager.default.removeItem(at: file)
                    imported += 1
                }
            case .garbage:
                // Not an SNX1 file at all; it can never be opened by any key.
                try? FileManager.default.removeItem(at: file)
            case .otherKey, .unreadable:
                // Sealed to another vault (or not readable yet): leave it for the right unlock.
                continue
            }
        }
        return imported
    }

    // MARK: Remote (Harbor night shift)

    private static func importRemote(harbor: HarborClient, vault: String, store: VaultStore, rawKey: Data) async -> Int {
        let items: [HarborInboxItem]
        do {
            items = try await harbor.inbox(vault: vault)
        } catch {
            inboxLogger.notice("Harbor inbox unavailable: \(String(describing: error), privacy: .private)")
            return 0
        }
        var imported = 0
        for item in items {
            if Task.isCancelled { break }
            let sealed: Data
            do {
                sealed = try await harbor.inboxItem(vault: vault, name: item.name)
            } catch {
                inboxLogger.notice("Harbor inbox item not downloaded")
                continue
            }
            let opened = await Task.detached(priority: .userInitiated) { Self.openSealed(sealed, rawKey: rawKey) }.value
            switch opened {
            case .opened(let header, let payload):
                if await add(payload, header: header, to: store) {
                    try? await harbor.deleteInboxItem(vault: vault, name: item.name)
                    imported += 1
                }
            case .garbage:
                try? await harbor.deleteInboxItem(vault: vault, name: item.name)
            case .otherKey, .unreadable:
                continue
            }
        }
        return imported
    }

    // MARK: Shared

    private enum OpenOutcome: Sendable {
        case opened(InboxHeader, Data)
        case garbage
        case otherKey
        case unreadable
    }

    private nonisolated static func openSealed(_ sealed: Data, rawKey: Data) -> OpenOutcome {
        guard let key = try? Curve25519.KeyAgreement.PrivateKey(rawRepresentation: rawKey) else { return .unreadable }
        do {
            let opened = try InboxSeal.open(sealed, privateKey: key)
            return .opened(opened.header, opened.payload)
        } catch let error as InboxSealError {
            switch error {
            case .badMagic, .truncated: return .garbage
            case .authenticationFailed: return .otherKey
            case .badHeader, .tooLarge: return .unreadable
            }
        } catch {
            return .unreadable
        }
    }

    private static func add(_ payload: Data, header: InboxHeader, to store: VaultStore) async -> Bool {
        guard !payload.isEmpty else { return false }
        let metadata = InboxMetadataMapper.metadata(for: header)
        do {
            try await store.add(data: payload, metadata: metadata)
            return true
        } catch {
            inboxLogger.error("Inbox item import failed: \(String(describing: error), privacy: .private)")
            return false
        }
    }
}
