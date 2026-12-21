import Foundation
import Observation
import Vision
import CryptoKit
import os

// MARK: - Feature print storage

/// Everything computed so far, read-only, for background comparisons.
/// `VNFeaturePrintObservation` is not marked Sendable, but Vision never mutates an observation after
/// producing it and `computeDistance` only reads both prints, so sharing these references read-only
/// across tasks is safe.
struct PrintSnapshot: @unchecked Sendable {
    let observations: [UUID: VNFeaturePrintObservation]
    let sharpness: [UUID: Float]

    func distance(_ lhs: UUID, _ rhs: UUID) -> Float? {
        guard let left = observations[lhs], let right = observations[rhs] else { return nil }
        return FeaturePrinter.distance(left, right)
    }
}

/// A decoded sidecar, produced off the main actor (same reasoning as `PrintSnapshot`).
struct LoadedPrints: @unchecked Sendable {
    var archived: [UUID: Data]
    var observations: [UUID: VNFeaturePrintObservation]
    var sharpness: [UUID: Float]
    var captioned: [UUID: IntelligenceSidecar.CaptionSource]
}

/// In-memory feature prints of one vault slot. Main-actor only; hand `snapshot()` to background work.
@MainActor
final class FeaturePrintIndex {
    private(set) var observations: [UUID: VNFeaturePrintObservation] = [:]
    private(set) var archived: [UUID: Data] = [:]
    private(set) var sharpness: [UUID: Float] = [:]
    var captioned: [UUID: IntelligenceSidecar.CaptionSource] = [:]
    /// Items Vision could not print this session (no preview, undecodable). Retried after the next unlock.
    private(set) var failed: Set<UUID> = []

    var count: Int { observations.count }

    func contains(_ id: UUID) -> Bool { observations[id] != nil }
    func hasFailed(_ id: UUID) -> Bool { failed.contains(id) }

    func insert(_ id: UUID, archivedPrint: Data, observation: VNFeaturePrintObservation, sharpness value: Float?) {
        observations[id] = observation
        archived[id] = archivedPrint
        if let value { sharpness[id] = value }
        failed.remove(id)
    }

    func markFailed(_ id: UUID) { failed.insert(id) }

    /// Forgets items that are no longer in the vault (purged). Returns true if anything was removed.
    @discardableResult
    func prune(keeping ids: Set<UUID>) -> Bool {
        let stale = Set(observations.keys).union(sharpness.keys).union(captioned.keys).subtracting(ids)
        guard !stale.isEmpty else { return false }
        for id in stale {
            observations.removeValue(forKey: id)
            archived.removeValue(forKey: id)
            sharpness.removeValue(forKey: id)
            captioned.removeValue(forKey: id)
        }
        failed.subtract(stale)
        return true
    }

    func distance(_ lhs: UUID, _ rhs: UUID) -> Float? {
        guard let left = observations[lhs], let right = observations[rhs] else { return nil }
        return FeaturePrinter.distance(left, right)
    }

    func snapshot() -> PrintSnapshot {
        PrintSnapshot(observations: observations, sharpness: sharpness)
    }

    func sidecar() -> IntelligenceSidecar {
        IntelligenceSidecar(featurePrintRevision: FeaturePrinter.revision,
                            prints: archived,
                            sharpness: sharpness,
                            captioned: captioned)
    }

    func load(_ loaded: LoadedPrints) {
        archived = loaded.archived
        observations = loaded.observations
        sharpness = loaded.sharpness
        captioned = loaded.captioned
        failed = []
    }

    func clear() {
        observations = [:]
        archived = [:]
        sharpness = [:]
        captioned = [:]
        failed = []
    }
}

// MARK: - Engine

/// Drives the on-device intelligence work for one unlocked vault slot: feature prints (incremental,
/// low priority, in batches, cancellable), then captions + synonyms merged into search tokens.
/// Holds the store weakly so it never keeps a locked vault alive.
@MainActor
@Observable
final class IntelligenceEngine {
    enum Phase: Equatable, Sendable {
        case idle, loading, printing, captioning, finished
    }

    private(set) var phase: Phase = .idle
    /// Items that can be analysed (not trashed, not audio, not break-in photos).
    private(set) var eligibleCount = 0
    /// Eligible items that already have a feature print.
    private(set) var printedCount = 0
    /// Items enriched by the captioner since unlock.
    private(set) var captionedThisSession = 0
    private(set) var isLoaded = false
    /// True when the last captioning pass used Apple Intelligence.
    private(set) var usedLanguageModel = false
    /// Bumped whenever the set of prints changes; views use it as a `.task(id:)` key.
    private(set) var revision = 0

    var isWorking: Bool { phase == .loading || phase == .printing || phase == .captioning }
    var progress: Double {
        guard eligibleCount > 0 else { return 1 }
        return min(1, Double(printedCount) / Double(eligibleCount))
    }

    @ObservationIgnored private weak var store: VaultStore?
    @ObservationIgnored let slotDirectory: URL
    @ObservationIgnored private let sidecarURL: URL
    @ObservationIgnored private let sidecarKey: SymmetricKey
    @ObservationIgnored let index = FeaturePrintIndex()
    /// Set while a screen that shows this engine's progress is open (Clean Up). Prints then run at
    /// user-initiated priority instead of background, so the person isn't left watching "0 of 35";
    /// iOS throttles background work hard, and can pause it in Low Power Mode.
    @ObservationIgnored var isWatched = false
    @ObservationIgnored private var workTask: Task<Void, Never>?
    @ObservationIgnored private var workToken = UUID()
    @ObservationIgnored private var loadTask: Task<Void, Never>?
    @ObservationIgnored private var savingTask: Task<Void, Never>?
    @ObservationIgnored private var unsavedChanges = 0
    @ObservationIgnored private var isShutDown = false

    private static let batchSize = 6
    private static let saveEvery = 96
    private static let maxRounds = 12
    private static let roundPause: Duration = .seconds(20)
    private nonisolated static let logger = Logger(subsystem: "app.sanctum", category: "intelligence")

    init(store: VaultStore) {
        self.store = store
        slotDirectory = store.session.directory
        sidecarURL = IntelligenceVault.url(inSlotDirectory: store.session.directory)
        sidecarKey = IntelligenceVault.key(for: store.session.masterKey)
    }

    func isAttached(to store: VaultStore) -> Bool {
        !isShutDown && self.store === store
    }

    // MARK: Public control

    /// Starts the background pass if it is not already running. Captions follow the vault's
    /// "search indexing" setting; feature prints always run when this is called.
    func start(captions: Bool = true) {
        guard !isShutDown, workTask == nil, let store, store.isLoaded else { return }
        let token = UUID()
        workToken = token
        workTask = Task(priority: .background) { [weak self] in
            await self?.run(captions: captions)
            guard let self, self.workToken == token else { return }
            self.workTask = nil
        }
    }

    /// Stops background work (keeps what was computed; it is saved).
    func cancel() {
        workTask?.cancel()
        workTask = nil
        if isWorking { phase = .idle }
        Task { [weak self] in await self?.saveNow() }
    }

    /// Called on lock: stops work, writes what is unsaved, then drops every print from memory.
    func shutDown() {
        guard !isShutDown else { return }
        isShutDown = true
        workTask?.cancel()
        workTask = nil
        loadTask?.cancel()
        if isLoaded, unsavedChanges > 0 {
            let sidecar = index.sidecar()
            let url = sidecarURL
            let key = sidecarKey
            let previous = savingTask
            Task.detached(priority: .utility) {
                await previous?.value
                Self.writeSidecar(sidecar, to: url, key: key)
            }
        }
        unsavedChanges = 0
        index.clear()
        isLoaded = false
        phase = .idle
        revision += 1
        store = nil
    }

    // MARK: Queries

    /// Up to `limit` items that look most like `id` (closest first). Empty until `id` has a print.
    func similar(to id: UUID, limit: Int) -> [UUID] {
        guard let store, index.contains(id) else { return [] }
        let candidates = eligibleItems(in: store).map(\.id)
        let snapshot = index.snapshot()
        return SimilarFinder.nearest(to: id, among: candidates, limit: limit,
                                     distance: { snapshot.distance($0, $1) })
            .map(\.id)
    }

    /// Makes sure `id` has a print (computing just that one if needed), then returns similar items.
    func similarEnsuringPrint(to id: UUID, limit: Int) async -> [UUID] {
        await loadIfNeeded()
        if !index.contains(id) { await printItems([id]) }
        guard let store, index.contains(id) else { return [] }
        let candidates = eligibleItems(in: store).map(\.id)
        let snapshot = index.snapshot()
        let nearest = await Task.detached(priority: .userInitiated) {
            SimilarFinder.nearest(to: id, among: candidates, limit: limit,
                                  distance: { snapshot.distance($0, $1) })
        }.value
        return nearest.map(\.id)
    }

    /// Exact duplicates and bursts among everything printed so far. Runs off the main actor.
    func duplicateGroups() async -> [DuplicateGroup] {
        await loadIfNeeded()
        guard let store else { return [] }
        let snapshot = index.snapshot()
        let candidates = eligibleItems(in: store)
            .filter { snapshot.observations[$0.id] != nil }
            .map { DuplicateCandidate(item: $0, sharpness: snapshot.sharpness[$0.id]) }
        return await Task.detached(priority: .userInitiated) {
            DuplicateFinder.groups(candidates: candidates, distance: { snapshot.distance($0, $1) })
        }.value
    }

    /// Suggested keeper for an arbitrary set of items, using what the index knows about sharpness.
    func bestOf(_ ids: [UUID]) -> UUID? {
        guard let store else { return ids.first }
        let candidates = ids.compactMap { id in
            store.item(id: id).map { DuplicateCandidate(item: $0, sharpness: index.sharpness[id]) }
        }
        return DuplicateFinder.bestOf(candidates)
    }

    // MARK: Work loop

    private func run(captions: Bool) async {
        await loadIfNeeded()
        for _ in 0..<Self.maxRounds {
            if Task.isCancelled || isShutDown { break }
            await printPending()
            if Task.isCancelled || isShutDown { break }
            var waitingForSearchIndex = false
            if captions, let store, store.settings.searchIndexingEnabled {
                waitingForSearchIndex = await captionPending()
            }
            await saveNow()
            guard waitingForSearchIndex, !Task.isCancelled else { break }
            // Some items still wait for the search indexer's Vision tokens; come back for them.
            phase = .idle
            try? await Task.sleep(for: Self.roundPause)
        }
        if !isShutDown, !Task.isCancelled { phase = .finished }
    }

    private func eligibleItems(in store: VaultStore) -> [MediaItem] {
        store.allItems.filter { !$0.isTrashed && $0.kind != .audio && $0.source != .intruder }
    }

    private func printPending() async {
        guard let store else { return }
        if index.prune(keeping: Set(store.allItems.map(\.id))) {
            unsavedChanges += 1
            revision += 1
        }
        let eligible = eligibleItems(in: store)
        eligibleCount = eligible.count
        let pending = eligible.map(\.id).filter { !index.contains($0) && !index.hasFailed($0) }
        printedCount = eligible.count - pending.count
        guard !pending.isEmpty else { return }
        phase = .printing
        for start in stride(from: 0, to: pending.count, by: Self.batchSize) {
            if Task.isCancelled || isShutDown { return }
            let batch = Array(pending[start..<min(start + Self.batchSize, pending.count)])
            let added = await printItems(batch)
            printedCount += added
            if unsavedChanges >= Self.saveEvery { await saveNow() }
            await Task.yield()
        }
    }

    /// Prints `ids` (decrypting previews here, Vision in a detached background task). Returns how many
    /// new prints were added.
    @discardableResult
    private func printItems(_ ids: [UUID]) async -> Int {
        guard let store else { return 0 }
        var inputs: [(id: UUID, data: Data)] = []
        for id in ids {
            guard let item = store.item(id: id), item.kind != .audio else { continue }
            if let data = await previewData(for: id, store: store) {
                inputs.append((id: id, data: data))
            } else {
                index.markFailed(id)
            }
            if Task.isCancelled || isShutDown { return 0 }
        }
        guard !inputs.isEmpty else { return 0 }
        let snapshot = inputs
        let priority: TaskPriority = isWatched ? .userInitiated : .background
        let results: [(id: UUID, fingerprint: ImageFingerprint)] = await Task.detached(priority: priority) {
            var output: [(id: UUID, fingerprint: ImageFingerprint)] = []
            output.reserveCapacity(snapshot.count)
            for input in snapshot {
                let fingerprint: ImageFingerprint = autoreleasepool {
                    FeaturePrinter.fingerprint(imageData: input.data)
                }
                output.append((id: input.id, fingerprint: fingerprint))
            }
            return output
        }.value
        guard !isShutDown else { return 0 }

        var added = 0
        for result in results {
            guard let archived = result.fingerprint.archivedPrint,
                  let observation = FeaturePrinter.unarchive(archived) else {
                index.markFailed(result.id)
                continue
            }
            index.insert(result.id, archivedPrint: archived, observation: observation,
                         sharpness: result.fingerprint.sharpness)
            added += 1
        }
        if added > 0 {
            unsavedChanges += added
            revision += 1
        }
        return added
    }

    private func previewData(for id: UUID, store: VaultStore) async -> Data? {
        if let preview = try? await store.decryptedData(for: id, variant: .preview) { return preview }
        return try? await store.decryptedData(for: id, variant: .thumbnail)
    }

    /// Returns true when some items are still waiting for the search indexer.
    private func captionPending() async -> Bool {
        guard let store else { return false }
        let modelReady = Captioner.isLanguageModelAvailable
        var waiting = false
        var pending: [UUID] = []
        for item in eligibleItems(in: store) {
            guard item.isSearchIndexed else {
                waiting = true
                continue
            }
            switch index.captioned[item.id] {
            case .some(.languageModel):
                continue
            case .some(.embedding):
                if modelReady { pending.append(item.id) }
            case .none:
                pending.append(item.id)
            }
        }
        guard !pending.isEmpty else { return waiting }
        phase = .captioning

        for id in pending {
            if Task.isCancelled || isShutDown { return false }
            guard let current = self.store, let item = current.item(id: id), !item.isTrashed else { continue }
            let useModel = modelReady && Self.deviceAllowsHeavyWork
            usedLanguageModel = useModel
            let result = await Captioner.caption(CaptionInput(item: item), preferLanguageModel: useModel)
            if Task.isCancelled || isShutDown { return false }
            // Re-read: the item may have changed (favourite, caption, indexer) while we waited.
            guard let latestStore = self.store, var latest = latestStore.item(id: id) else { continue }
            var changed = false
            let merged = IntelligenceText.unique(latest.searchTokens + result.keywords)
            if merged != latest.searchTokens {
                latest.searchTokens = merged
                changed = true
            }
            if let caption = result.caption,
               (latest.caption ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                latest.caption = caption
                changed = true
            }
            if changed { latestStore.update(latest) }
            // A model caption is final; an embedding-only pass is upgraded once Apple Intelligence is ready.
            if index.captioned[id] != .languageModel {
                index.captioned[id] = result.source
            }
            captionedThisSession += 1
            unsavedChanges += 1
            if unsavedChanges >= Self.saveEvery { await saveNow() }
        }
        return waiting
    }

    /// The language model is skipped in Low Power Mode and when the phone is already hot.
    private static var deviceAllowsHeavyWork: Bool {
        let info = ProcessInfo.processInfo
        if info.isLowPowerModeEnabled { return false }
        switch info.thermalState {
        case .serious, .critical: return false
        default: return true
        }
    }

    // MARK: Persistence

    func loadIfNeeded() async {
        if isLoaded || isShutDown { return }
        if let loadTask {
            await loadTask.value
            return
        }
        let previousPhase = phase
        phase = .loading
        let url = sidecarURL
        let key = sidecarKey
        let task = Task { [weak self] in
            let loaded: LoadedPrints? = await Task.detached(priority: .utility) {
                Self.readSidecar(at: url, key: key)
            }.value
            guard let self, !self.isShutDown else { return }
            if let loaded { self.index.load(loaded) }
            self.isLoaded = true
            self.revision += 1
        }
        loadTask = task
        await task.value
        loadTask = nil
        if phase == .loading { phase = previousPhase }
    }

    func saveNow() async {
        guard isLoaded, !isShutDown, unsavedChanges > 0 else { return }
        if let previous = savingTask { await previous.value }
        guard isLoaded, !isShutDown, unsavedChanges > 0 else { return }
        let sidecar = index.sidecar()
        let url = sidecarURL
        let key = sidecarKey
        unsavedChanges = 0
        let task = Task.detached(priority: .utility) {
            Self.writeSidecar(sidecar, to: url, key: key)
        }
        savingTask = task
        await task.value
        if savingTask == task { savingTask = nil }
    }

    private nonisolated static func readSidecar(at url: URL, key: SymmetricKey) -> LoadedPrints? {
        do {
            guard let sidecar = try IntelligenceVault.read(from: url, key: key) else { return nil }
            guard sidecar.version == IntelligenceSidecar.currentVersion,
                  sidecar.featurePrintRevision == FeaturePrinter.revision else {
                // Prints from another Vision revision are not comparable; keep only caption bookkeeping.
                return LoadedPrints(archived: [:], observations: [:], sharpness: [:], captioned: sidecar.captioned)
            }
            var archived: [UUID: Data] = [:]
            var observations: [UUID: VNFeaturePrintObservation] = [:]
            for (id, data) in sidecar.prints {
                autoreleasepool {
                    if let observation = FeaturePrinter.unarchive(data) {
                        archived[id] = data
                        observations[id] = observation
                    }
                }
            }
            return LoadedPrints(archived: archived, observations: observations,
                                sharpness: sidecar.sharpness, captioned: sidecar.captioned)
        } catch {
            // Damaged or from another key: it only holds derived data, so start over.
            logger.error("Intelligence sidecar unreadable, rebuilding: \(String(describing: type(of: error)), privacy: .public)")
            IntelligenceVault.remove(at: url)
            return nil
        }
    }

    private nonisolated static func writeSidecar(_ sidecar: IntelligenceSidecar, to url: URL, key: SymmetricKey) {
        do {
            try IntelligenceVault.write(sidecar, to: url, key: key)
        } catch {
            logger.error("Intelligence sidecar save failed: \(String(describing: type(of: error)), privacy: .public)")
        }
    }
}

// MARK: - Session registry

/// Owns the engine of the currently unlocked slot. One engine at a time; replaced when the store changes.
@MainActor
final class IntelligenceCenter {
    static let shared = IntelligenceCenter()

    private(set) var engine: IntelligenceEngine?

    private init() {}

    /// The engine for `store`, created on first use. Safe to call from a view body (no observable writes
    /// on the new engine; an old engine is shut down on the next main-actor turn).
    func engine(for store: VaultStore) -> IntelligenceEngine {
        if let engine, engine.isAttached(to: store) { return engine }
        if let old = engine {
            Task { @MainActor in old.shutDown() }
        }
        let fresh = IntelligenceEngine(store: store)
        engine = fresh
        return fresh
    }

    func shutDown() {
        engine?.shutDown()
        engine = nil
        SynonymExpander.shared.purge()
    }
}

/// The three hooks the app shell calls (see docs/integration/INTEGRATION-intelligence.md).
@MainActor
enum Intelligence {
    /// After unlock (once the store is loaded): starts background feature prints and captions.
    static func start(store: VaultStore) {
        IntelligenceCenter.shared.engine(for: store).start(captions: store.settings.searchIndexingEnabled)
    }

    /// On lock / erase: stops work, saves, and wipes prints and caches from memory.
    static func stop() {
        IntelligenceCenter.shared.shutDown()
    }

    static func engine(for store: VaultStore) -> IntelligenceEngine {
        IntelligenceCenter.shared.engine(for: store)
    }
}
