// Small building blocks for the Multiverse screens: tints, chips, shimmer, the portal burst,
// breadcrumbs, a vault photo picker and the toast.

import SwiftUI
import UIKit

// Accessibility identifiers for the Multiverse live in `AXID` (Core/Models/AccessibilityID.swift).

extension Locality {
    /// The badge colour for this locality (same palette as `LocalityBadge`).
    var multiverseTint: Color {
        switch self {
        case .onDevice: return Theme.onDevice
        case .yourComputer: return Theme.yourComputer
        case .cloud: return Theme.cloud
        }
    }

    var multiverseShortName: String {
        switch self {
        case .onDevice: return "On device"
        case .yourComputer: return "Your Mac"
        case .cloud: return "Cloud"
        }
    }
}

// MARK: - Provider chip

/// Toggle chip for one provider, tinted with its locality colour.
struct MultiverseProviderChip: View {
    let name: String
    let symbol: String
    let locality: Locality
    let modelName: String?
    let isSelected: Bool
    let isReady: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                Image(systemName: isSelected ? "checkmark.circle.fill" : symbol)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(isSelected ? tint : Theme.textSecondary)
                    .contentTransition(.symbolEffect(.replace))
                VStack(alignment: .leading, spacing: 1) {
                    Text(name)
                        .font(SanctumFont.body(14, weight: .semibold))
                        .foregroundStyle(isReady ? Theme.textPrimary : Theme.textTertiary)
                        .lineLimit(1)
                    Text(detail)
                        .font(SanctumFont.body(11))
                        .foregroundStyle(isReady ? tint.opacity(0.9) : Theme.textTertiary)
                        .lineLimit(1)
                }
            }
            .padding(.leading, 12)
            .padding(.trailing, 14)
            .frame(minHeight: 48)
            .background {
                Capsule().fill(isSelected ? tint.opacity(0.16) : Theme.surfaceRaised)
            }
            .overlay {
                Capsule().strokeBorder(isSelected ? tint.opacity(0.7) : Theme.hairline, lineWidth: isSelected ? 1.5 : 1)
            }
            .contentShape(Capsule())
            .opacity(isReady ? 1 : 0.55)
        }
        .buttonStyle(.plain)
        .animation(Theme.snappy, value: isSelected)
        .accessibilityLabel("\(name), \(locality.multiverseShortName)")
        .accessibilityValue(isReady ? (isSelected ? "Selected" : "Not selected") : "Not set up")
        .accessibilityHint(isReady ? "Toggles this universe. Touch and hold to choose a model."
                                   : "Set it up in Studio settings")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private var tint: Color { locality.multiverseTint }

    private var detail: String {
        guard isReady else { return "Set up in Studio" }
        if let modelName { return modelName }
        return locality.multiverseShortName
    }
}

// MARK: - Shimmer

/// Moving highlight for a universe that is still being made.
struct MultiverseShimmer: View {
    var tint: Color = Theme.accent
    var cornerRadius: CGFloat = Theme.cornerSmall
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var phase: CGFloat = -1

    var body: some View {
        GeometryReader { geo in
            RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                .fill(Theme.surfaceRaised)
                .overlay {
                    RadialGradient(colors: [tint.opacity(0.10), .clear],
                                   center: .center, startRadius: 0, endRadius: max(geo.size.width, 1))
                }
                .overlay {
                    if !reduceMotion {
                        LinearGradient(colors: [.clear, tint.opacity(0.22), .clear],
                                       startPoint: .leading, endPoint: .trailing)
                            .frame(width: geo.size.width * 0.6)
                            .offset(x: phase * geo.size.width)
                            .blendMode(.plusLighter)
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
        }
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.linear(duration: 1.4).repeatForever(autoreverses: false)) { phase = 1.2 }
        }
        .accessibilityHidden(true)
    }
}

// MARK: - Portal burst

/// Where the Generate button is, so the portal rings can start from it.
struct MultiverseGenerateAnchorKey: PreferenceKey {
    static let defaultValue: Anchor<CGPoint>? = nil
    static func reduce(value: inout Anchor<CGPoint>?, nextValue: () -> Anchor<CGPoint>?) {
        value = value ?? nextValue()
    }
}

/// Concentric champagne rings expanding from a point for under a second when a fan-out starts.
struct MultiversePortalBurst: View {
    /// When the burst started; nil draws nothing.
    let startedAt: Date?
    var tint: Color = Theme.accent

    static let duration: TimeInterval = 1.0
    private static let ringCount = 4
    private static let stagger: TimeInterval = 0.09
    private static let ringLife: TimeInterval = 0.72
    private static let startDiameter: CGFloat = 44
    private static let growth: CGFloat = 760

    var body: some View {
        if let startedAt {
            TimelineView(.animation) { context in
                let elapsed = context.date.timeIntervalSince(startedAt)
                ZStack {
                    ForEach(0..<Self.ringCount, id: \.self) { index in
                        ring(index: index, elapsed: elapsed)
                    }
                    core(elapsed: elapsed)
                }
                .frame(width: Self.startDiameter + Self.growth, height: Self.startDiameter + Self.growth)
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }

    private func ring(index: Int, elapsed: TimeInterval) -> some View {
        let local = (elapsed - Double(index) * Self.stagger) / Self.ringLife
        let progress = CGFloat(min(max(local, 0), 1))
        let eased = 1 - pow(1 - progress, 3)
        let diameter = Self.startDiameter + eased * Self.growth * (1 - CGFloat(index) * 0.12)
        let visible = progress > 0 && progress < 1
        return Circle()
            .strokeBorder(tint.opacity(Double(1 - progress) * 0.75), lineWidth: 1.5 + (1 - progress) * 2)
            .frame(width: diameter, height: diameter)
            .opacity(visible ? 1 : 0)
    }

    private func core(elapsed: TimeInterval) -> some View {
        let progress = CGFloat(min(max(elapsed / 0.45, 0), 1))
        return Circle()
            .fill(RadialGradient(colors: [tint.opacity(0.55), tint.opacity(0)],
                                 center: .center, startRadius: 0, endRadius: 60))
            .frame(width: 120, height: 120)
            .scaleEffect(0.6 + progress * 0.8)
            .opacity(Double(1 - progress))
    }
}

/// Static rings used in the empty state.
struct MultiversePortalGlyph: View {
    var body: some View {
        ZStack {
            ForEach(0..<4, id: \.self) { index in
                Circle()
                    .strokeBorder(Theme.accent.opacity(0.55 - Double(index) * 0.12), lineWidth: 1.2)
                    .frame(width: 34 + CGFloat(index) * 22, height: 34 + CGFloat(index) * 22)
            }
            Image(systemName: "sparkles")
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Theme.accent)
        }
        .frame(width: 110, height: 110)
        .accessibilityHidden(true)
    }
}

// MARK: - Breadcrumbs

/// "Gen 1 → Gen 2 → Gen 3", tap to revisit a generation.
struct MultiverseBreadcrumbs: View {
    let generations: [MultiverseGeneration]
    let currentID: UUID?
    let onSelect: (UUID) -> Void

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal) {
                HStack(spacing: 6) {
                    ForEach(Array(generations.enumerated()), id: \.element.id) { offset, generation in
                        if offset > 0 {
                            Image(systemName: "arrow.right")
                                .font(.system(size: 11, weight: .bold))
                                .foregroundStyle(Theme.textTertiary)
                                .accessibilityHidden(true)
                        }
                        crumb(generation)
                            .id(generation.id)
                    }
                }
                .padding(.horizontal, Theme.gutter)
            }
            .scrollIndicators(.hidden)
            .padding(.horizontal, -Theme.gutter)
            .onChange(of: currentID) { _, newValue in
                guard let newValue else { return }
                withAnimation(Theme.snappy) { proxy.scrollTo(newValue, anchor: .trailing) }
            }
        }
    }

    private func crumb(_ generation: MultiverseGeneration) -> some View {
        let isCurrent = generation.id == currentID
        return Button {
            onSelect(generation.id)
        } label: {
            HStack(spacing: 5) {
                if case .fork = generation.origin {
                    Image(systemName: "arrow.triangle.branch")
                        .font(.system(size: 11, weight: .semibold))
                }
                Text(generation.title)
                    .font(SanctumFont.body(13, weight: .semibold))
                if generation.isRunning {
                    ProgressView()
                        .controlSize(.mini)
                        .tint(isCurrent ? Color.black : Theme.accent)
                }
            }
            .foregroundStyle(isCurrent ? Color.black : Theme.textPrimary)
            .padding(.horizontal, 12)
            .frame(minHeight: 44)
            .background(Capsule().fill(isCurrent ? Theme.accent : Theme.surfaceRaised))
            .overlay(Capsule().strokeBorder(isCurrent ? Color.clear : Theme.hairline, lineWidth: 1))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(generation.title), \(generation.subtitle)")
        .accessibilityAddTraits(isCurrent ? .isSelected : [])
        .accessibilityIdentifier(AXID.multiverseBreadcrumb + "\(generation.number)")
    }
}

// MARK: - Toast

struct MultiverseToast: View {
    let text: String

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "sparkles").font(.system(size: 12, weight: .semibold))
            Text(text)
                .font(SanctumFont.body(15, weight: .medium))
                .multilineTextAlignment(.leading)
        }
        .foregroundStyle(Theme.textPrimary)
        .padding(.horizontal, 18)
        .padding(.vertical, 12)
        .sanctumGlass(cornerRadius: 22)
        .padding(.horizontal, Theme.gutter)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.updatesFrequently)
    }
}

// MARK: - Vault photo picker

/// A grid of vault photos to use as the Multiverse's source.
struct MultiverseSourcePicker: View {
    let store: VaultStore
    let onPick: (UUID) -> Void
    @Environment(\.dismiss) private var dismiss

    private let columns = Array(repeating: GridItem(.flexible(), spacing: 2), count: 4)

    var body: some View {
        NavigationStack {
            Group {
                if photos.isEmpty {
                    ContentUnavailableView("No photos yet",
                                           systemImage: "photo.on.rectangle",
                                           description: Text("Import photos into your vault to use one here."))
                } else {
                    ScrollView {
                        LazyVGrid(columns: columns, spacing: 2) {
                            ForEach(photos) { item in
                                Button {
                                    Haptics.tap()
                                    onPick(item.id)
                                    dismiss()
                                } label: {
                                    MultiverseVaultThumbnail(itemID: item.id, store: store)
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel("Photo from \(Format.dayHeader(item.createdAt))")
                            }
                        }
                    }
                }
            }
            .sanctumBackground()
            .navigationTitle("Choose a photo")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
        .preferredColorScheme(.dark)
        .presentationDragIndicator(.visible)
    }

    private var photos: [MediaItem] {
        Array(store.library.filter { $0.kind == .photo || $0.kind == .livePhoto }.prefix(400))
    }
}

/// Square vault thumbnail that decrypts lazily.
struct MultiverseVaultThumbnail: View {
    let itemID: UUID
    let store: VaultStore
    @State private var image: UIImage?

    var body: some View {
        Color.clear
            .aspectRatio(1, contentMode: .fit)
            .overlay {
                if let image {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                        .transition(.opacity)
                } else {
                    Theme.surfaceRaised
                }
            }
            .clipped()
            .contentShape(Rectangle())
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
