// The rules that keep the Mac's copy safe: which mirror belongs to this vault, what a run may replace or remove,
// and what a finished run may claim. Nothing here talks to the network.

import Foundation
import CryptoKit

/// What the mirror and the restore need from the Mac. `HarborClient` is the real one; tests use a folder.
protocol MirrorRemote: Sendable {
    func manifest(vault: String) async throws -> [HarborFileEntry]
    func upload(fileAt url: URL, path: String, vault: String, sha256: String?) async throws
    func download(path: String, vault: String, to destination: URL, expectedSHA256: String?) async throws
    func delete(path: String, vault: String) async throws
}

extension HarborClient: MirrorRemote {}

/// Where the engine finds its pairing, its connection and its saved values. The app uses `live`.
struct MirrorEnvironment {
    var defaults: UserDefaults
    var pairing: (VaultSlot) -> HarborPairing?
    /// The connection for a pairing, or nil when it can't be used.
    var connect: (HarborPairing) -> (any MirrorRemote)?
    /// The folder of the path→hash caches; nil turns them off.
    var hashFolder: URL?
    /// Seconds to wait before each new try of a download.
    var retryDelays: [Double]

    static var live: MirrorEnvironment {
        MirrorEnvironment(
            defaults: .standard,
            pairing: { HarborSettings.load(slot: $0) },
            connect: { try? HarborClient(pairing: $0, bulk: true) },
            hashFolder: MirrorHashCache.defaultFolder,
            retryDelays: [1, 3, 9]
        )
    }
}

// MARK: - Paths

enum MirrorPaths {
    static let keys = "keys.json"
    static let index = "index.snc"

    static func isBlob(_ path: String) -> Bool { path.hasPrefix("blobs/") }

    static func isVaultPath(_ path: String) -> Bool { path == keys || path == index || isBlob(path) }

    /// `blobs/<2 hex>/<uuid>.<variant>.snc`, as `VaultPaths.blobURL(for:variant:)` lays them out.
    static func blob(_ id: UUID, _ variant: BlobVariant) -> String {
        let name = id.uuidString.lowercased()
        return "blobs/\(name.prefix(2))/\(name).\(variant.rawValue).snc"
    }

    /// The item and variant of a blob path; nil for any other name.
    static func parseBlob(_ path: String) -> (id: UUID, variant: BlobVariant)? {
        guard isBlob(path), let name = path.split(separator: "/").last else { return nil }
        let parts = name.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 3, parts[2] == "snc", let id = UUID(uuidString: String(parts[0])),
              let variant = BlobVariant(rawValue: String(parts[1])) else { return nil }
        return (id: id, variant: variant)
    }

    /// Written once and never changed by the app: a photo's or video's own bytes. Previews and thumbnails can be
    /// made again.
    static func isWriteOnce(_ path: String) -> Bool {
        guard let blob = parseBlob(path) else { return false }
        return blob.variant == .original || blob.variant == .livePhotoVideo
    }
}

// MARK: - What the open vault lists

/// The items the open vault lists, and the files each needs to be whole. Only an open vault can tell: a night run
/// has no key, so it has no listing.
struct MirrorVaultListing: Sendable, Equatable {
    var ids: Set<UUID>
    /// Paths of every original, and of every Live Photo's motion.
    var required: Set<String>

    init(ids: Set<UUID>, required: Set<String>) {
        self.ids = ids
        self.required = required
    }

    init(items: [MediaItem]) {
        ids = Set(items.map(\.id))
        required = Set(items.flatMap { item in Self.requiredVariants(of: item).map { variant in (id: item, variant: variant) } }
            .map { MirrorPaths.blob($0.id.id, $0.variant) })
    }

    static func requiredVariants(of item: MediaItem) -> [BlobVariant] {
        item.kind == .livePhoto ? [.original, .livePhotoVideo] : [.original]
    }

    /// One listing from before the files were read and one from after. An item listed at either moment is kept on
    /// the Mac; a file is only called missing when its item was listed at both, so an import or a purge going on
    /// at the same time isn't mistaken for damage.
    static func covering(_ before: MirrorVaultListing?, _ after: MirrorVaultListing?) -> MirrorVaultListing? {
        guard let before, let after else { return nil }
        return MirrorVaultListing(ids: before.ids.union(after.ids),
                                  required: before.required.intersection(after.required))
    }
}

// MARK: - Which vault a mirror belongs to

enum MirrorOwner {
    /// Tells one vault from another without a key: a hash of the public key every vault gets once, when it is
    /// created. Changing the PIN or the Recovery Key doesn't change it. nil when the file isn't a key file.
    static func fingerprint(ofKeysAt url: URL) -> String? {
        guard let file = try? VaultKeyFile.load(from: url), !file.intruderPublicKey.isEmpty else { return nil }
        return HarborHash.sha256Hex(of: file.intruderPublicKey)
    }

    /// Tells one paired Mac from another. Only a hash of the address and the pairing token is kept.
    static func macIdentity(_ pairing: HarborPairing) -> String {
        HarborHash.sha256Hex(of: Data("sanctum.mirror.mac\n\(pairing.hostAndPort.lowercased())\n\(pairing.token)".utf8))
    }
}

// MARK: - The record of the last run

/// What the last run left on one Mac, kept per slot in UserDefaults. A record made with another Mac says nothing
/// about this one, so `load` ignores it.
struct MirrorRecord: Codable, Equatable, Sendable {
    var mac: String
    /// The last run that left nothing behind.
    var lastSuccess: Date? = nil
    /// The last run that got to the end, whatever it had to leave.
    var lastPass: Date? = nil
    /// Bytes the Mac holds of this vault.
    var macBytes: Int64 = 0
    /// SHA-256 of the keys.json the Mac holds.
    var keysSHA256: String? = nil
    /// Files still to send; the next run tries them again.
    var waiting = 0
    /// Paths the Mac refuses for their size.
    var tooLarge: [String] = []
    /// Originals missing or changed on this iPhone, of which the Mac still has a good copy.
    var damaged = 0
    /// Originals the vault lists that neither side has.
    var lost = 0
    /// The vault looked emptier than the Mac's copy, so the Mac kept its own list.
    var keptMacIndex = false
    /// Files of removed items are still on the Mac: only an open vault can say they may go.
    var removalsWaiting = false

    static func key(for slot: VaultSlot) -> String { "mirror.record.\(slot.rawValue)" }

    static func load(slot: VaultSlot, mac: String, defaults: UserDefaults) -> MirrorRecord? {
        guard let data = defaults.data(forKey: key(for: slot)),
              let record = try? JSONDecoder().decode(MirrorRecord.self, from: data), record.mac == mac else { return nil }
        return record
    }

    func save(slot: VaultSlot, defaults: UserDefaults) {
        if let data = try? JSONEncoder().encode(self) { defaults.set(data, forKey: Self.key(for: slot)) }
    }

    /// Also removes the values builds before this record kept (`mirror.lastSuccess`, `mirror.bytes`).
    static func clear(slot: VaultSlot, defaults: UserDefaults) {
        defaults.removeObject(forKey: key(for: slot))
        defaults.removeObject(forKey: "mirror.lastSuccess.\(slot.rawValue)")
        defaults.removeObject(forKey: "mirror.bytes.\(slot.rawValue)")
    }

    /// What the owner should know when the Mac's copy isn't complete; nil when nothing was left behind.
    var gap: String? {
        var parts: [String] = []
        if keptMacIndex {
            parts.append("This vault looks emptier than the copy on your Mac, so your Mac's copy was left as it is.")
        }
        if waiting > 0 {
            parts.append("\(waiting) \(waiting == 1 ? "file is" : "files are") still to send. Mirror again with Sanctum open.")
        }
        if !tooLarge.isEmpty {
            parts.append("\(tooLarge.count) \(tooLarge.count == 1 ? "file is" : "files are") too big for the mirror (over 8 GB).")
        }
        if damaged > 0 {
            parts.append("\(damaged) \(damaged == 1 ? "original is" : "originals are") missing or damaged on this iPhone. Your Mac's copy was kept.")
        }
        if lost > 0 {
            parts.append("\(lost) \(lost == 1 ? "original is" : "originals are") missing on this iPhone, and your Mac doesn't have \(lost == 1 ? "it" : "them") either.")
        }
        return parts.isEmpty ? nil : parts.joined(separator: " ")
    }
}

// MARK: - What a run may do

/// What a mirror run has to do. Pure, so it is unit-testable.
struct MirrorPlan: Sendable, Equatable {
    var uploads: [MirrorLocalFile]
    var deletions: [String]
    var unreadable: Int
    /// Originals missing or changed here, of which the Mac's good copy stays.
    var damaged: [String] = []
    /// Originals the vault lists that neither side has.
    var lost: [String] = []
    /// The Mac keeps its own index.snc: the local one looks like it lost items.
    var keepsMacIndex = false
    /// Something could go from the Mac, but this run can't tell that it should.
    var removalsWaiting = false

    /// The difference between the two sides. Blobs first, then the index, then keys.json, so the Mac never holds
    /// an index that points at missing blobs. A run also applies `protecting(listing:local:remote:scanIsComplete:)`.
    static func make(local: [MirrorLocalFile], remote: [HarborFileEntry]) -> MirrorPlan {
        let remoteByPath = Dictionary(remote.map { ($0.path, $0) }, uniquingKeysWith: { first, _ in first })
        var unreadable = 0
        var uploads: [MirrorLocalFile] = []
        var damaged: [String] = []
        for file in local {
            guard let sha = file.sha256 else { unreadable += 1; continue }
            if let existing = remoteByPath[file.path] {
                if existing.sha256.lowercased() == sha, existing.size == file.size { continue }
                // An original never changes once sealed, so a different one that isn't longer is a damaged file.
                // A longer one replaces a copy that was sent while the file was still being written.
                if MirrorPaths.isWriteOnce(file.path), file.size <= existing.size {
                    damaged.append(file.path)
                    continue
                }
            }
            uploads.append(file)
        }
        uploads.sort { rank($0.path) == rank($1.path) ? $0.path < $1.path : rank($0.path) < rank($1.path) }

        let localPaths = Set(local.map(\.path))
        let localBlobCount = local.filter { MirrorPaths.isBlob($0.path) }.count
        var deletions = remote.map(\.path).filter { MirrorPaths.isBlob($0) && !localPaths.contains($0) }
        // An empty local listing next to a full remote one smells like a read failure, not a wish to wipe the Mac.
        if localBlobCount == 0, !deletions.isEmpty { deletions = [] }
        return MirrorPlan(uploads: uploads, deletions: deletions.sorted(), unreadable: unreadable, damaged: damaged.sorted())
    }

    /// The same plan without anything that could cost the Mac a good copy. A file leaves the Mac only when the
    /// open vault no longer lists its item and every local folder could be read; without a listing (a night run)
    /// nothing leaves. The Mac's index stays when the local one looks like it lost items.
    func protecting(listing: MirrorVaultListing?, local: [MirrorLocalFile], remote: [HarborFileEntry],
                    scanIsComplete: Bool) -> MirrorPlan {
        var plan = self
        let localPaths = Set(local.map(\.path))
        let remoteBlobs = remote.filter { MirrorPaths.isBlob($0.path) }
        let onlyOnMac = remoteBlobs.map(\.path).filter { !localPaths.contains($0) }

        if Self.looksLikeLoss(listing: listing, local: local, remote: remote) {
            plan.keepsMacIndex = true
            plan.uploads.removeAll { $0.path == MirrorPaths.index }
        }

        guard scanIsComplete, let listing, !plan.keepsMacIndex else {
            plan.deletions = []
            plan.removalsWaiting = !onlyOnMac.isEmpty
            return plan
        }
        plan.deletions = plan.deletions.filter { path in
            guard let blob = MirrorPaths.parseBlob(path) else { return true }
            return !listing.ids.contains(blob.id)
        }
        let remotePaths = Set(remote.map(\.path))
        let missing = listing.required.subtracting(localPaths)
        plan.damaged = Set(plan.damaged).union(missing.intersection(remotePaths)).sorted()
        plan.lost = missing.subtracting(remotePaths).sorted()
        return plan
    }

    /// True when the local index can't be trusted to replace the Mac's: no local photos next to a mirror that has
    /// some, an open vault that lists nothing (or far fewer photos than are stored next to it), or, on a night run
    /// that can't look inside, an index less than half the size of the Mac's.
    private static func looksLikeLoss(listing: MirrorVaultListing?, local: [MirrorLocalFile],
                                      remote: [HarborFileEntry]) -> Bool {
        guard remote.contains(where: { MirrorPaths.isBlob($0.path) }) else { return false }
        guard local.contains(where: { MirrorPaths.isBlob($0.path) }) else { return true }
        guard let listing else {
            guard let mine = local.first(where: { $0.path == MirrorPaths.index }),
                  let theirs = remote.first(where: { $0.path == MirrorPaths.index }) else { return false }
            return mine.size < theirs.size / 2
        }
        if listing.ids.isEmpty { return true }
        let stored = Set(local.compactMap { file -> UUID? in
            guard let blob = MirrorPaths.parseBlob(file.path), blob.variant == .original else { return nil }
            return blob.id
        })
        return stored.subtracting(listing.ids).count > max(10, listing.ids.count)
    }

    private static func rank(_ path: String) -> Int {
        if MirrorPaths.isBlob(path) { return 0 }
        if path == MirrorPaths.index { return 1 }
        return 2
    }
}
