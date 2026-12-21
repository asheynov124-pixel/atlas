// The photo on black: press and hold to see the original, crop window overlay in the Crop tool.

import SwiftUI

struct EditorCanvas: View {
    @Bindable var model: EditorModel

    @State private var cropDragStart: CGPoint?

    var body: some View {
        GeometryReader { geo in
            let image = displayedImage
            ZStack {
                if let image {
                    let fitted = fittedSize(for: image.size, in: geo.size)
                    ZStack {
                        if model.isCutout && !model.isShowingOriginal {
                            TransparencyCheckerboard()
                        }
                        Image(uiImage: image)
                            .resizable()
                            .interpolation(.high)
                            .scaledToFit()
                        if model.tool == .crop {
                            cropOverlay(imageSize: image.size, displaySize: fitted)
                        }
                    }
                    .frame(width: fitted.width, height: fitted.height)
                    .position(x: geo.size.width / 2, y: geo.size.height / 2)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(model.isShowingOriginal ? "Original photo" : "Edited photo")
                    .accessibilityHint(model.tool == .crop ? "Drag to move the crop." : "Touch and hold to compare with the original.")
                } else {
                    ProgressView().tint(Theme.accent)
                }

                if let busy = model.busyMessage {
                    VStack(spacing: 12) {
                        ProgressView().tint(Theme.accent)
                        Text(busy).font(SanctumFont.body(15, weight: .medium)).foregroundStyle(Theme.textPrimary)
                    }
                    .padding(22)
                    .sanctumGlass(cornerRadius: Theme.corner)
                    .transition(.opacity.combined(with: .scale(scale: 0.96)))
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
            .contentShape(Rectangle())
            .onLongPressGesture(minimumDuration: 0.15, maximumDistance: 60, perform: {}, onPressingChanged: { pressing in
                guard model.tool != .crop, model.hasEdits else { return }
                if pressing && !model.isShowingOriginal { Haptics.tap() }
                model.isShowingOriginal = pressing
            })
        }
        .overlay(alignment: .top) {
            if model.isShowingOriginal {
                Text("ORIGINAL")
                    .font(SanctumFont.eyebrow(11))
                    .tracking(1.6)
                    .foregroundStyle(Theme.textPrimary)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .sanctumGlass(cornerRadius: 14)
                    .padding(.top, 8)
                    .transition(.opacity)
            }
        }
        .animation(Theme.snappy, value: model.isShowingOriginal)
        .animation(Theme.snappy, value: model.busyMessage)
    }

    private var displayedImage: UIImage? {
        if model.isShowingOriginal, let original = model.originalImage { return original }
        return model.editedImage ?? model.placeholder
    }

    private func fittedSize(for imageSize: CGSize, in container: CGSize) -> CGSize {
        guard imageSize.width > 0, imageSize.height > 0, container.width > 0, container.height > 0 else { return .zero }
        let scale = min(container.width / imageSize.width, container.height / imageSize.height)
        return CGSize(width: imageSize.width * scale, height: imageSize.height * scale)
    }

    @ViewBuilder
    private func cropOverlay(imageSize: CGSize, displaySize: CGSize) -> some View {
        let normalized = model.recipe.cropRectNormalized(for: imageSize)
        let rect = CGRect(x: normalized.minX * displaySize.width,
                          y: normalized.minY * displaySize.height,
                          width: normalized.width * displaySize.width,
                          height: normalized.height * displaySize.height)
        ZStack(alignment: .topLeading) {
            Path { path in
                path.addRect(CGRect(origin: .zero, size: displaySize))
                path.addRect(rect)
            }
            .fill(Color.black.opacity(0.58), style: FillStyle(eoFill: true))

            CropFrame()
                .frame(width: rect.width, height: rect.height)
                .offset(x: rect.minX, y: rect.minY)
        }
        .frame(width: displaySize.width, height: displaySize.height, alignment: .topLeading)
        .contentShape(Rectangle())
        .gesture(
            DragGesture(minimumDistance: 1)
                .onChanged { gesture in
                    let start = cropDragStart ?? CGPoint(x: model.recipe.cropCenterX, y: model.recipe.cropCenterY)
                    if cropDragStart == nil { cropDragStart = start }
                    guard displaySize.width > 0, displaySize.height > 0 else { return }
                    // Keep the centre where the window can actually go, so the drag never feels stuck.
                    let halfWidth = normalized.width / 2, halfHeight = normalized.height / 2
                    let x = min(max(start.x + gesture.translation.width / displaySize.width, halfWidth), 1 - halfWidth)
                    let y = min(max(start.y + gesture.translation.height / displaySize.height, halfHeight), 1 - halfHeight)
                    model.setCropCenter(x: Double(x), y: Double(y))
                }
                .onEnded { _ in cropDragStart = nil }
        )
    }
}

/// Crop border with rule-of-thirds lines and corner brackets.
private struct CropFrame: View {
    var body: some View {
        GeometryReader { geo in
            let size = geo.size
            ZStack {
                Rectangle().strokeBorder(Color.white.opacity(0.9), lineWidth: 1)
                Path { path in
                    for fraction: CGFloat in [1.0 / 3.0, 2.0 / 3.0] {
                        path.move(to: CGPoint(x: size.width * fraction, y: 0))
                        path.addLine(to: CGPoint(x: size.width * fraction, y: size.height))
                        path.move(to: CGPoint(x: 0, y: size.height * fraction))
                        path.addLine(to: CGPoint(x: size.width, y: size.height * fraction))
                    }
                }
                .stroke(Color.white.opacity(0.35), lineWidth: 0.75)
                Path { path in
                    let arm = min(22, min(size.width, size.height) / 4)
                    let corners: [(CGPoint, CGFloat, CGFloat)] = [
                        (CGPoint(x: 0, y: 0), 1, 1),
                        (CGPoint(x: size.width, y: 0), -1, 1),
                        (CGPoint(x: 0, y: size.height), 1, -1),
                        (CGPoint(x: size.width, y: size.height), -1, -1),
                    ]
                    for (corner, dx, dy) in corners {
                        path.move(to: CGPoint(x: corner.x + arm * dx, y: corner.y))
                        path.addLine(to: corner)
                        path.addLine(to: CGPoint(x: corner.x, y: corner.y + arm * dy))
                    }
                }
                .stroke(Theme.accent, style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
            }
        }
        .allowsHitTesting(false)
    }
}
