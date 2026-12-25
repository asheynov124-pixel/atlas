import SwiftUI
import UIKit
import AVFoundation
import UniformTypeIdentifiers
import Observation

// MARK: - Presets

/// One-tap motion styles. Each has a tuned prompt and a length the video services accept (5–8 s).
enum BringToLifePreset: String, CaseIterable, Identifiable, Sendable {
    case gentleBreeze
    case cinematicPushIn
    case livingPortrait
    case parallaxDrift
    case weatherTurns
    case dreamlikeFloat

    var id: String { rawValue }

    var title: String {
        switch self {
        case .gentleBreeze: return "Gentle breeze"
        case .cinematicPushIn: return "Cinematic push-in"
        case .livingPortrait: return "Living portrait"
        case .parallaxDrift: return "Parallax drift"
        case .weatherTurns: return "Weather turns"
        case .dreamlikeFloat: return "Dreamlike float"
        }
    }

    var subtitle: String {
        switch self {
        case .gentleBreeze: return "Hair, leaves and water stir"
        case .cinematicPushIn: return "A slow move into the scene"
        case .livingPortrait: return "Blinks, breath, a small smile"
        case .parallaxDrift: return "Depth as the camera slides"
        case .weatherTurns: return "Light and clouds shift"
        case .dreamlikeFloat: return "Weightless, glowing, slow"
        }
    }

    var symbol: String {
        switch self {
        case .gentleBreeze: return "wind"
        case .cinematicPushIn: return "film"
        case .livingPortrait: return "face.smiling"
        case .parallaxDrift: return "square.3.layers.3d"
        case .weatherTurns: return "cloud.sun"
        case .dreamlikeFloat: return "sparkles"
        }
    }

    var durationSeconds: Double {
        switch self {
        case .gentleBreeze: return 6
        case .cinematicPushIn: return 6
        case .livingPortrait: return 5
        case .parallaxDrift: return 6
        case .weatherTurns: return 8
        case .dreamlikeFloat: return 8
        }
    }

    var prompt: String {
        let keep = " Keep every person, face, object and the composition exactly as they are in the photo; add nothing new."
        switch self {
        case .gentleBreeze:
            return "Bring this exact photo to life with a gentle breeze: hair, leaves, grass, fabric and water move softly and naturally. The camera stays still. Calm, realistic, subtle motion that could loop." + keep
        case .cinematicPushIn:
            return "A slow, smooth cinematic push-in on this exact photo, with soft parallax between foreground and background and gentle natural motion in the scene. Steady camera, film look, no cuts." + keep
        case .livingPortrait:
            return "Animate the people in this exact photo like a living portrait: natural blinking, slight breathing, a small soft smile and tiny head movements. The camera stays still and the background stays the same. Realistic and subtle." + keep
        case .parallaxDrift:
            return "Turn this exact photo into a 2.5D parallax shot: the camera drifts slowly sideways so the foreground and background separate with real depth. Smooth, steady and realistic." + keep
        case .weatherTurns:
            return "Let the weather change gently over this exact photo: clouds drift, sunlight brightens and softens, a light mist or a few drops of rain may pass. The camera stays mostly still. Atmospheric and realistic." + keep
        case .dreamlikeFloat:
            return "A dreamlike float through this exact photo: a slow, weightless camera glide, soft blooms of light and tiny glowing particles drifting in the air. Ethereal, calm, slow motion." + keep
        }
    }
}

// MARK: - Model

/// State and work behind `BringToLifeSheet`: the photo, the video service, the run, the looping result.
@MainActor
@Observable
final class BringToLifeModel {
    /// A ready video service.
    struct Candidate: Identifiable, Hashable, Sendable {
        var id: String          // provider id
        var providerName: String
        var symbol: String
        var locality: Locality
        var modelID: String
        var modelName: String
    }

    let itemID: UUID
    /// The open vault: its saved Studio addresses decide which services are ready.
    let slot: VaultSlot

    private(set) var photo: UIImage? = nil
    private(set) var photoAspect: CGFloat = 1
    private(set) var isLoading = true
    /// Set when the item can't be brought to life at all (not a photo, gone, unreadable).
    private(set) var blockingText: String? = nil
    private(set) var candidates: [Candidate] = []
    var selectedProviderID: String? = nil
    var preset: BringToLifePreset = .gentleBreeze

    private(set) var isGenerating = false
    /// 0...1, or -1 when the service doesn't say.
    private(set) var progress: Double = -1
    private(set) var statusText = ""
    var errorText: String? = nil

    private(set) var player: AVQueuePlayer? = nil
    var isMuted = true {
        didSet { player?.isMuted = isMuted }
    }
    private(set) var isSaving = false
    private(set) var keptItemID: UUID? = nil

    @ObservationIgnored private var jpeg: Data? = nil
    @ObservationIgnored private var aspect: StudioAspect = .square
    @ObservationIgnored private var runTask: Task<Void, Never>? = nil
    @ObservationIgnored private var runToken = UUID()
    @ObservationIgnored private var looper: AVPlayerLooper? = nil
    @ObservationIgnored private var resultURL: URL? = nil
    @ObservationIgnored private var resultOutput: StudioOutput? = nil
    @ObservationIgnored private var resultCandidate: Candidate? = nil
    @ObservationIgnored private var resultPreset: BringToLifePreset = .gentleBreeze

    init(itemID: UUID, slot: VaultSlot) {
        self.itemID = itemID
        self.slot = slot
    }

    var selectedCandidate: Candidate? {
        candidates.first { $0.id == selectedProviderID } ?? candidates.first
    }

    var hasResult: Bool { player != nil }
    var canGenerate: Bool { jpeg != nil && selectedCandidate != nil && !isGenerating && blockingText == nil }

    // MARK: Loading

    func load(store: VaultStore?) async {
        candidates = Self.readyCandidates(slot: slot)
        if selectedProviderID == nil || !candidates.contains(where: { $0.id == selectedProviderID }) {
            selectedProviderID = candidates.first?.id
        }
        defer { isLoading = false }
        guard photo == nil else { return }
        guard let store, let item = store.item(id: itemID) else {
            blockingText = "This photo is no longer in your vault."
            return
        }
        guard item.kind == .photo || item.kind == .livePhoto else {
            blockingText = "Bring to life works with photos."
            return
        }
        photoAspect = item.aspectRatio
        aspect = Self.nearestAspect(to: item.aspectRatio)
        guard let image = await store.preview(for: itemID) else {
            blockingText = "Sanctum couldn't open this photo."
            return
        }
        photo = image
        jpeg = await Self.encodeForUpload(image)
        if jpeg == nil { blockingText = "Sanctum couldn't prepare this photo." }
    }

    /// Ready providers with an image-to-video model, preferring Grok Imagine, then Gemini, then OpenAI.
    static func readyCandidates(slot: VaultSlot) -> [Candidate] {
        let preferred = ["xai", "gemini", "openai"]
        var found: [(rank: Int, order: Int, candidate: Candidate)] = []
        for (order, provider) in StudioProviders.all(for: slot).enumerated() where provider.isReady() {
            guard let model = provider.models.first(where: { $0.capabilities.contains(.imageToVideo) }) else { continue }
            let candidate = Candidate(id: provider.id, providerName: provider.displayName, symbol: provider.symbol,
                                      locality: provider.locality, modelID: model.id, modelName: model.displayName)
            let rank = preferred.firstIndex(of: provider.id) ?? preferred.count
            found.append((rank, order, candidate))
        }
        return found
            .sorted { $0.rank != $1.rank ? $0.rank < $1.rank : $0.order < $1.order }
            .map { $0.candidate }
    }

    /// The service aspect closest to the photo's (compared on a log scale, so 2:1 and 1:2 are equally far).
    nonisolated static func nearestAspect(to ratio: CGFloat) -> StudioAspect {
        guard ratio.isFinite, ratio > 0 else { return .square }
        let target = log(Double(ratio))
        var best = StudioAspect.square
        var bestDistance = Double.infinity
        for candidate in StudioAspect.allCases {
            let size = candidate.size
            let distance = abs(log(Double(size.width) / Double(size.height)) - target)
            if distance < bestDistance {
                bestDistance = distance
                best = candidate
            }
        }
        return best
    }

    /// Re-draws the photo as a JPEG, long edge at most 1536 px. Drawing it fresh also leaves out the
    /// location and camera details, so only the pixels are sent.
    nonisolated static func encodeForUpload(_ image: UIImage, maxEdge: CGFloat = 1536) async -> Data? {
        await Task.detached(priority: .userInitiated) { () -> Data? in
            let pixelWidth = image.size.width * image.scale
            let pixelHeight = image.size.height * image.scale
            let longest = max(pixelWidth, pixelHeight)
            guard longest > 0 else { return nil }
            let factor = min(1, maxEdge / longest)
            let target = CGSize(width: max(1, (pixelWidth * factor).rounded()),
                                height: max(1, (pixelHeight * factor).rounded()))
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            format.opaque = true
            let renderer = UIGraphicsImageRenderer(size: target, format: format)
            return renderer.jpegData(withCompressionQuality: 0.88) { _ in
                image.draw(in: CGRect(origin: .zero, size: target))
            }
        }.value
    }

    // MARK: Generating

    func generate() {
        guard canGenerate, let jpeg, let candidate = selectedCandidate,
              let provider = StudioProviders.provider(id: candidate.id, slot: slot) else { return }
        discardResult()
        let chosen = preset
        let request = StudioRequest(capability: .imageToVideo,
                                    modelID: candidate.modelID,
                                    prompt: chosen.prompt,
                                    inputImages: [jpeg],
                                    aspect: aspect,
                                    durationSeconds: chosen.durationSeconds)
        let token = UUID()
        runToken = token
        isGenerating = true
        errorText = nil
        progress = -1
        statusText = "Sending your photo to \(candidate.providerName)…"
        Haptics.tap()

        let progressHandler: StudioProgress = { [weak self] fraction, status in
            Task { @MainActor [weak self] in
                guard let self, self.runToken == token, self.isGenerating else { return }
                self.progress = fraction
                if !status.isEmpty { self.statusText = status }
            }
        }

        runTask = Task { [weak self] in
            do {
                let outputs = try await provider.run(request, progress: progressHandler)
                try Task.checkCancellation()
                guard let self, self.runToken == token else { return }
                guard let video = outputs.first(where: { $0.kind == .video }) else {
                    self.finishWithError("\(candidate.providerName) finished without a video. Try another style.")
                    return
                }
                guard let url = await Self.writeTemporary(video.data, uti: video.uti) else {
                    self.finishWithError("Sanctum couldn't play the video. Try again.")
                    return
                }
                guard self.runToken == token else {
                    try? FileManager.default.removeItem(at: url)
                    return
                }
                self.resultOutput = video
                self.resultCandidate = candidate
                self.resultPreset = chosen
                self.resultURL = url
                self.isGenerating = false
                self.statusText = ""
                self.startPlayback(url)
                Haptics.success()
            } catch {
                guard let self, self.runToken == token, !Task.isCancelled else { return }
                self.finishWithError(Self.message(for: error, providerName: candidate.providerName))
            }
        }
    }

    func cancel() {
        runTask?.cancel()
        runTask = nil
        runToken = UUID()
        isGenerating = false
        statusText = ""
        progress = -1
        Haptics.tap()
    }

    private func finishWithError(_ text: String) {
        isGenerating = false
        statusText = ""
        progress = -1
        errorText = text
        Haptics.error()
    }

    private static func message(for error: Error, providerName: String) -> String {
        if let studioError = error as? StudioError, let text = studioError.errorDescription { return text }
        if let urlError = error as? URLError {
            switch urlError.code {
            case .notConnectedToInternet, .networkConnectionLost:
                return "You're offline. Connect to the internet and try again."
            case .timedOut:
                return "\(providerName) took too long. Try again."
            default:
                return "Couldn't reach \(providerName). Try again."
            }
        }
        if let localized = error as? LocalizedError, let text = localized.errorDescription { return text }
        return "Something went wrong with \(providerName). Try again."
    }

    // MARK: Result

    /// Seals the clip into the vault as a Studio creation linked to the photo.
    func keep(store: VaultStore?) async -> Bool {
        guard let store, let output = resultOutput, let candidate = resultCandidate,
              keptItemID == nil, !isSaving else { return false }
        isSaving = true
        defer { isSaving = false }

        let chosen = resultPreset
        let parameters: [String: String] = [
            "capability": StudioCapability.imageToVideo.rawValue,
            "preset": chosen.rawValue,
            "durationSeconds": String(format: "%.0f", chosen.durationSeconds),
            "locality": candidate.locality.rawValue,
            "aspect": aspect.rawValue,
        ]
        let generation = GenerationMeta(providerID: candidate.id,
                                        model: candidate.modelID,
                                        prompt: chosen.prompt,
                                        seed: output.seed,
                                        parameters: parameters,
                                        parentItemID: itemID)
        let uti = output.uti.conforms(to: .quickTimeMovie) ? UTType.quickTimeMovie.identifier : "public.mpeg-4"
        let metadata = ImportMetadata(kind: .video, uti: uti, source: .studio, generation: generation)
        do {
            let item = try await store.add(data: output.data, metadata: metadata)
            keptItemID = item.id
            Haptics.success()
            return true
        } catch {
            errorText = "Couldn't save to your vault. The clip is still here; try Keep again."
            Haptics.error()
            return false
        }
    }

    /// Back to the styles, ready for another go.
    func tryAnother() {
        discardResult()
        errorText = nil
        Haptics.tap()
    }

    /// Stops everything and deletes the plaintext clip. Call when the sheet goes away.
    func cleanup() {
        runTask?.cancel()
        runTask = nil
        runToken = UUID()
        isGenerating = false
        discardResult()
    }

    private func startPlayback(_ url: URL) {
        let queue = AVQueuePlayer()
        queue.isMuted = isMuted
        queue.actionAtItemEnd = .advance
        looper = AVPlayerLooper(player: queue, templateItem: AVPlayerItem(url: url))
        player = queue
        queue.play()
    }

    private func discardResult() {
        player?.pause()
        looper?.disableLooping()
        looper = nil
        player?.removeAllItems()
        player = nil
        if let url = resultURL { try? FileManager.default.removeItem(at: url) }
        resultURL = nil
        resultOutput = nil
        resultCandidate = nil
        keptItemID = nil
    }

    /// `tmp/sanctum-plain/bring-to-life/<uuid>.<ext>`, complete file protection. Wiped with the rest of the
    /// plaintext area on lock and launch.
    nonisolated static func writeTemporary(_ data: Data, uti: UTType) async -> URL? {
        await Task.detached(priority: .utility) { () -> URL? in
            let directory = VaultPaths.plaintextRoot.appendingPathComponent("bring-to-life", isDirectory: true)
            let ext = uti.preferredFilenameExtension ?? "mp4"
            let url = directory.appendingPathComponent(UUID().uuidString, isDirectory: false).appendingPathExtension(ext)
            do {
                try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                try data.write(to: url, options: [.atomic, .completeFileProtection])
                return url
            } catch {
                try? FileManager.default.removeItem(at: url)
                return nil
            }
        }.value
    }
}

// MARK: - Sheet

/// "✦ Bring to life": turns a vault photo into a short looping video with a cloud video service.
struct BringToLifeSheet: View {
    let itemID: UUID

    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var model: BringToLifeModel

    init(itemID: UUID, slot: VaultSlot) {
        self.itemID = itemID
        _model = State(initialValue: BringToLifeModel(itemID: itemID, slot: slot))
    }

    private let presetColumns = [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    stage
                    if let blocking = model.blockingText {
                        notice(blocking, symbol: "photo.badge.exclamationmark")
                    } else if !model.isLoading && model.candidates.isEmpty {
                        noProviderState
                    } else {
                        if let candidate = model.selectedCandidate {
                            privacyLine(candidate)
                        }
                        if model.hasResult {
                            resultActions
                        } else {
                            presetGrid
                            generateControls
                        }
                    }
                    if let error = model.errorText {
                        notice(error, symbol: "exclamationmark.triangle.fill", tint: Theme.danger)
                    }
                }
                .padding(.horizontal, Theme.gutter)
                .padding(.top, 8)
                .padding(.bottom, 32)
            }
            .scrollIndicators(.hidden)
            .sanctumBackground()
            .navigationTitle("Bring to life")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        Haptics.tap()
                        dismiss()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 15, weight: .semibold))
                    }
                    .accessibilityLabel(Text("Close"))
                    .accessibilityIdentifier("bringToLife.close")
                }
            }
        }
        .tint(Theme.accent)
        .interactiveDismissDisabled(model.isGenerating)
        .task { await model.load(store: app.store) }
        .onDisappear { model.cleanup() }
        .onChange(of: app.isUnlocked) { _, unlocked in
            if !unlocked { model.cleanup() }
        }
    }

    // MARK: Stage

    private var stage: some View {
        let shape = RoundedRectangle(cornerRadius: Theme.corner, style: .continuous)
        return ZStack {
            Theme.surface
            if let player = model.player {
                LoopingVideoView(player: player)
                    .transition(.opacity)
            } else if let photo = model.photo {
                Image(uiImage: photo)
                    .resizable()
                    .scaledToFit()
                    .overlay {
                        if model.isGenerating { GeneratingShimmer() }
                    }
            } else if model.isLoading {
                ProgressView().tint(Theme.textTertiary)
            } else {
                Image(systemName: "photo")
                    .font(.system(size: 34))
                    .foregroundStyle(Theme.textTertiary)
            }
        }
        .aspectRatio(max(0.5, min(model.photoAspect, 2)), contentMode: .fit)
        .frame(maxWidth: .infinity, maxHeight: 460)
        .clipShape(shape)
        .overlay(shape.strokeBorder(Theme.hairline, lineWidth: 1))
        .overlay(alignment: .bottomTrailing) {
            if model.hasResult {
                GlassIconButton(systemName: model.isMuted ? "speaker.slash.fill" : "speaker.wave.2.fill",
                                label: model.isMuted ? "Sound on" : "Sound off") {
                    model.isMuted.toggle()
                }
                .padding(12)
                .accessibilityIdentifier("bringToLife.mute")
            }
        }
        .animation(Theme.spring, value: model.hasResult)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("bringToLife.stage")
    }

    // MARK: Provider

    private func privacyLine(_ candidate: BringToLifeModel.Candidate) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Image(systemName: candidate.symbol)
                    .foregroundStyle(Theme.accent)
                Text("Your photo will be sent to \(candidate.providerName) to make the video.")
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.textSecondary)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 4)
                if model.candidates.count > 1 && !model.isGenerating && !model.hasResult {
                    Menu {
                        ForEach(model.candidates) { option in
                            Button {
                                model.selectedProviderID = option.id
                                Haptics.tap()
                            } label: {
                                if option.id == candidate.id {
                                    Label(option.providerName, systemImage: "checkmark")
                                } else {
                                    Text(option.providerName)
                                }
                            }
                        }
                    } label: {
                        Text("Change")
                            .font(SanctumFont.body(14, weight: .semibold))
                            .foregroundStyle(Theme.accent)
                    }
                    .accessibilityIdentifier("bringToLife.changeProvider")
                }
            }
            HStack(spacing: 8) {
                LocalityBadge(locality: candidate.locality)
                Text(candidate.modelName)
                    .font(SanctumFont.body(12))
                    .foregroundStyle(Theme.textTertiary)
                    .lineLimit(1)
            }
        }
        .padding(14)
        .sanctumCard(cornerRadius: Theme.cornerSmall + 4)
        .accessibilityElement(children: .contain)
    }

    private var noProviderState: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Bring to life needs a video service")
                .font(SanctumFont.title(20))
                .foregroundStyle(Theme.textPrimary)
            Text("Add a Grok Imagine (xAI) or Gemini key in Studio settings, then come back to this photo.")
                .font(SanctumFont.body(15))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
            Button("Open Studio") {
                app.selectedTab = .studio
                app.sheet = nil
                dismiss()
            }
            .buttonStyle(SanctumButtonStyle(kind: .secondary))
            .accessibilityIdentifier("bringToLife.openStudio")
        }
    }

    // MARK: Presets

    private var presetGrid: some View {
        VStack(alignment: .leading, spacing: 12) {
            Eyebrow("Motion")
            LazyVGrid(columns: presetColumns, spacing: 12) {
                ForEach(BringToLifePreset.allCases) { preset in
                    presetCard(preset)
                }
            }
        }
    }

    private func presetCard(_ preset: BringToLifePreset) -> some View {
        let isSelected = preset == model.preset
        let shape = RoundedRectangle(cornerRadius: Theme.cornerSmall + 2, style: .continuous)
        return Button {
            model.preset = preset
            Haptics.tap()
        } label: {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Image(systemName: preset.symbol)
                        .font(.system(size: 17, weight: .semibold))
                        .foregroundStyle(isSelected ? Theme.accent : Theme.textSecondary)
                    Spacer()
                    Text("\(Int(preset.durationSeconds)) s")
                        .font(SanctumFont.mono(12))
                        .foregroundStyle(Theme.textTertiary)
                }
                Text(preset.title)
                    .font(SanctumFont.body(15, weight: .semibold))
                    .foregroundStyle(Theme.textPrimary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.85)
                Text(preset.subtitle)
                    .font(SanctumFont.body(12))
                    .foregroundStyle(Theme.textSecondary)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(12)
            .frame(maxWidth: .infinity, minHeight: 104, alignment: .topLeading)
            .background(shape.fill(isSelected ? Theme.accent.opacity(0.10) : Theme.surface))
            .overlay(shape.strokeBorder(isSelected ? Theme.accent.opacity(0.7) : Theme.hairline,
                                        lineWidth: isSelected ? 1.5 : 1))
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .disabled(model.isGenerating)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
        .accessibilityIdentifier("bringToLife.preset.\(preset.rawValue)")
    }

    // MARK: Generate

    @ViewBuilder
    private var generateControls: some View {
        if model.isGenerating {
            VStack(spacing: 12) {
                if model.progress >= 0 {
                    ProgressView(value: min(max(model.progress, 0), 1))
                        .tint(Theme.accent)
                } else {
                    ProgressView()
                        .tint(Theme.accent)
                }
                Text(model.statusText)
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.textSecondary)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                    .contentTransition(.opacity)
                Text("Videos usually take a minute or two. Keep Sanctum open.")
                    .font(SanctumFont.body(12))
                    .foregroundStyle(Theme.textTertiary)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                Button("Cancel") { model.cancel() }
                    .buttonStyle(SanctumButtonStyle(kind: .secondary))
                    .accessibilityIdentifier("bringToLife.cancel")
            }
            .padding(.top, 4)
        } else {
            Button {
                model.generate()
            } label: {
                Label("Bring to life", systemImage: "sparkles")
            }
            .buttonStyle(SanctumButtonStyle(kind: .primary))
            .disabled(!model.canGenerate)
            .accessibilityIdentifier("bringToLife.generate")
        }
    }

    // MARK: Result

    private var resultActions: some View {
        VStack(spacing: 12) {
            Button {
                Task {
                    let store = app.store
                    if await model.keep(store: store), app.isShowing(store) {
                        app.showToast("Saved to your vault")
                        dismiss()
                    }
                }
            } label: {
                if model.isSaving {
                    ProgressView().tint(Color.black)
                } else {
                    Label("Keep in vault", systemImage: "lock.fill")
                }
            }
            .buttonStyle(SanctumButtonStyle(kind: .primary))
            .disabled(model.isSaving || model.keptItemID != nil)
            .accessibilityIdentifier("bringToLife.keep")

            Button {
                model.tryAnother()
            } label: {
                Label("Try another", systemImage: "arrow.triangle.2.circlepath")
            }
            .buttonStyle(SanctumButtonStyle(kind: .secondary))
            .disabled(model.isSaving)
            .accessibilityIdentifier("bringToLife.tryAnother")
        }
    }

    // MARK: Pieces

    private func notice(_ text: String, symbol: String, tint: Color = Theme.textSecondary) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: symbol)
                .foregroundStyle(tint)
            Text(text)
                .font(SanctumFont.body(14))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(14)
        .sanctumCard(cornerRadius: Theme.cornerSmall + 4)
    }
}

/// A slow champagne sweep over the photo while the video is made.
private struct GeneratingShimmer: View {
    @State private var phase: CGFloat = -1

    var body: some View {
        GeometryReader { proxy in
            LinearGradient(
                colors: [Theme.accent.opacity(0), Theme.accent.opacity(0.22), Theme.accent.opacity(0)],
                startPoint: .leading,
                endPoint: .trailing
            )
            .frame(width: proxy.size.width * 0.6)
            .offset(x: phase * proxy.size.width)
            .blendMode(.plusLighter)
        }
        .background(Color.black.opacity(0.18))
        .allowsHitTesting(false)
        .onAppear {
            withAnimation(.easeInOut(duration: 1.8).repeatForever(autoreverses: false)) {
                phase = 1.2
            }
        }
        .accessibilityHidden(true)
    }
}

/// AVPlayerLayer-backed view for the looping result.
private struct LoopingVideoView: UIViewRepresentable {
    let player: AVPlayer

    func makeUIView(context: Context) -> PlayerLayerView {
        let view = PlayerLayerView()
        view.backgroundColor = .clear
        view.setPlayer(player)
        return view
    }

    func updateUIView(_ uiView: PlayerLayerView, context: Context) {
        uiView.setPlayer(player)
    }

    static func dismantleUIView(_ uiView: PlayerLayerView, coordinator: ()) {
        uiView.setPlayer(nil)
    }
}

private final class PlayerLayerView: UIView {
    override class var layerClass: AnyClass { AVPlayerLayer.self }

    func setPlayer(_ player: AVPlayer?) {
        guard let playerLayer = layer as? AVPlayerLayer else { return }
        if playerLayer.player !== player { playerLayer.player = player }
        playerLayer.videoGravity = .resizeAspect
    }
}

// MARK: - Viewer hook

/// The "✦ Bring to life" pill the viewer shows above its bottom bar for photos.
struct BringToLifeButton: View {
    var action: () -> Void

    /// Photos and Live Photos that are not in Recently Deleted.
    static func canBringToLife(_ item: MediaItem) -> Bool {
        (item.kind == .photo || item.kind == .livePhoto) && !item.isTrashed
    }

    var body: some View {
        Button {
            Haptics.tap()
            action()
        } label: {
            Text("\u{2726} Bring to life")
                .font(SanctumFont.body(14, weight: .semibold))
                .foregroundStyle(Theme.accent)
                .padding(.horizontal, 16)
                .frame(minHeight: 36)
                .contentShape(Capsule())
                .sanctumGlass(cornerRadius: 18, interactive: true)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("Bring to life"))
        .accessibilityHint(Text("Turns this photo into a short looping video"))
        .accessibilityIdentifier(AXID.viewerBringToLife)
    }
}
