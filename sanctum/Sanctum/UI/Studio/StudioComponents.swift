// Small building blocks shared by the Studio screens.

import SwiftUI
import UIKit

/// Eyebrow-style section header ("MAKE WITH").
struct StudioSectionHeader: View {
    let title: String
    var trailing: String? = nil

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title.uppercased())
                .font(SanctumFont.eyebrow())
                .tracking(1.4)
                .foregroundStyle(Theme.textSecondary)
            Spacer()
            if let trailing {
                Text(trailing)
                    .font(SanctumFont.body(13))
                    .foregroundStyle(Theme.textTertiary)
            }
        }
        .accessibilityAddTraits(.isHeader)
    }
}

/// Selectable capsule chip (aspects, counts, durations).
struct StudioChip: View {
    let title: String
    var systemImage: String? = nil
    var isSelected: Bool = false
    let action: () -> Void

    var body: some View {
        Button {
            Haptics.tap()
            action()
        } label: {
            HStack(spacing: 6) {
                if let systemImage {
                    Image(systemName: systemImage).font(.system(size: 13, weight: .semibold))
                }
                Text(title).font(SanctumFont.body(14, weight: .medium))
            }
            .padding(.horizontal, 14)
            .frame(minHeight: 36)
            .foregroundStyle(isSelected ? Color.black : Theme.textPrimary)
            .background {
                Capsule().fill(isSelected ? Theme.accent : Theme.surfaceRaised)
            }
            .overlay {
                Capsule().strokeBorder(isSelected ? Color.clear : Theme.hairline, lineWidth: 1)
            }
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

/// A vault thumbnail that decrypts lazily, with a graphite placeholder.
struct VaultThumbnail: View {
    let itemID: UUID
    let store: VaultStore
    var cornerRadius: CGFloat = Theme.cornerSmall

    @State private var image: UIImage?

    var body: some View {
        Rectangle()
            .fill(Theme.surfaceRaised)
            .overlay {
                if let image {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                        .transition(.opacity)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            .task(id: itemID) {
                if let cached = store.cachedThumbnail(for: itemID) {
                    image = cached
                    return
                }
                let loaded = await store.thumbnail(for: itemID)
                withAnimation(.easeOut(duration: 0.2)) { image = loaded }
            }
    }
}

/// Moving highlight used while a generation runs.
struct StudioShimmer: View {
    var cornerRadius: CGFloat = Theme.corner
    @State private var phase: CGFloat = -1

    var body: some View {
        GeometryReader { geo in
            RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                .fill(Theme.surfaceRaised)
                .overlay {
                    LinearGradient(colors: [.clear, Theme.accent.opacity(0.22), .clear],
                                   startPoint: .leading, endPoint: .trailing)
                        .frame(width: geo.size.width * 0.6)
                        .offset(x: phase * geo.size.width)
                        .blendMode(.plusLighter)
                }
                .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
        }
        .onAppear {
            guard !MotionPolicy.isStill else { phase = 0.2; return }
            withAnimation(.linear(duration: 1.4).repeatForever(autoreverses: false)) { phase = 1.2 }
        }
        .accessibilityHidden(true)
    }
}

/// Transient banner shown inside full-screen Studio screens.
struct StudioToast: View {
    let text: String

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "lock.fill").font(.system(size: 12, weight: .semibold))
            Text(text).font(SanctumFont.body(15, weight: .medium))
        }
        .foregroundStyle(Theme.textPrimary)
        .padding(.horizontal, 18)
        .padding(.vertical, 12)
        .sanctumGlass(cornerRadius: 22)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.updatesFrequently)
    }
}

/// Checkerboard shown behind cut-outs so transparency reads as transparency.
struct TransparencyCheckerboard: View {
    var square: CGFloat = 12

    var body: some View {
        Canvas { context, size in
            let columns = Int(size.width / square) + 1
            let rows = Int(size.height / square) + 1
            for row in 0..<rows {
                for column in 0..<columns where (row + column) % 2 == 0 {
                    let rect = CGRect(x: CGFloat(column) * square, y: CGFloat(row) * square, width: square, height: square)
                    context.fill(Path(rect), with: .color(Color.white.opacity(0.08)))
                }
            }
        }
        .background(Color(white: 0.12))
        .accessibilityHidden(true)
    }
}

extension UIImage {
    /// Upright JPEG no larger than `maxPixel` on the long edge (what providers receive as an input image).
    func uprightJPEGData(maxPixel: CGFloat = 2048, quality: CGFloat = 0.9) -> Data? {
        let pixelWidth = size.width * scale
        let pixelHeight = size.height * scale
        guard pixelWidth > 0, pixelHeight > 0 else { return nil }
        let factor = min(1, maxPixel / max(pixelWidth, pixelHeight))
        let target = CGSize(width: (pixelWidth * factor).rounded(), height: (pixelHeight * factor).rounded())
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let rendered = UIGraphicsImageRenderer(size: target, format: format).image { _ in
            draw(in: CGRect(origin: .zero, size: target))
        }
        return rendered.jpegData(compressionQuality: quality)
    }
}
