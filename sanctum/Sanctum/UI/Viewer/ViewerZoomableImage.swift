import SwiftUI
import UIKit

/// A UIScrollView-backed zoomable image: pinch, double-tap to zoom, pan, single tap and long press.
/// The image view keeps the photo's aspect at "fit" size, so swapping the preview for the full-resolution
/// decode never moves the picture or resets the zoom.
struct ViewerZoomableImage: UIViewRepresentable {
    let image: UIImage?
    /// Used before any image has decoded.
    let fallbackAspectRatio: CGFloat
    /// Long edge of the original, used to allow zooming to at least 1:1 pixels.
    let pixelLongEdge: CGFloat
    /// When false (page scrolled away) the zoom is reset without animation.
    let isActive: Bool
    let onSingleTap: () -> Void
    let onZoomScaleChange: (CGFloat) -> Void
    let onLongPress: ((Bool) -> Void)?

    func makeUIView(context: Context) -> ViewerZoomScrollView {
        ViewerZoomScrollView(frame: .zero)
    }

    func updateUIView(_ view: ViewerZoomScrollView, context: Context) {
        view.onSingleTap = onSingleTap
        view.onZoomScaleChange = onZoomScaleChange
        view.onLongPress = onLongPress
        view.display(image, fallbackAspectRatio: fallbackAspectRatio, pixelLongEdge: pixelLongEdge)
        if !isActive { view.resetZoom(animated: false) }
    }
}

final class ViewerZoomScrollView: UIScrollView, UIScrollViewDelegate {
    var onSingleTap: (() -> Void)?
    var onZoomScaleChange: ((CGFloat) -> Void)?
    var onLongPress: ((Bool) -> Void)? {
        didSet { longPressRecognizer.isEnabled = onLongPress != nil }
    }

    private let imageView = UIImageView()
    private let longPressRecognizer = UILongPressGestureRecognizer()
    private var aspectRatio: CGFloat = 0
    private var pixelLongEdge: CGFloat = 0
    private var laidOutSize: CGSize = .zero
    /// Suppresses zoom callbacks while the view resets itself (often inside a SwiftUI update).
    private var isAdjustingProgrammatically = false

    override init(frame: CGRect) {
        super.init(frame: frame)
        delegate = self
        backgroundColor = .clear
        showsHorizontalScrollIndicator = false
        showsVerticalScrollIndicator = false
        contentInsetAdjustmentBehavior = .never
        decelerationRate = .fast
        bouncesZoom = true
        alwaysBounceHorizontal = false
        alwaysBounceVertical = false
        minimumZoomScale = 1
        maximumZoomScale = 3

        imageView.contentMode = .scaleAspectFill
        imageView.clipsToBounds = true
        imageView.isAccessibilityElement = false
        addSubview(imageView)

        let doubleTap = UITapGestureRecognizer(target: self, action: #selector(handleDoubleTap(_:)))
        doubleTap.numberOfTapsRequired = 2
        addGestureRecognizer(doubleTap)

        let singleTap = UITapGestureRecognizer(target: self, action: #selector(handleSingleTap))
        singleTap.require(toFail: doubleTap)
        addGestureRecognizer(singleTap)

        longPressRecognizer.addTarget(self, action: #selector(handleLongPress(_:)))
        longPressRecognizer.minimumPressDuration = 0.28
        longPressRecognizer.isEnabled = false
        addGestureRecognizer(longPressRecognizer)
    }

    required init?(coder: NSCoder) {
        return nil
    }

    func display(_ image: UIImage?, fallbackAspectRatio: CGFloat, pixelLongEdge: CGFloat) {
        if imageView.image !== image { imageView.image = image }
        self.pixelLongEdge = pixelLongEdge

        var aspect = fallbackAspectRatio
        if let size = image?.size, size.width > 0, size.height > 0 { aspect = size.width / size.height }
        guard aspect > 0 else { return }
        // Thumbnail → preview → original differ by rounding only; relayout on real changes.
        if aspectRatio <= 0 || abs(aspect - aspectRatio) / aspectRatio > 0.01 {
            aspectRatio = aspect
            relayout()
        } else {
            updateMaximumZoom()
        }
    }

    func resetZoom(animated: Bool) {
        guard zoomScale > minimumZoomScale + 0.001 else { return }
        isAdjustingProgrammatically = !animated
        setZoomScale(minimumZoomScale, animated: animated)
        isAdjustingProgrammatically = false
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        if bounds.size != laidOutSize {
            laidOutSize = bounds.size
            relayout()
        }
    }

    // MARK: Layout

    private func relayout() {
        guard bounds.width > 0, bounds.height > 0, aspectRatio > 0 else { return }
        isAdjustingProgrammatically = true
        zoomScale = minimumZoomScale

        let fitted: CGSize
        if bounds.width / bounds.height > aspectRatio {
            fitted = CGSize(width: bounds.height * aspectRatio, height: bounds.height)
        } else {
            fitted = CGSize(width: bounds.width, height: bounds.width / aspectRatio)
        }
        imageView.frame = CGRect(origin: .zero, size: fitted)
        contentSize = fitted
        centerContent()
        contentOffset = CGPoint(x: -contentInset.left, y: -contentInset.top)
        updateMaximumZoom()
        isAdjustingProgrammatically = false
    }

    private func centerContent() {
        let size = imageView.frame.size
        let horizontal = max(0, (bounds.width - size.width) / 2)
        let vertical = max(0, (bounds.height - size.height) / 2)
        let insets = UIEdgeInsets(top: vertical, left: horizontal, bottom: vertical, right: horizontal)
        if contentInset != insets { contentInset = insets }
    }

    private func updateMaximumZoom() {
        let fittedLongEdge = max(imageView.bounds.width, imageView.bounds.height)
        let displayScale = traitCollection.displayScale > 0 ? traitCollection.displayScale : 3
        let nativeScale = fittedLongEdge > 0 ? pixelLongEdge / (fittedLongEdge * displayScale) : 1
        maximumZoomScale = min(8, max(3, nativeScale * 1.5))
    }

    // MARK: UIScrollViewDelegate

    func viewForZooming(in scrollView: UIScrollView) -> UIView? {
        imageView
    }

    func scrollViewDidZoom(_ scrollView: UIScrollView) {
        centerContent()
        if !isAdjustingProgrammatically { onZoomScaleChange?(zoomScale) }
    }

    // MARK: Gestures

    @objc private func handleSingleTap() {
        onSingleTap?()
    }

    @objc private func handleDoubleTap(_ recognizer: UITapGestureRecognizer) {
        if zoomScale > minimumZoomScale + 0.01 {
            setZoomScale(minimumZoomScale, animated: true)
            return
        }
        let target = min(maximumZoomScale, 2.5)
        let point = recognizer.location(in: imageView)
        let width = bounds.width / target
        let height = bounds.height / target
        zoom(to: CGRect(x: point.x - width / 2, y: point.y - height / 2, width: width, height: height), animated: true)
    }

    @objc private func handleLongPress(_ recognizer: UILongPressGestureRecognizer) {
        switch recognizer.state {
        case .began:
            onLongPress?(true)
        case .ended, .cancelled, .failed:
            onLongPress?(false)
        default:
            break
        }
    }
}
