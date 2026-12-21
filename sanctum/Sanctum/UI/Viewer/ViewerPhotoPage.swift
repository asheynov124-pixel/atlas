import SwiftUI
import UIKit

/// Photo, GIF and Live Photo page: thumbnail → preview → (when zoomed past 1.5×) full original decode.
/// Live Photos play their paired motion while long-pressed, drawn over the still.
struct ViewerPhotoPage: View {
    let item: MediaItem
    let store: VaultStore
    let isCurrent: Bool
    let livePlayRequest: Int
    let onToggleChrome: () -> Void
    let onZoomChanged: (Bool) -> Void

    private enum Quality: Int, Comparable {
        case none, thumbnail, preview, original
        static func < (lhs: Quality, rhs: Quality) -> Bool { lhs.rawValue < rhs.rawValue }
    }

    @State private var image: UIImage?
    @State private var quality: Quality
    @State private var originalRequested = false
    @State private var isZoomed = false
    @State private var motion = ViewerPlayerModel()
    @State private var isMotionVisible = false

    init(item: MediaItem, store: VaultStore, isCurrent: Bool, livePlayRequest: Int,
         onToggleChrome: @escaping () -> Void, onZoomChanged: @escaping (Bool) -> Void) {
        self.item = item
        self.store = store
        self.isCurrent = isCurrent
        self.livePlayRequest = livePlayRequest
        self.onToggleChrome = onToggleChrome
        self.onZoomChanged = onZoomChanged
        let cached = store.cachedThumbnail(for: item.id)
        _image = State(initialValue: cached)
        _quality = State(initialValue: cached == nil ? .none : .thumbnail)
    }

    var body: some View {
        ZStack {
            ViewerZoomableImage(image: image,
                                fallbackAspectRatio: item.aspectRatio,
                                pixelLongEdge: CGFloat(max(item.pixelWidth, item.pixelHeight)),
                                isActive: isCurrent,
                                onSingleTap: onToggleChrome,
                                onZoomScaleChange: handleZoomScale,
                                onLongPress: item.kind == .livePhoto ? handleLongPress : nil)

            if isMotionVisible {
                ViewerPlayerLayerView(player: motion.player)
                    .aspectRatio(item.aspectRatio, contentMode: .fit)
                    .allowsHitTesting(false)
                    .transition(.opacity)
            }

            if image == nil {
                ProgressView().tint(Theme.textSecondary)
            }
        }
        .ignoresSafeArea()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(MediaDescriptions.kindName(item.kind))
        .accessibilityAddTraits(.isImage)
        .task(id: item.id) { await loadDisplayImage() }
        .onChange(of: isCurrent) { _, current in
            guard !current else { return }
            stopMotion()
            if isZoomed {
                isZoomed = false
                onZoomChanged(false)
            }
        }
        .onChange(of: livePlayRequest) {
            if isCurrent && item.kind == .livePhoto && !isZoomed { playMotion() }
        }
        .onDisappear { motion.tearDown() }
    }

    // MARK: Loading

    private func loadDisplayImage() async {
        if image == nil, let cached = store.cachedThumbnail(for: item.id) {
            image = cached
            quality = .thumbnail
        }
        if item.kind == .gif, let animated = await loadAnimatedGIF() {
            image = animated
            quality = .original
            return
        }
        if quality < .preview, let preview = await store.preview(for: item.id), !Task.isCancelled, quality < .preview {
            image = preview
            quality = .preview
        } else if quality < .thumbnail, let thumbnail = await store.thumbnail(for: item.id), !Task.isCancelled {
            image = thumbnail
            quality = .thumbnail
        }
    }

    private func loadAnimatedGIF() async -> UIImage? {
        guard let data = try? await store.originalData(for: item.id) else { return nil }
        return await Task.detached(priority: .userInitiated) {
            ViewerImageDecoder.animatedImage(data)
        }.value
    }

    /// Decodes the original lazily, the first time the user zooms past 1.5×.
    private func requestOriginal() {
        guard !originalRequested, item.kind != .gif, quality < .original else { return }
        originalRequested = true
        let id = item.id
        Task {
            guard let data = try? await store.originalData(for: id) else {
                originalRequested = false
                return
            }
            let decoded = await Task.detached(priority: .userInitiated) {
                ViewerImageDecoder.downsample(data, maxPixelSize: 6144)
            }.value
            if let decoded {
                image = decoded
                quality = .original
            }
        }
    }

    // MARK: Zoom

    private func handleZoomScale(_ scale: CGFloat) {
        let zoomed = scale > 1.02
        if zoomed != isZoomed {
            isZoomed = zoomed
            onZoomChanged(zoomed)
            if zoomed { stopMotion() }
        }
        if scale > 1.5 { requestOriginal() }
    }

    // MARK: Live Photo motion

    private func handleLongPress(_ pressing: Bool) {
        if pressing {
            guard !isZoomed else { return }
            playMotion()
        } else {
            stopMotion()
        }
    }

    private func playMotion() {
        motion.load(store: store, itemID: item.id, variant: .livePhotoVideo, knownDuration: item.duration)
        guard motion.player != nil else { return }
        motion.onPlaybackEnded = { stopMotion() }
        motion.restart()
        Haptics.tap()
        withAnimation(.easeOut(duration: 0.15)) { isMotionVisible = true }
    }

    private func stopMotion() {
        guard isMotionVisible else { return }
        motion.pause()
        withAnimation(.easeIn(duration: 0.3)) { isMotionVisible = false }
    }
}
