// The Multiverse engine: fans one prompt (and an optional source photo) out to up to four ready Studio
// providers at once, streams each universe's state as it changes, keeps the winner in the vault, and forks a
// universe (its output becomes the next generation's input).
//
// Privacy: with a source photo attached, every selected cloud provider receives it. The session refuses to
// launch until the user has consented to those exact services for this photo (`needsConsent`); on-device and
// "your Mac" universes are selected first by default. Nothing is written to disk until Keep. Prompts are
// never persisted and never logged.

import SwiftUI
import UIKit
import Observation
import os

@MainActor
@Observable
final class MultiverseSession {
    static let maxUniverses = 4

    let seedItemID: UUID?
    /// Every registered provider, in registry order.
    let providers: [any StudioProvider]

    // MARK: Draft (what the next Generate sends)

    var prompt: String = ""
    var aspect: StudioAspect = .square
    private(set) var source: MultiverseSource?
    private(set) var isLoadingSource = false
    /// Chosen provider ids, in picker order. At most `maxUniverses`.
    private(set) var selectedProviderIDs: [String] = []
    /// Provider id → model id chosen from the chip's menu (else the first suitable model).
    private(set) var modelOverrides: [String: String] = [:]
    /// Providers whose keys / hosts are configured. Read once at start and on `refreshReadiness()`.
    private(set) var readyProviderIDs: Set<String> = []
    /// Cloud providers the user agreed to send the current photo to. Emptied by `replaceSource(with:)`.
    private(set) var consentedCloudProviderIDs: Set<String> = []

    // MARK: History

    /// Every generation, oldest first. Forks always append, so nothing is lost.
    private(set) var generations: [MultiverseGeneration] = []
    var currentGenerationID: UUID?
    /// Bumped whenever a fan-out starts; the screen plays its portal animation on change.
    private(set) var launchCount = 0
    /// Latest transient message for the screen's toast.
    private(set) var notice: MultiverseNotice?

    private let taskBag = MultiverseTaskBag()
    /// Set when a fork waits for consent, so the eventual Generate still records it as a fork.
    @ObservationIgnored private var pendingOrigin: MultiverseOrigin?
    @ObservationIgnored private var didConfigure = false
    @ObservationIgnored private var didLoadSeed = false
    private let logger = Logger(subsystem: "app.sanctum", category: "multiverse")

    /// `providers` comes from `StudioProviders.all(for:)` with the open vault's slot.
    init(seedItemID: UUID?, providers: [any StudioProvider]) {
        self.seedItemID = seedItemID
        self.providers = providers
    }

    // MARK: Derived

    /// What every universe of the next generation does.
    var capability: StudioCapability { source == nil ? .textToImage : .editImage }

    /// Providers that can serve `capability`: on-device first, then your Mac, then cloud (registry order within).
    var candidateProviders: [any StudioProvider] {
        let capability = self.capability
        let capable = providers.filter { provider in
            provider.models.contains { $0.capabilities.contains(capability) }
        }
        return capable.enumerated()
            .sorted { lhs, rhs in
                let left = lhs.element.locality.multiverseRank
                let right = rhs.element.locality.multiverseRank
                return left == right ? lhs.offset < rhs.offset : left < right
            }
            .map { $0.element }
    }

    var selectedProviders: [any StudioProvider] {
        let candidates = candidateProviders
        return selectedProviderIDs.compactMap { id in candidates.first { $0.id == id } }
    }

    func isReady(_ providerID: String) -> Bool { readyProviderIDs.contains(providerID) }
    func isSelected(_ providerID: String) -> Bool { selectedProviderIDs.contains(providerID) }

    func suitableModels(for provider: any StudioProvider) -> [StudioModel] {
        Self.models(of: provider, for: capability)
    }

    /// The model the provider's universe will use next.
    func model(for provider: any StudioProvider) -> StudioModel? {
        model(for: provider, capability: capability)
    }

    /// Selected cloud providers that would receive the current photo.
    var cloudPhotoRecipients: [any StudioProvider] {
        guard source != nil else { return [] }
        return selectedProviders.filter { $0.locality == .cloud }
    }

    /// Selected "your Mac" providers that would receive the current photo over the user's own network.
    var computerPhotoRecipients: [any StudioProvider] {
        guard source != nil else { return [] }
        return selectedProviders.filter { $0.locality == .yourComputer }
    }

    /// True while a cloud service would receive the photo without the user's go-ahead.
    var needsConsent: Bool {
        let recipients = Set(cloudPhotoRecipients.map { $0.id })
        return !recipients.isEmpty && !recipients.isSubset(of: consentedCloudProviderIDs)
    }

    /// Display names of the cloud services that would receive the photo, e.g. "OpenAI and Gemini".
    var cloudRecipientNames: String {
        cloudPhotoRecipients.map { $0.displayName }.formatted(.list(type: .and))
    }

    var trimmedPrompt: String { prompt.trimmingCharacters(in: .whitespacesAndNewlines) }

    var currentGeneration: MultiverseGeneration? {
        guard let currentGenerationID else { return generations.last }
        return generations.first { $0.id == currentGenerationID } ?? generations.last
    }

    /// Any universe in any generation still queued or running.
    var isRunning: Bool { generations.contains { $0.isRunning } }

    var isCurrentGenerationRunning: Bool { currentGeneration?.isRunning ?? false }

    var canGenerate: Bool {
        !trimmedPrompt.isEmpty && !selectedProviders.isEmpty && !needsConsent && !isLoadingSource
            && !isCurrentGenerationRunning
    }

    /// Why Generate is unavailable, for the hint under the prompt bar (nil when it is available).
    var generateBlocker: String? {
        if isLoadingSource { return nil }
        if candidateProviders.filter({ isReady($0.id) }).isEmpty {
            return source == nil
                ? "No image maker is set up yet. Add a key or your Mac in Studio settings."
                : "No photo editor is set up yet. Add a key or your Mac in Studio settings."
        }
        if selectedProviders.isEmpty { return "Pick at least one universe." }
        if needsConsent { return "Allow sending the photo to \(cloudRecipientNames), or turn those universes off." }
        if trimmedPrompt.isEmpty { return source == nil ? "Describe an image." : "Describe the change." }
        return nil
    }

    // MARK: Setup

    /// Reads provider readiness and picks the default universes. Idempotent.
    func configure() {
        guard !didConfigure else { return }
        didConfigure = true
        refreshReadiness()
        applyDefaultSelection()
    }

    /// Loads `seedItemID` as the source photo once a store is available.
    func loadSeedIfNeeded(store: VaultStore) async {
        guard !didLoadSeed, let seedItemID else { return }
        didLoadSeed = true
        await loadSource(itemID: seedItemID, store: store)
    }

    /// Re-reads which providers are configured (call after Studio settings close).
    func refreshReadiness() {
        readyProviderIDs = Set(providers.filter { $0.isReady() }.map { $0.id })
        pruneSelection()
    }

    // MARK: Draft editing

    func toggle(_ providerID: String) {
        if let index = selectedProviderIDs.firstIndex(of: providerID) {
            selectedProviderIDs.remove(at: index)
            Haptics.tap()
            return
        }
        guard isReady(providerID), candidateProviders.contains(where: { $0.id == providerID }) else {
            Haptics.warning()
            post("Set this one up in Studio settings first.")
            return
        }
        guard selectedProviderIDs.count < Self.maxUniverses else {
            Haptics.warning()
            post("Up to four universes at once.")
            return
        }
        selectedProviderIDs.append(providerID)
        sortSelection()
        Haptics.tap()
    }

    func chooseModel(_ modelID: String, for providerID: String) {
        modelOverrides[providerID] = modelID
        Haptics.tap()
    }

    /// Agrees (or withdraws agreement) to send the current photo to the selected cloud services.
    func toggleConsent() {
        let recipients = Set(cloudPhotoRecipients.map { $0.id })
        guard !recipients.isEmpty else { return }
        if recipients.isSubset(of: consentedCloudProviderIDs) {
            consentedCloudProviderIDs.subtract(recipients)
        } else {
            consentedCloudProviderIDs.formUnion(recipients)
        }
        Haptics.tap()
    }

    /// Uses a vault photo as the source. A new photo always needs fresh consent.
    func setSource(itemID: UUID, store: VaultStore) async {
        await loadSource(itemID: itemID, store: store)
    }

    func clearSource() {
        replaceSource(with: nil)
        pendingOrigin = nil
        pruneSelection()
        if selectedProviderIDs.isEmpty { applyDefaultSelection() }
        Haptics.tap()
    }

    // MARK: Generating

    /// Starts a new generation from the draft. Returns false when `canGenerate` is false.
    @discardableResult
    func generate() -> Bool {
        guard canGenerate,
              let generation = makeGeneration(prompt: trimmedPrompt, source: source, origin: pendingOrigin ?? .prompt)
        else { return false }
        pendingOrigin = nil
        start(generation)
        return true
    }

    /// Uses one universe's output as the next generation's input and fans out again with the current prompt
    /// (or the forked generation's prompt when the field is empty). Returns false when it could not launch,
    /// for example because a cloud service still needs the user's go-ahead; the draft is then ready to send.
    @discardableResult
    func fork(universe universeID: UUID, output index: Int = 0, in generationID: UUID) -> Bool {
        guard let at = locate(generationID, universeID) else { return false }
        let generation = generations[at.g]
        let universe = generation.universes[at.u]
        let outputs = universe.state.outputs
        guard outputs.indices.contains(index) else { return false }
        let output = outputs[index]
        let display = universe.image(at: index) ?? MultiverseImaging.displayImage(from: output.data)
        guard let display, let data = MultiverseImaging.inputData(for: output, displayImage: display) else {
            post("Couldn't use that result as a starting point.")
            Haptics.error()
            return false
        }
        replaceSource(with: MultiverseSource(image: display,
                                             data: data,
                                             parentItemID: universe.keptItemIDs[index] ?? generation.source?.parentItemID,
                                             isUserPhoto: false))
        aspect = generation.aspect
        pruneSelection()
        if selectedProviderIDs.isEmpty { applyDefaultSelection() }
        if trimmedPrompt.isEmpty { prompt = generation.prompt }

        let origin = MultiverseOrigin.fork(generationNumber: generation.number, providerName: universe.providerName)
        guard !needsConsent else {
            pendingOrigin = origin
            Haptics.warning()
            post("Allow sending the image to \(cloudRecipientNames), then tap Generate.")
            return false
        }
        guard let next = makeGeneration(prompt: trimmedPrompt, source: source, origin: origin) else {
            pendingOrigin = origin
            Haptics.warning()
            post("None of the selected universes can edit images.")
            return false
        }
        pendingOrigin = nil
        start(next)
        return true
    }

    /// Runs one universe again with a fresh seed (the previous result is replaced).
    func retry(universe universeID: UUID, in generationID: UUID) {
        guard let at = locate(generationID, universeID),
              !generations[at.g].universes[at.u].state.isActive else { return }
        let providerID = generations[at.g].universes[at.u].providerID
        guard isReady(providerID) || providers.first(where: { $0.id == providerID })?.isReady() == true else {
            Haptics.warning()
            post("Set \(generations[at.g].universes[at.u].providerName) up in Studio settings first.")
            return
        }
        Haptics.tap()
        launch(generationID: generationID, universeIDs: [universeID])
    }

    /// Stops every running universe. Stopped universes can be retried.
    func cancelAll() {
        guard isRunning else { return }
        stopEverything()
        Haptics.tap()
    }

    /// Cancels work and drops in-memory results (on close and on lock).
    func tearDown() {
        stopEverything()
        generations = []
        currentGenerationID = nil
        replaceSource(with: nil)
        pendingOrigin = nil
    }

    func showGeneration(_ generationID: UUID) {
        guard generations.contains(where: { $0.id == generationID }) else { return }
        currentGenerationID = generationID
        Haptics.tap()
    }

    // MARK: Keeping

    /// Seals one output into the vault as a Studio creation. Returns success.
    func keep(universe universeID: UUID, output index: Int = 0, in generationID: UUID, store: VaultStore) async -> Bool {
        guard let at = locate(generationID, universeID) else { return false }
        let generation = generations[at.g]
        let universe = generation.universes[at.u]
        let outputs = universe.state.outputs
        guard outputs.indices.contains(index), !universe.isKept(index), !universe.isSaving(index) else { return false }
        generations[at.g].universes[at.u].savingOutputs.insert(index)

        let output = outputs[index]
        let generationMeta = Self.generationMeta(generation: generation, universe: universe, output: output)
        let metadata = ImportMetadata(kind: output.kind,
                                      uti: output.uti.identifier,
                                      source: .studio,
                                      generation: generationMeta)
        do {
            let item = try await store.add(data: output.data, metadata: metadata)
            if let now = locate(generationID, universeID) {
                generations[now.g].universes[now.u].savingOutputs.remove(index)
                generations[now.g].universes[now.u].keptItemIDs[index] = item.id
            }
            Haptics.success()
            return true
        } catch {
            if let now = locate(generationID, universeID) {
                generations[now.g].universes[now.u].savingOutputs.remove(index)
            }
            logger.error("Multiverse keep failed (\(universe.providerID, privacy: .public))")
            Haptics.error()
            post("Couldn't save to the vault. The result is still here; try Keep again.")
            return false
        }
    }

    /// Provenance recorded with a kept output.
    static func generationMeta(generation: MultiverseGeneration, universe: Universe, output: StudioOutput) -> GenerationMeta {
        var parameters: [String: String] = [
            "multiverse": "true",
            "generation": String(generation.number),
            "capability": generation.capability.rawValue,
            "locality": universe.locality.rawValue,
            "aspect": generation.aspect.rawValue,
            "universes": String(generation.universes.count),
        ]
        if case .fork(let number, _) = generation.origin {
            parameters["forkedFrom"] = String(number)
        }
        if let revised = output.revisedPrompt, !revised.isEmpty {
            parameters["revisedPrompt"] = revised
        }
        return GenerationMeta(providerID: universe.providerID,
                              model: universe.modelID,
                              prompt: generation.prompt,
                              seed: output.seed,
                              parameters: parameters,
                              parentItemID: generation.source?.parentItemID)
    }

    // MARK: Private: selection

    private static func models(of provider: any StudioProvider, for capability: StudioCapability) -> [StudioModel] {
        provider.models.filter { $0.capabilities.contains(capability) }
    }

    private func model(for provider: any StudioProvider, capability: StudioCapability) -> StudioModel? {
        let suitable = Self.models(of: provider, for: capability)
        if let chosen = modelOverrides[provider.id], let match = suitable.first(where: { $0.id == chosen }) {
            return match
        }
        return suitable.first
    }

    /// Up to four ready candidates, local ones first (the candidate order already puts them first).
    private func applyDefaultSelection() {
        selectedProviderIDs = Array(candidateProviders.filter { isReady($0.id) }.prefix(Self.maxUniverses).map { $0.id })
    }

    /// Drops selections that are no longer ready or can't serve the current capability.
    private func pruneSelection() {
        let allowed = Set(candidateProviders.filter { isReady($0.id) }.map { $0.id })
        selectedProviderIDs = selectedProviderIDs.filter { allowed.contains($0) }
        sortSelection()
    }

    private func sortSelection() {
        let order = candidateProviders.map { $0.id }
        selectedProviderIDs.sort { (order.firstIndex(of: $0) ?? Int.max) < (order.firstIndex(of: $1) ?? Int.max) }
    }

    /// The only place the draft's image changes. Consent belongs to one image, so a new one (a vault photo or a
    /// forked result) always starts without any.
    private func replaceSource(with newSource: MultiverseSource?) {
        source = newSource
        consentedCloudProviderIDs = []
    }

    private func loadSource(itemID: UUID, store: VaultStore) async {
        guard let item = store.item(id: itemID), item.kind == .photo || item.kind == .livePhoto, !item.isTrashed else {
            post("Only photos can open a Multiverse.")
            return
        }
        isLoadingSource = true
        defer { isLoadingSource = false }
        var image = await store.preview(for: itemID)
        if image == nil { image = await store.thumbnail(for: itemID) }
        guard let image, let data = await MultiverseImaging.uprightJPEGAsync(image) else {
            Haptics.error()
            post("Couldn't open that photo.")
            return
        }
        replaceSource(with: MultiverseSource(image: image, data: data, parentItemID: itemID, isUserPhoto: true))
        pendingOrigin = nil
        pruneSelection()
        if selectedProviderIDs.isEmpty { applyDefaultSelection() }
    }

    // MARK: Private: running

    private struct UniverseLocation {
        let g: Int
        let u: Int
    }

    private func locate(_ generationID: UUID, _ universeID: UUID) -> UniverseLocation? {
        guard let g = generations.firstIndex(where: { $0.id == generationID }),
              let u = generations[g].universes.firstIndex(where: { $0.id == universeID }) else { return nil }
        return UniverseLocation(g: g, u: u)
    }

    private func makeGeneration(prompt: String, source: MultiverseSource?, origin: MultiverseOrigin) -> MultiverseGeneration? {
        guard !prompt.isEmpty else { return nil }
        let capability: StudioCapability = source == nil ? .textToImage : .editImage
        var universes: [Universe] = []
        for provider in selectedProviders.prefix(Self.maxUniverses) {
            guard let model = model(for: provider, capability: capability) else { continue }
            universes.append(Universe(id: UUID(),
                                      slot: universes.count,
                                      providerID: provider.id,
                                      providerName: provider.displayName,
                                      providerSymbol: provider.symbol,
                                      locality: provider.locality,
                                      modelID: model.id,
                                      modelName: model.displayName))
        }
        guard !universes.isEmpty else { return nil }
        return MultiverseGeneration(id: UUID(),
                                    number: generations.count + 1,
                                    prompt: prompt,
                                    capability: capability,
                                    aspect: aspect,
                                    source: source,
                                    origin: origin,
                                    universes: universes)
    }

    private func start(_ generation: MultiverseGeneration) {
        withAnimation(Theme.spring) {
            generations.append(generation)
            currentGenerationID = generation.id
        }
        launchCount += 1
        Haptics.tap()
        launch(generationID: generation.id, universeIDs: generation.universes.map { $0.id })
    }

    /// Marks the universes running and runs them concurrently in one task group; results land as they finish.
    private func launch(generationID: UUID, universeIDs: [UUID]) {
        guard let g = generations.firstIndex(where: { $0.id == generationID }) else { return }
        let generation = generations[g]
        let now = Date()
        var jobs: [MultiverseJob] = []

        for universeID in universeIDs {
            guard let u = generations[g].universes.firstIndex(where: { $0.id == universeID }) else { continue }
            var universe = generations[g].universes[u]
            guard let provider = providers.first(where: { $0.id == universe.providerID }) else { continue }
            universe.attempt += 1
            universe.state = .running(progress: -1, status: Self.initialStatus(for: provider))
            universe.images = []
            universe.keptItemIDs = [:]
            universe.savingOutputs = []
            universe.startedAt = now
            universe.finishedAt = nil
            generations[g].universes[u] = universe

            var request = StudioRequest(capability: generation.capability, modelID: universe.modelID, prompt: generation.prompt)
            if let source = generation.source { request.inputImages = [source.data] }
            request.aspect = generation.aspect
            request.count = 1

            let attempt = universe.attempt
            let progress: StudioProgress = { [weak self] fraction, status in
                Task { @MainActor [weak self] in
                    self?.updateProgress(generationID: generationID, universeID: universeID,
                                         attempt: attempt, fraction: fraction, status: status)
                }
            }
            jobs.append(MultiverseJob(generationID: generationID,
                                      universeID: universeID,
                                      attempt: attempt,
                                      provider: provider,
                                      request: request,
                                      progress: progress))
        }
        guard !jobs.isEmpty else { return }

        let token = UUID()
        let bag = taskBag
        // Weak on both, so releasing the session releases the bag, whose deinit cancels this task.
        let task = Task { [weak self, weak bag] in
            await withTaskGroup(of: MultiverseJobResult.self) { group in
                for job in jobs {
                    group.addTask {
                        await MultiverseSession.execute(job)
                    }
                }
                for await result in group {
                    await self?.finish(result)
                }
            }
            bag?.remove(token)
        }
        bag.insert(task, for: token)
    }

    private func updateProgress(generationID: UUID, universeID: UUID, attempt: Int, fraction: Double, status: String) {
        guard let at = locate(generationID, universeID) else { return }
        let universe = generations[at.g].universes[at.u]
        guard universe.attempt == attempt, universe.state.isActive else { return }
        let previousStatus: String
        if case .running(_, let old) = universe.state { previousStatus = old } else { previousStatus = "" }
        let clamped = fraction < 0 ? -1 : min(fraction, 1)
        generations[at.g].universes[at.u].state = .running(progress: clamped, status: status.isEmpty ? previousStatus : status)
    }

    private func finish(_ result: MultiverseJobResult) {
        guard let at = locate(result.generationID, result.universeID) else { return }
        var universe = generations[at.g].universes[at.u]
        // A late answer from a run that was stopped or replaced by a retry.
        guard universe.attempt == result.attempt, universe.state.isActive else { return }
        universe.finishedAt = Date()
        switch result.outcome {
        case .success(let outputs, let box):
            universe.state = .done(outputs)
            universe.images = box.images
        case .failure(let message):
            universe.state = .failed(message)
        case .cancelled:
            universe.state = .failed("Stopped.")
        }
        withAnimation(Theme.spring) {
            generations[at.g].universes[at.u] = universe
        }
        let generation = generations[at.g]
        if !generation.isRunning {
            if generation.universes.contains(where: { $0.state.isDone }) {
                Haptics.success()
            } else {
                Haptics.error()
            }
        } else if universe.state.isDone {
            Haptics.tap()
        }
    }

    private func stopEverything() {
        taskBag.cancelAll()
        let now = Date()
        for g in generations.indices {
            for u in generations[g].universes.indices where generations[g].universes[u].state.isActive {
                generations[g].universes[u].state = .failed("Stopped.")
                generations[g].universes[u].finishedAt = now
            }
        }
    }

    private func post(_ text: String) {
        notice = MultiverseNotice(text: text)
    }

    private static func initialStatus(for provider: any StudioProvider) -> String {
        switch provider.locality {
        case .onDevice: return "Working on this iPhone…"
        case .yourComputer: return "Sending to your Mac…"
        case .cloud: return "Sending to \(provider.displayName)…"
        }
    }

    // MARK: Private: the work itself (off the main actor)

    nonisolated private static func execute(_ job: MultiverseJob) async -> MultiverseJobResult {
        let name = job.provider.displayName
        do {
            let outputs = try await job.provider.run(job.request, progress: job.progress)
            try Task.checkCancellation()
            let stills = outputs.filter { MultiverseImaging.isStill($0.kind) }
            guard !stills.isEmpty else {
                return job.result(.failure("\(name) finished without an image. Try a different prompt."))
            }
            let images = stills.map { MultiverseImaging.displayImage(from: $0.data) }
            return job.result(.success(stills, MultiverseImageBox(images: images)))
        } catch {
            if Task.isCancelled || error is CancellationError { return job.result(.cancelled) }
            if let studioError = error as? StudioError, case .cancelled = studioError { return job.result(.cancelled) }
            if let urlError = error as? URLError, urlError.code == .cancelled { return job.result(.cancelled) }
            return job.result(.failure(describe(error, providerName: name)))
        }
    }

    nonisolated static func describe(_ error: Error, providerName: String) -> String {
        if let studioError = error as? StudioError, let description = studioError.errorDescription {
            return description
        }
        if let urlError = error as? URLError {
            switch urlError.code {
            case .notConnectedToInternet, .networkConnectionLost:
                return "You're offline. Connect and retry."
            case .timedOut:
                return "\(providerName) took too long to answer. Retry."
            case .cannotConnectToHost, .cannotFindHost:
                return "Couldn't reach \(providerName). If it runs on your Mac, check it's awake."
            default:
                return "Couldn't reach \(providerName) (\(urlError.code.rawValue))."
            }
        }
        if let localized = error as? LocalizedError, let description = localized.errorDescription {
            return description
        }
        return "Something went wrong with \(providerName). Retry."
    }
}

// MARK: - Job plumbing

/// Everything one child task needs; all Sendable.
struct MultiverseJob: Sendable {
    let generationID: UUID
    let universeID: UUID
    let attempt: Int
    let provider: any StudioProvider
    let request: StudioRequest
    let progress: StudioProgress

    func result(_ outcome: MultiverseJobResult.Outcome) -> MultiverseJobResult {
        MultiverseJobResult(generationID: generationID, universeID: universeID, attempt: attempt, outcome: outcome)
    }
}

struct MultiverseJobResult: Sendable {
    enum Outcome: Sendable {
        case success([StudioOutput], MultiverseImageBox)
        case failure(String)
        case cancelled
    }

    let generationID: UUID
    let universeID: UUID
    let attempt: Int
    let outcome: Outcome
}

/// Holds the running fan-out tasks outside the main actor so they are cancelled even when the session is
/// released without `tearDown()` (for example when locking dismisses the screen).
final class MultiverseTaskBag: @unchecked Sendable {
    private let lock = NSLock()
    private var tasks: [UUID: Task<Void, Never>] = [:]

    func insert(_ task: Task<Void, Never>, for token: UUID) {
        lock.lock()
        tasks[token] = task
        lock.unlock()
    }

    func remove(_ token: UUID) {
        lock.lock()
        tasks[token] = nil
        lock.unlock()
    }

    func cancelAll() {
        lock.lock()
        let running = Array(tasks.values)
        tasks = [:]
        lock.unlock()
        for task in running { task.cancel() }
    }

    deinit {
        for task in tasks.values { task.cancel() }
    }
}
