// State of the Studio composer: mode, provider and model, parameters, the running job and its results.

import SwiftUI
import UIKit
import UniformTypeIdentifiers
import Observation

/// One generated output waiting for Keep / Discard.
struct StudioResult: Identifiable {
    let id = UUID()
    let output: StudioOutput
    let providerID: String
    let providerName: String
    let locality: Locality
    let modelID: String
    let request: StudioRequest
    let parentItemID: UUID?
    var image: UIImage?
    /// Plaintext temp copy for playback (in tmp/sanctum-plain, wiped on lock).
    var videoURL: URL?
    var keptItemID: UUID?
    var isSaving = false
}

@MainActor
@Observable
final class StudioComposerModel {
    let seedItemID: UUID?
    let providers: [any StudioProvider]

    private(set) var mode: StudioMode = .image
    private(set) var providerID: String = ""
    private(set) var modelID: String = ""
    var prompt: String = ""
    var negativePrompt: String = ""
    var aspect: StudioAspect = .square
    var count: Int = 1
    var seedText: String = ""
    var strength: Double = 0.6
    var videoSeconds: Double = 6
    var musicSeconds: Double = 30
    var soundSeconds: Double = 5
    var voiceID: String?
    private(set) var voices: [StudioVoice] = []
    private(set) var isLoadingVoices = false

    // Source image (seed photo or a result used as input)
    private(set) var sourceImage: UIImage?
    private(set) var sourceData: Data?
    private(set) var sourceItemID: UUID?
    private(set) var isLoadingSource = false

    // Running job
    private(set) var isRunning = false
    private(set) var progressFraction: Double = -1
    private(set) var statusText = ""
    private(set) var errorText: String?
    /// The error is fixed in Studio settings (missing key or local host).
    private(set) var errorOpensSettings = false

    private(set) var results: [StudioResult] = []
    var focusedResultID: UUID?
    /// Bumped after Studio settings close so readiness is re-read.
    var refreshToken = 0

    private var runTask: Task<Void, Never>?
    private var didConfigure = false

    /// `slot` is the open vault: Draw Things and ComfyUI use that vault's saved addresses for this model's life.
    init(seedItemID: UUID?, slot: VaultSlot) {
        self.seedItemID = seedItemID
        self.providers = StudioProviders.all(for: slot)
    }

    // MARK: Derived

    var availableModes: [StudioMode] {
        StudioMode.allCases.filter { mode in
            providers.contains { !$0.capabilities.isDisjoint(with: mode.capabilities) }
        }
    }

    var providersForMode: [any StudioProvider] {
        providers.filter { !$0.capabilities.isDisjoint(with: mode.capabilities) }
    }

    var currentProvider: (any StudioProvider)? { providers.first { $0.id == providerID } }

    var modelsForMode: [StudioModel] {
        guard let provider = currentProvider else { return [] }
        return provider.models.filter { !$0.capabilities.isDisjoint(with: mode.capabilities) }
    }

    var currentModel: StudioModel? { modelsForMode.first { $0.id == modelID } ?? modelsForMode.first }

    var isProviderReady: Bool {
        _ = refreshToken
        return currentProvider?.isReady() ?? false
    }

    /// The capability the request will use, given the model and whether there is a source photo.
    var resolvedCapability: StudioCapability? {
        guard let model = currentModel else { return nil }
        if mode == .video {
            if sourceData != nil, model.capabilities.contains(.imageToVideo) { return .imageToVideo }
            if model.capabilities.contains(.textToVideo) { return .textToVideo }
            return model.capabilities.contains(.imageToVideo) ? .imageToVideo : nil
        }
        return mode.capabilities.first { model.capabilities.contains($0) }
    }

    var usesSourceImage: Bool { resolvedCapability == .editImage || resolvedCapability == .imageToVideo }
    var needsSourceButMissing: Bool { usesSourceImage && sourceData == nil }
    var showsSourcePicker: Bool { mode == .edit || mode == .video }

    var privacyWarning: String? {
        guard usesSourceImage, sourceData != nil, let provider = currentProvider else { return nil }
        switch provider.locality {
        case .cloud: return "This photo will be sent to \(provider.displayName)."
        case .yourComputer: return "This photo will be sent to your Mac (\(provider.displayName)) over your own network."
        case .onDevice: return nil
        }
    }

    var supportsAspect: Bool {
        guard let capability = resolvedCapability else { return false }
        let visual: [StudioCapability] = [.textToImage, .editImage, .textToVideo, .imageToVideo]
        return visual.contains(capability)
    }
    var supportsCount: Bool { mode == .image || mode == .edit }
    var supportsSeed: Bool { mode == .image || mode == .edit || mode == .video }
    var supportsNegativePrompt: Bool { mode == .image || mode == .edit }
    var supportsStrength: Bool { resolvedCapability == .editImage && currentProvider?.locality != .cloud }
    var promptIsOptional: Bool { resolvedCapability == .imageToVideo }

    var trimmedPrompt: String { prompt.trimmingCharacters(in: .whitespacesAndNewlines) }

    var canGenerate: Bool {
        !isRunning && isProviderReady && resolvedCapability != nil && !needsSourceButMissing
            && (promptIsOptional || !trimmedPrompt.isEmpty)
    }

    // MARK: Setup

    func configure(draft: StudioComposerDraft?, seedItem: MediaItem?) {
        guard !didConfigure else { return }
        didConfigure = true
        let modes = availableModes
        var chosen: StudioMode = .image
        if let requested = draft?.mode {
            chosen = requested
        } else if let seedItem {
            switch seedItem.kind {
            case .video, .gif: chosen = .music
            case .audio: chosen = .music
            case .photo, .livePhoto: chosen = .edit
            }
        } else if let providerID = draft?.providerID,
                  let provider = providers.first(where: { $0.id == providerID }),
                  let capability = StudioCapability.allCases.first(where: { provider.capabilities.contains($0) }) {
            chosen = StudioMode.mode(for: capability)
        }
        if !modes.contains(chosen) { chosen = modes.first ?? .image }
        mode = chosen
        prompt = draft?.prompt ?? StudioPromptMemory.prompt(for: chosen) ?? ""
        if let aspect = draft?.aspect { self.aspect = aspect }
        choosePreferredProvider(requested: draft?.providerID)
    }

    func loadSeed(store: VaultStore) async {
        guard let id = seedItemID, sourceData == nil, store.item(id: id) != nil else { return }
        isLoadingSource = true
        defer { isLoadingSource = false }
        var image = await store.preview(for: id)
        if image == nil { image = await store.thumbnail(for: id) }
        guard let image else { return }
        setSource(image: image, itemID: id)
    }

    func chooseSource(itemID: UUID, store: VaultStore) async {
        isLoadingSource = true
        defer { isLoadingSource = false }
        var image = await store.preview(for: itemID)
        if image == nil { image = await store.thumbnail(for: itemID) }
        guard let image else { return }
        setSource(image: image, itemID: itemID)
        Haptics.tap()
    }

    func clearSource() {
        sourceImage = nil
        sourceData = nil
        sourceItemID = nil
        Haptics.tap()
    }

    private func setSource(image: UIImage, itemID: UUID?) {
        sourceImage = image
        sourceData = image.uprightJPEGData()
        sourceItemID = itemID
    }

    // MARK: Selection

    func select(mode newMode: StudioMode) {
        guard newMode != mode else { return }
        rememberPrompt()
        mode = newMode
        prompt = StudioPromptMemory.prompt(for: newMode) ?? ""
        errorText = nil
        Haptics.tap()
        choosePreferredProvider(requested: providerID)
    }

    func select(providerID newID: String, modelID newModel: String? = nil) {
        providerID = newID
        let models = modelsForMode
        if let newModel, models.contains(where: { $0.id == newModel }) {
            modelID = newModel
        } else {
            modelID = models.first?.id ?? ""
        }
        errorText = nil
        Haptics.tap()
        Task { await loadVoicesIfNeeded() }
    }

    private func choosePreferredProvider(requested: String?) {
        let candidates = providersForMode
        var pick = candidates.first { $0.id == requested }
        if pick == nil, let requested, !requested.isEmpty {
            pick = candidates.first { provider in provider.id.localizedCaseInsensitiveContains(requested) }
        }
        if pick == nil { pick = candidates.first { $0.isReady() } ?? candidates.first }
        providerID = pick?.id ?? ""
        modelID = modelsForMode.first?.id ?? ""
        Task { await loadVoicesIfNeeded() }
    }

    func loadVoicesIfNeeded() async {
        guard mode == .voice, let provider = currentProvider, provider.isReady() else {
            voices = []
            return
        }
        let expectedProvider = provider.id
        isLoadingVoices = true
        let loaded = (try? await provider.voices()) ?? []
        isLoadingVoices = false
        guard providerID == expectedProvider else { return }
        voices = loaded
        if voiceID == nil || !loaded.contains(where: { $0.id == voiceID }) { voiceID = loaded.first?.id }
    }

    func settingsDidClose() {
        refreshToken += 1
        if !providersForMode.contains(where: { $0.id == providerID }) { choosePreferredProvider(requested: nil) }
        Task { await loadVoicesIfNeeded() }
    }

    /// In memory only, forgotten on lock (never UserDefaults: see StudioPromptMemory).
    func rememberPrompt() {
        StudioPromptMemory.remember(prompt, for: mode)
    }

    func randomizeSeed() {
        seedText = String(Int.random(in: 1...2_147_483_000))
        Haptics.tap()
    }

    // MARK: Generating

    func generate() {
        guard canGenerate, let provider = currentProvider, let capability = resolvedCapability else { return }
        var request = StudioRequest(capability: capability, modelID: currentModel?.id ?? modelID, prompt: trimmedPrompt)
        if supportsNegativePrompt {
            let negative = negativePrompt.trimmingCharacters(in: .whitespacesAndNewlines)
            request.negativePrompt = negative.isEmpty ? nil : negative
        }
        if usesSourceImage, let sourceData { request.inputImages = [sourceData] }
        if supportsAspect { request.aspect = aspect }
        request.count = supportsCount ? min(max(count, 1), 4) : 1
        if supportsSeed { request.seed = Int(seedText.trimmingCharacters(in: .whitespaces)) }
        if supportsStrength { request.strength = strength }
        switch mode {
        case .video: request.durationSeconds = videoSeconds
        case .music: request.durationSeconds = musicSeconds
        case .sound: request.durationSeconds = soundSeconds
        case .voice: request.voiceID = voiceID
        case .image, .edit: break
        }
        rememberPrompt()
        run(request, provider: provider, parentItemID: usesSourceImage ? sourceItemID : nil)
    }

    /// Runs the same request again with a fresh seed.
    func reroll(_ resultID: UUID) {
        guard !isRunning, let result = results.first(where: { $0.id == resultID }),
              let provider = providers.first(where: { $0.id == result.providerID }) else { return }
        var request = result.request
        request.seed = nil
        request.count = 1
        Haptics.tap()
        run(request, provider: provider, parentItemID: result.parentItemID)
    }

    func cancel() {
        runTask?.cancel()
        runTask = nil
        isRunning = false
        statusText = ""
        progressFraction = -1
        Haptics.tap()
    }

    func dismissError() {
        errorText = nil
        errorOpensSettings = false
    }

    private func run(_ request: StudioRequest, provider: any StudioProvider, parentItemID: UUID?) {
        runTask?.cancel()
        isRunning = true
        errorText = nil
        errorOpensSettings = false
        progressFraction = -1
        statusText = provider.locality == .onDevice ? "Working on this iPhone…" : "Sending to \(provider.displayName)…"
        Haptics.tap()

        let progress: StudioProgress = { [weak self] fraction, status in
            Task { @MainActor [weak self] in
                guard let self, self.isRunning else { return }
                self.progressFraction = fraction
                if !status.isEmpty { self.statusText = status }
            }
        }
        let providerID = provider.id
        let providerName = provider.displayName
        let locality = provider.locality

        runTask = Task { [weak self] in
            do {
                let outputs = try await provider.run(request, progress: progress)
                try Task.checkCancellation()
                guard let self else { return }
                let fresh = outputs.map { output in
                    self.makeResult(output, request: request, providerID: providerID, providerName: providerName,
                                    locality: locality, parentItemID: parentItemID)
                }
                self.isRunning = false
                self.statusText = ""
                guard !fresh.isEmpty else {
                    self.errorText = "\(providerName) finished without returning anything. Try a different prompt."
                    Haptics.warning()
                    return
                }
                withAnimation(Theme.spring) {
                    self.results.insert(contentsOf: fresh, at: 0)
                    self.focusedResultID = fresh.first?.id
                }
                Haptics.success()
            } catch {
                guard let self, !Task.isCancelled else { return }
                self.isRunning = false
                self.statusText = ""
                self.present(error, providerName: providerName)
            }
        }
    }

    private func present(_ error: Error, providerName: String) {
        if error is CancellationError { return }
        if let studioError = error as? StudioError {
            switch studioError {
            case .cancelled:
                return
            case .missingAPIKey, .notConfigured:
                errorOpensSettings = true
            default:
                break
            }
            errorText = studioError.errorDescription
        } else if let urlError = error as? URLError {
            switch urlError.code {
            case .notConnectedToInternet, .networkConnectionLost:
                errorText = "You're offline. Connect to the internet and try again."
            case .timedOut:
                errorText = "\(providerName) took too long to answer. Try again."
            case .cannotConnectToHost, .cannotFindHost:
                errorText = "Couldn't reach \(providerName). If it runs on your Mac, check it's awake and the address in Studio settings."
                errorOpensSettings = true
            case .cancelled:
                return
            default:
                errorText = "Couldn't reach \(providerName) (\(urlError.code.rawValue))."
            }
        } else if let localized = error as? LocalizedError, let description = localized.errorDescription {
            errorText = description
        } else {
            errorText = "Something went wrong with \(providerName). Try again."
        }
        Haptics.error()
    }

    private func makeResult(_ output: StudioOutput, request: StudioRequest, providerID: String, providerName: String,
                            locality: Locality, parentItemID: UUID?) -> StudioResult {
        var result = StudioResult(output: output, providerID: providerID, providerName: providerName, locality: locality,
                                  modelID: request.modelID, request: request, parentItemID: parentItemID)
        switch output.kind {
        case .photo, .livePhoto, .gif:
            result.image = UIImage(data: output.data)
        case .video:
            result.videoURL = Self.writeTemporaryPlaintext(output.data, uti: output.uti)
        case .audio:
            break
        }
        return result
    }

    // MARK: Result actions

    /// Seals a result into the vault as a Studio creation. Returns success.
    func keep(_ resultID: UUID, store: VaultStore) async -> Bool {
        guard let index = results.firstIndex(where: { $0.id == resultID }),
              results[index].keptItemID == nil, !results[index].isSaving else { return false }
        results[index].isSaving = true
        let result = results[index]

        var parameters: [String: String] = [
            "capability": result.request.capability.rawValue,
            "locality": result.locality.rawValue,
        ]
        if result.output.kind != .audio { parameters["aspect"] = result.request.aspect.rawValue }
        if let strength = result.request.strength { parameters["strength"] = String(format: "%.2f", strength) }
        if let duration = result.request.durationSeconds { parameters["durationSeconds"] = String(format: "%.0f", duration) }
        if let voice = result.request.voiceID { parameters["voiceID"] = voice }
        if let revised = result.output.revisedPrompt, !revised.isEmpty { parameters["revisedPrompt"] = revised }

        let generation = GenerationMeta(providerID: result.providerID,
                                        model: result.modelID,
                                        prompt: result.request.prompt,
                                        negativePrompt: result.request.negativePrompt,
                                        seed: result.output.seed ?? result.request.seed,
                                        parameters: parameters,
                                        parentItemID: result.parentItemID)
        let metadata = ImportMetadata(kind: result.output.kind,
                                      uti: result.output.uti.identifier,
                                      source: .studio,
                                      generation: generation)
        do {
            let item = try await store.add(data: result.output.data, metadata: metadata)
            if let current = results.firstIndex(where: { $0.id == resultID }) {
                results[current].keptItemID = item.id
                results[current].isSaving = false
            }
            return true
        } catch {
            if let current = results.firstIndex(where: { $0.id == resultID }) { results[current].isSaving = false }
            errorText = "Couldn't save to the vault. Your result is still here; try Keep again."
            return false
        }
    }

    func discard(_ resultID: UUID) {
        guard let index = results.firstIndex(where: { $0.id == resultID }) else { return }
        let removed = results.remove(at: index)
        if let url = removed.videoURL { try? FileManager.default.removeItem(at: url) }
        if focusedResultID == resultID {
            focusedResultID = results.indices.contains(index) ? results[index].id : results.last?.id
        }
        Haptics.tap()
    }

    /// Makes a result the source photo for the next edit.
    func useAsInput(_ resultID: UUID) {
        guard let result = results.first(where: { $0.id == resultID }), let image = result.image else { return }
        sourceImage = image
        if result.output.uti.conforms(to: .jpeg) || result.output.uti.conforms(to: .png) {
            sourceData = result.output.data
        } else {
            sourceData = image.uprightJPEGData()
        }
        sourceItemID = result.keptItemID ?? result.parentItemID
        if mode != .edit, availableModes.contains(.edit) { select(mode: .edit) }
        Haptics.success()
    }

    func cleanUp() {
        runTask?.cancel()
        rememberPrompt()
        for result in results {
            if let url = result.videoURL { try? FileManager.default.removeItem(at: url) }
        }
    }

    private static func writeTemporaryPlaintext(_ data: Data, uti: UTType) -> URL? {
        // tmp/sanctum-plain, created with `.complete` protection like every other plaintext copy; the file is deleted
        // by `discard` / `cleanUp` (view disappearance), and anything left is wiped on lock and at launch.
        let directory = VaultPaths.plaintextRoot
        do {
            try VaultFiles.createProtectedDirectory(at: directory)
            let url = directory.appendingPathComponent(UUID().uuidString)
                .appendingPathExtension(uti.preferredFilenameExtension ?? "mp4")
            try data.write(to: url, options: [.atomic, .completeFileProtection])
            return url
        } catch {
            return nil
        }
    }
}
