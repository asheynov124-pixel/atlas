// State and rendering loop for the photo editor. Previews render on a screen-sized copy, one frame at a
// time ("latest wins"), so dragging a dial never queues up stale work.

import SwiftUI
import UIKit
import CoreImage
import Observation

enum EditorTool: String, CaseIterable, Identifiable {
    case adjust, filters, crop, magic

    var id: String { rawValue }

    var title: String {
        switch self {
        case .adjust: return "Adjust"
        case .filters: return "Filters"
        case .crop: return "Crop"
        case .magic: return "Magic"
        }
    }

    var symbol: String {
        switch self {
        case .adjust: return "dial.medium"
        case .filters: return "camera.filters"
        case .crop: return "crop.rotate"
        case .magic: return "wand.and.stars"
        }
    }
}

enum EditorPhase: Equatable {
    case loading
    case ready
    case video
    case unsupported(String)
    case failed(String)
}

/// Which value the dial edits in the Crop tool.
enum CropDialMode: String, CaseIterable, Identifiable {
    case straighten, zoom
    var id: String { rawValue }
    var title: String { self == .straighten ? "Straighten" : "Zoom" }
}

@MainActor
@Observable
final class EditorModel {
    let itemID: UUID

    private(set) var item: MediaItem?
    private(set) var phase: EditorPhase = .loading
    private(set) var recipe = EditRecipe()
    /// Rendered preview of the current recipe.
    private(set) var editedImage: UIImage?
    /// The untouched photo, for press-and-hold compare.
    private(set) var originalImage: UIImage?
    /// Decrypted vault preview shown while the editable copy is prepared.
    private(set) var placeholder: UIImage?
    private(set) var tool: EditorTool = .adjust
    private(set) var presetThumbnails: [String: UIImage] = [:]
    private(set) var originalThumbnail: UIImage?
    private(set) var isSaving = false
    /// Shown over the photo while Vision works ("Finding the subject…").
    private(set) var busyMessage: String?

    var selectedAdjustment: EditAdjustment = .exposure
    var cropDialMode: CropDialMode = .straighten
    var isShowingOriginal = false
    /// Inline, dismissible problem description.
    var notice: String?

    private var previewSource: PhotoEditEngine.Source?
    private var thumbnailSource: PhotoEditEngine.Source?
    private var isRendering = false
    private var needsRender = false

    init(itemID: UUID) {
        self.itemID = itemID
    }

    var hasEdits: Bool { !recipe.isIdentity }
    var isCutout: Bool { recipe.removeBackground && previewSource?.subjectMask != nil }

    // MARK: Loading

    func load(store: VaultStore) async {
        guard phase == .loading, previewSource == nil else { return }
        guard let item = store.item(id: itemID) else {
            phase = .failed("This item is no longer in the vault.")
            return
        }
        self.item = item
        placeholder = await store.preview(for: itemID)

        switch item.kind {
        case .video, .gif:
            phase = .video
            return
        case .audio:
            phase = .unsupported("Audio can't be edited here yet. Open it in Studio to make something new from it.")
            return
        case .photo, .livePhoto:
            break
        }

        do {
            let data = try await store.originalData(for: itemID)
            let decoded = await Task.detached(priority: .userInitiated) { () -> (CGImage, CGImage)? in
                let engine = PhotoEditEngine.shared
                guard let preview = engine.decodeImage(from: data, maxPixelSize: 2048),
                      let thumbnail = engine.decodeImage(from: data, maxPixelSize: 220) else { return nil }
                return (preview, thumbnail)
            }.value
            guard let decoded else {
                phase = .failed(PhotoEditError.decodeFailed.errorDescription ?? "This photo couldn't be opened.")
                return
            }
            let (preview, thumbnail) = decoded
            previewSource = PhotoEditEngine.Source(image: CIImage(cgImage: preview))
            thumbnailSource = PhotoEditEngine.Source(image: CIImage(cgImage: thumbnail))
            let original = UIImage(cgImage: preview)
            originalImage = original
            editedImage = original
            originalThumbnail = UIImage(cgImage: thumbnail)
            phase = .ready
            renderPresetThumbnails()
        } catch {
            phase = .failed("This photo couldn't be decrypted for editing.")
        }
    }

    // MARK: Tools

    func select(tool newTool: EditorTool) {
        guard newTool != tool else { return }
        let cropChanged = (newTool == .crop) != (tool == .crop)
        tool = newTool
        isShowingOriginal = false
        Haptics.tap()
        if cropChanged { scheduleRender() }
    }

    func value(of adjustment: EditAdjustment) -> Double { recipe[adjustment] }

    func setValue(_ value: Double, for adjustment: EditAdjustment) {
        recipe[adjustment] = value
        scheduleRender()
    }

    func resetAdjustment(_ adjustment: EditAdjustment) {
        recipe[adjustment] = 0
        scheduleRender()
    }

    func toggleAuto() async {
        if !recipe.autoEnhance, previewSource?.autoFilters == nil, let source = previewSource {
            let filters = await Task.detached(priority: .userInitiated) {
                PhotoEditEngine.Box(PhotoEditEngine.shared.autoFilters(for: source.image))
            }.value
            previewSource?.autoFilters = filters.value
        }
        recipe.autoEnhance.toggle()
        Haptics.tap()
        scheduleRender()
    }

    func selectPreset(_ id: String?) {
        recipe.presetID = id
        if id != nil, recipe.presetIntensity < 0.05 { recipe.presetIntensity = 1 }
        Haptics.tap()
        scheduleRender()
    }

    func setPresetIntensity(_ value: Double) {
        recipe.presetIntensity = min(max(value, 0), 1)
        scheduleRender()
    }

    func rotateLeft() {
        recipe.quarterTurns = (recipe.quarterTurns + 1) % 4
        recipe.cropCenterX = 0.5
        recipe.cropCenterY = 0.5
        Haptics.tap()
        scheduleRender()
    }

    func flip() {
        recipe.isFlipped.toggle()
        Haptics.tap()
        scheduleRender()
    }

    func setStraighten(_ degrees: Double) {
        recipe.straightenDegrees = min(max(degrees, -45), 45)
        scheduleRender()
    }

    func setCropAspect(_ aspect: CropAspect) {
        recipe.cropAspect = aspect
        recipe.cropCenterX = 0.5
        recipe.cropCenterY = 0.5
        scheduleRender()
    }

    func setCropZoom(_ zoom: Double) {
        recipe.cropZoom = min(max(zoom, 1), 4)
        scheduleRender()
    }

    /// Moves the crop window; the overlay shows the change live, the photo re-renders when you leave Crop.
    func setCropCenter(x: Double, y: Double) {
        recipe.cropCenterX = min(max(x, 0), 1)
        recipe.cropCenterY = min(max(y, 0), 1)
    }

    func resetGeometry() {
        recipe.quarterTurns = 0
        recipe.isFlipped = false
        recipe.straightenDegrees = 0
        recipe.cropAspect = .original
        recipe.cropZoom = 1
        recipe.cropCenterX = 0.5
        recipe.cropCenterY = 0.5
        Haptics.tap()
        scheduleRender()
    }

    func setRemoveBackground(_ enabled: Bool) async {
        if enabled {
            guard await ensureSubjectMask() else { return }
        }
        recipe.removeBackground = enabled
        if enabled { Haptics.success() } else { Haptics.tap() }
        scheduleRender()
    }

    func setPortraitBlurEnabled(_ enabled: Bool) async {
        if enabled {
            guard await ensureSubjectMask() else { return }
            recipe.portraitBlur = recipe.portraitBlur > 0.001 ? recipe.portraitBlur : 0.5
            Haptics.success()
        } else {
            recipe.portraitBlur = 0
            Haptics.tap()
        }
        scheduleRender()
    }

    func setPortraitBlurAmount(_ amount: Double) {
        recipe.portraitBlur = min(max(amount, 0.05), 1)
        scheduleRender()
    }

    func toggleUpscale() {
        recipe.upscale2x.toggle()
        Haptics.tap()
    }

    func resetAll() {
        recipe = EditRecipe()
        Haptics.warning()
        scheduleRender()
    }

    // MARK: Saving

    /// Renders the recipe at full resolution and adds the result as a new vault item. Returns success.
    func saveCopy(store: VaultStore) async -> Bool {
        guard let item, !isSaving, phase == .ready else { return false }
        isSaving = true
        defer { isSaving = false }
        let recipe = self.recipe
        do {
            let data = try await store.originalData(for: itemID)
            let encoded = try await Task.detached(priority: .userInitiated) {
                try PhotoEditEngine.shared.renderFullResolution(recipe, originalData: data)
            }.value
            let generation = GenerationMeta(providerID: "on-device",
                                            model: "core-image",
                                            prompt: recipe.summary,
                                            parameters: recipe.parameterStrings(),
                                            parentItemID: itemID)
            let metadata = ImportMetadata(kind: .photo,
                                          uti: encoded.uti.identifier,
                                          source: .studio,
                                          createdAt: item.createdAt,
                                          originalFilename: nil,
                                          location: item.location,
                                          generation: generation)
            try await store.add(data: encoded.data, metadata: metadata)
            return true
        } catch let error as PhotoEditError {
            notice = error.errorDescription
            return false
        } catch {
            notice = "The copy couldn't be saved. Your original is untouched."
            return false
        }
    }

    // MARK: Rendering

    private func ensureSubjectMask() async -> Bool {
        if previewSource?.subjectMask != nil { return true }
        guard let source = previewSource else { return false }
        busyMessage = "Finding the subject…"
        let result = await Task.detached(priority: .userInitiated) { () -> PhotoEditEngine.Box<CIImage?> in
            PhotoEditEngine.Box(try? PhotoEditEngine.shared.subjectMask(for: source.image))
        }.value
        busyMessage = nil
        guard let mask = result.value else {
            notice = PhotoEditError.noSubject.errorDescription
            Haptics.warning()
            return false
        }
        previewSource?.subjectMask = mask
        return true
    }

    /// Renders now if idle, otherwise once the current frame finishes.
    func scheduleRender() {
        needsRender = true
        guard !isRendering, let source = previewSource else { return }
        isRendering = true
        needsRender = false
        let recipe = self.recipe
        let includeCrop = tool != .crop
        Task { [weak self] in
            let rendered = await Task.detached(priority: .userInitiated) { () -> CGImage? in
                let engine = PhotoEditEngine.shared
                return engine.makeCGImage(engine.render(recipe, source: source, includeCrop: includeCrop))
            }.value
            guard let self else { return }
            if let rendered { self.editedImage = UIImage(cgImage: rendered) }
            self.isRendering = false
            if self.needsRender { self.scheduleRender() }
        }
    }

    private func renderPresetThumbnails() {
        guard let source = thumbnailSource else { return }
        Task { [weak self] in
            let rendered = await Task.detached(priority: .utility) { () -> [(String, CGImage)] in
                let engine = PhotoEditEngine.shared
                var output: [(String, CGImage)] = []
                for preset in FilterPreset.all {
                    var recipe = EditRecipe()
                    recipe.presetID = preset.id
                    if let image = engine.makeCGImage(engine.render(recipe, source: source)) {
                        output.append((preset.id, image))
                    }
                }
                return output
            }.value
            guard let self else { return }
            var thumbnails: [String: UIImage] = [:]
            for (id, image) in rendered { thumbnails[id] = UIImage(cgImage: image) }
            self.presetThumbnails = thumbnails
        }
    }
}

extension PhotoEditEngine {
    /// Carries non-Sendable Core Image values out of a detached task.
    struct Box<Value>: @unchecked Sendable {
        let value: Value
        init(_ value: Value) { self.value = value }
    }
}
