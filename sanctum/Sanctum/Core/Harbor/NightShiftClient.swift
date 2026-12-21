// Night shift: the Mac restyles selected photos through Draw Things overnight and seals each result to this
// vault's inbox public key. Inputs leave as preview JPEGs (long edge ≤ 1536) over Tailscale and are held in
// Harbor's memory only.

import Foundation
import ImageIO
import UniformTypeIdentifiers
import os

private let nightShiftLogger = Logger(subsystem: "app.sanctum", category: "night-shift")

struct NightShiftStyle: Identifiable, Hashable, Sendable {
    var id: String
    var name: String
    var blurb: String
    var symbol: String
    var prompt: String
    var negativePrompt: String
    var strength: Double
    var steps: Int
    var guidance: Double
    /// Two colours ("#RRGGBB") for the gallery swatch.
    var swatch: (String, String)

    static func == (lhs: NightShiftStyle, rhs: NightShiftStyle) -> Bool { lhs.id == rhs.id }
    func hash(into hasher: inout Hasher) { hasher.combine(id) }

    private static let commonNegative = "blurry, lowres, deformed hands, extra fingers, watermark, signature, text, jpeg artifacts"

    static let presets: [NightShiftStyle] = [
        NightShiftStyle(id: "film400", name: "Film 400", blurb: "Warm grain, soft halation",
                        symbol: "film", prompt: "35mm film still, Kodak Portra 400, soft natural grain, gentle halation, warm skin tones",
                        negativePrompt: commonNegative, strength: 0.38, steps: 24, guidance: 5.5,
                        swatch: ("#C98B5B", "#3B2A22")),
        NightShiftStyle(id: "oil", name: "Oil painting", blurb: "Impasto brushwork",
                        symbol: "paintbrush.pointed", prompt: "oil painting on canvas, visible impasto brushstrokes, rich layered pigments, gallery lighting",
                        negativePrompt: commonNegative, strength: 0.62, steps: 30, guidance: 7,
                        swatch: ("#8E5B2E", "#1F2B3A")),
        NightShiftStyle(id: "watercolour", name: "Watercolour", blurb: "Washes that bleed",
                        symbol: "drop", prompt: "delicate watercolour painting, wet-on-wet washes, soft bleeding edges, cold-press paper texture",
                        negativePrompt: commonNegative, strength: 0.58, steps: 28, guidance: 6.5,
                        swatch: ("#7FB3C8", "#E8D9C4")),
        NightShiftStyle(id: "noir", name: "Noir", blurb: "Hard light, deep shadow",
                        symbol: "moon.stars", prompt: "black and white film noir photograph, deep shadows, high contrast, venetian blind light, 1940s",
                        negativePrompt: commonNegative + ", colour", strength: 0.45, steps: 24, guidance: 6,
                        swatch: ("#D9D9D9", "#111111")),
        NightShiftStyle(id: "anime", name: "Anime cel", blurb: "Clean lines, flat colour",
                        symbol: "sparkles", prompt: "anime cel shading, clean confident line art, flat vibrant colours, painted studio background",
                        negativePrompt: commonNegative + ", photorealistic", strength: 0.6, steps: 28, guidance: 7,
                        swatch: ("#F28DB2", "#4B6CD9")),
        NightShiftStyle(id: "tealamber", name: "Teal & amber", blurb: "Cinematic grade",
                        symbol: "camera.aperture", prompt: "cinematic film still, teal and amber colour grade, anamorphic lens, shallow depth of field",
                        negativePrompt: commonNegative, strength: 0.4, steps: 24, guidance: 5.5,
                        swatch: ("#1E7A80", "#E3A04F")),
        NightShiftStyle(id: "pencil", name: "Pencil sketch", blurb: "Graphite cross-hatching",
                        symbol: "pencil.and.scribble", prompt: "graphite pencil sketch, fine cross-hatching, paper grain, hand-drawn study",
                        negativePrompt: commonNegative + ", colour", strength: 0.65, steps: 28, guidance: 7,
                        swatch: ("#BDBDBD", "#4A4A4A")),
        NightShiftStyle(id: "studio", name: "Studio portrait", blurb: "Softbox, seamless backdrop",
                        symbol: "person.crop.square", prompt: "professional studio portrait, large softbox lighting, seamless backdrop, crisp detail, flattering light",
                        negativePrompt: commonNegative, strength: 0.35, steps: 26, guidance: 5.5,
                        swatch: ("#E7C895", "#2A2A30")),
    ]

    /// `intensity` 0…1 (0.5 = the preset as designed) nudges denoising strength ±0.2.
    func jobStyle(intensity: Double) -> HarborJobStyle {
        let clamped = min(max(intensity, 0), 1)
        let adjusted = min(max(strength + (clamped - 0.5) * 0.4, 0.1), 0.9)
        return HarborJobStyle(prompt: prompt, negativePrompt: negativePrompt,
                              strength: (adjusted * 100).rounded() / 100,
                              steps: steps, guidance: guidance, seed: -1, model: "")
    }
}

/// A job this iPhone started, remembered across launches (per slot) until its results are collected.
struct NightShiftJobRecord: Codable, Identifiable, Hashable, Sendable {
    var id: String          // Harbor job id
    var styleID: String
    var itemCount: Int
    var submittedAt: Date

    var style: NightShiftStyle? { NightShiftStyle.presets.first { $0.id == styleID } }
}

enum NightShiftError: Error, LocalizedError, Equatable {
    case nothingToSend
    case noInboxKey
    case drawThingsMissing

    var errorDescription: String? {
        switch self {
        case .nothingToSend: return "None of these can be restyled. Night shift works on photos."
        case .noInboxKey: return "Sanctum couldn't read this vault's inbox key."
        case .drawThingsMissing: return "Draw Things isn't running on your Mac. Open it and turn on its API server."
        }
    }
}

@MainActor
enum NightShiftClient {
    static let maxItemsPerJob = 40
    static let maxLongEdge = 1536

    // MARK: Jobs on record

    static func jobs(for slot: VaultSlot) -> [NightShiftJobRecord] {
        guard let data = UserDefaults.standard.data(forKey: key(slot)),
              let jobs = try? JSONDecoder().decode([NightShiftJobRecord].self, from: data) else { return [] }
        return jobs
    }

    static func forget(_ jobID: String, slot: VaultSlot) {
        save(jobs(for: slot).filter { $0.id != jobID }, slot: slot)
    }

    private static func remember(_ job: NightShiftJobRecord, slot: VaultSlot) {
        var all = jobs(for: slot).filter { $0.id != job.id }
        all.insert(job, at: 0)
        save(Array(all.prefix(20)), slot: slot)
    }

    private static func save(_ jobs: [NightShiftJobRecord], slot: VaultSlot) {
        if let data = try? JSONEncoder().encode(jobs) {
            UserDefaults.standard.set(data, forKey: key(slot))
        }
    }

    private static func key(_ slot: VaultSlot) -> String { "nightshift.jobs.\(slot.rawValue)" }

    /// Drops one slot's job list (removing the decoy). Other slots keep theirs.
    static func forgetAll(slot: VaultSlot) {
        UserDefaults.standard.removeObject(forKey: key(slot))
    }

    /// Erase everything: drops every slot's job list.
    static func forgetAll() {
        for slot in VaultSlot.allCases { forgetAll(slot: slot) }
    }

    // MARK: Building and submitting

    /// Items Night shift can take (photos, stills of Live Photos, GIF first frames).
    static func eligibleIDs(_ ids: [UUID], store: VaultStore) -> [UUID] {
        ids.filter { id in
            guard let item = store.item(id: id), !item.isTrashed else { return false }
            return item.kind == .photo || item.kind == .livePhoto || item.kind == .gif
        }
    }

    /// Preview JPEGs, long edge ≤ 1536, re-encoded (no EXIF/GPS travels), decoded off the main actor.
    static func buildItems(itemIDs: [UUID], store: VaultStore) async -> [HarborJobItem] {
        var items: [HarborJobItem] = []
        for id in eligibleIDs(itemIDs, store: store).prefix(maxItemsPerJob) {
            if Task.isCancelled { break }
            var source: Data? = try? await store.decryptedData(for: id, variant: .preview)
            if source == nil, store.item(id: id)?.kind == .photo {
                source = try? await store.originalData(for: id)
            }
            guard let source else { continue }
            let edge = maxLongEdge
            let jpeg = await Task.detached(priority: .userInitiated) {
                Self.reencodeJPEG(source, maxLongEdge: edge)
            }.value
            if let jpeg { items.append(HarborJobItem(id: id, jpegBase64: jpeg.base64EncodedString())) }
        }
        return items
    }

    /// Builds and submits a job. Throws `HarborError.notPaired` when there's no Mac.
    static func submit(style: NightShiftStyle, intensity: Double, itemIDs: [UUID],
                       store: VaultStore) async throws -> NightShiftJobRecord {
        // Bound to the vault open now: its own Mac, mirror id and job list, even if the upload outlasts it.
        let slot = store.session.slot
        guard let client = HarborClient.paired(slot: slot) else { throw HarborError.notPaired }
        guard let publicKey = InboxKeys.publicKey(slotDirectory: store.session.directory) else {
            throw NightShiftError.noInboxKey
        }
        let items = await buildItems(itemIDs: itemIDs, store: store)
        try Task.checkCancellation()
        guard !items.isEmpty else { throw NightShiftError.nothingToSend }

        let vault = HarborVaultID.ensure(for: slot)
        let request = HarborJobRequest(vault: vault,
                                       recipientPublicKey: publicKey.base64EncodedString(),
                                       style: style.jobStyle(intensity: intensity),
                                       items: items)
        let jobID = try await client.submitJob(request)
        let record = NightShiftJobRecord(id: jobID, styleID: style.id, itemCount: items.count, submittedAt: Date())
        remember(record, slot: slot)
        nightShiftLogger.info("Night shift job submitted with \(items.count, privacy: .public) items")
        return record
    }

    /// The job's status on `slot`'s Mac (the one it was submitted to).
    static func status(jobID: String, slot: VaultSlot) async throws -> HarborJobStatus {
        guard let client = HarborClient.paired(slot: slot) else { throw HarborError.notPaired }
        return try await client.jobStatus(jobID)
    }

    static func cancel(jobID: String, slot: VaultSlot) async throws {
        guard let client = HarborClient.paired(slot: slot) else { throw HarborError.notPaired }
        try await client.cancelJob(jobID)
        forget(jobID, slot: slot)
    }

    /// Pulls sealed results from Harbor into the vault. Returns the number imported, or 0 at once while another
    /// import (the post-unlock one) is walking the same inbox: `InboxImporter.importPending` admits one at a time.
    static func collectResults(store: VaultStore) async -> Int {
        guard let keys = InboxKeys.forSession(store.session) else { return 0 }
        return await InboxImporter.importPending(store: store, inboxPrivateKey: keys.privateKey,
                                                 harbor: HarborClient.paired(slot: store.session.slot))
    }

    // MARK: Image work (off the main actor)

    /// Scales the photo down and re-encodes it as a fresh JPEG. The CGImage a thumbnail gives back carries pixels
    /// only (orientation already applied), and the destination gets no properties but the quality, so EXIF, GPS,
    /// TIFF (camera make and model), IPTC and XMP never reach the Mac. NightShiftMetadataTests checks this.
    nonisolated static func reencodeJPEG(_ data: Data, maxLongEdge: Int, quality: Double = 0.86) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: maxLongEdge,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(output as CFMutableData, UTType.jpeg.identifier as CFString, 1, nil) else {
            return nil
        }
        CGImageDestinationAddImage(destination, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return output as Data
    }
}
