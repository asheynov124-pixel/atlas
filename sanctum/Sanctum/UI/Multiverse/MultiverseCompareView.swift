// Full-screen look at one generation: page through every finished universe, or drag a divider to compare
// two of them on the same frame. Keep or Fork from here.

import SwiftUI
import UIKit

/// What the grid asked to enlarge.
struct MultiverseCompareTarget: Identifiable, Equatable {
    let generationID: UUID
    let universeID: UUID
    var id: UUID { universeID }
}

struct MultiverseCompareView: View {
    let session: MultiverseSession
    let generationID: UUID
    let onKeep: (UUID) -> Void
    let onFork: (UUID) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var pageID: UUID
    @State private var mode: Mode = .pages
    @State private var otherID: UUID?
    @State private var split: CGFloat = 0.5

    enum Mode: String, CaseIterable, Identifiable {
        case pages, compare
        var id: String { rawValue }
        var title: String { self == .pages ? "Browse" : "Compare" }
    }

    init(session: MultiverseSession, generationID: UUID, startUniverseID: UUID,
         onKeep: @escaping (UUID) -> Void, onFork: @escaping (UUID) -> Void) {
        self.session = session
        self.generationID = generationID
        self.onKeep = onKeep
        self.onFork = onFork
        _pageID = State(initialValue: startUniverseID)
    }

    private var generation: MultiverseGeneration? {
        session.generations.first { $0.id == generationID }
    }

    private var finished: [Universe] {
        generation?.universes.filter { $0.state.isDone && $0.firstImage != nil } ?? []
    }

    private var current: Universe? {
        finished.first { $0.id == pageID } ?? finished.first
    }

    /// The universe on the right of the divider: the chosen one, else the next finished one.
    private var other: Universe? {
        let others = finished.filter { $0.id != current?.id }
        if let otherID, let chosen = others.first(where: { $0.id == otherID }) { return chosen }
        return others.first
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            VStack(spacing: 0) {
                topBar
                Group {
                    if finished.isEmpty {
                        ContentUnavailableView("Nothing to show yet",
                                               systemImage: "sparkles",
                                               description: Text("Results appear here as each universe finishes."))
                    } else if mode == .compare, let left = current, let right = other,
                              let leftImage = left.firstImage, let rightImage = right.firstImage {
                        compareStage(left: left, right: right, leftImage: leftImage, rightImage: rightImage)
                    } else {
                        pager
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                if let current {
                    bottomBar(for: current)
                }
            }
        }
        .preferredColorScheme(.dark)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(AXID.multiverseCompare)
        .onChange(of: finished.count) { _, count in
            if count < 2, mode == .compare { mode = .pages }
        }
    }

    // MARK: Top bar

    private var topBar: some View {
        HStack(spacing: 12) {
            GlassIconButton(systemName: "xmark", label: "Close") { dismiss() }
                .accessibilityIdentifier(AXID.multiverseCompareClose)
            Spacer(minLength: 0)
            if finished.count >= 2 {
                Picker("View", selection: $mode.animation(Theme.snappy)) {
                    ForEach(Mode.allCases) { mode in
                        Text(mode.title).tag(mode)
                    }
                }
                .pickerStyle(.segmented)
                .frame(maxWidth: 220)
            } else if let generation {
                Text(generation.title)
                    .font(SanctumFont.body(15, weight: .semibold))
                    .foregroundStyle(Theme.textPrimary)
            }
            Spacer(minLength: 0)
            Color.clear.frame(width: 44, height: 44).accessibilityHidden(true)
        }
        .padding(.horizontal, Theme.gutter)
        .padding(.top, 4)
        .padding(.bottom, 8)
    }

    // MARK: Pages

    private var pager: some View {
        TabView(selection: $pageID) {
            ForEach(finished) { universe in
                page(universe)
                    .tag(universe.id)
            }
        }
        .tabViewStyle(.page(indexDisplayMode: finished.count > 1 ? .always : .never))
        .onAppear {
            if !finished.contains(where: { $0.id == pageID }), let first = finished.first { pageID = first.id }
        }
    }

    private func page(_ universe: Universe) -> some View {
        VStack(spacing: 14) {
            if let image = universe.firstImage {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
                    .clipShape(RoundedRectangle(cornerRadius: Theme.cornerSmall, style: .continuous))
                    .padding(.horizontal, 8)
                    .accessibilityLabel("Result from \(universe.providerName)")
            }
            Spacer(minLength: 28)
        }
        .padding(.top, 8)
    }

    // MARK: Compare

    private func compareStage(left: Universe, right: Universe, leftImage: UIImage, rightImage: UIImage) -> some View {
        VStack(spacing: 16) {
            MultiverseCompareSlider(left: leftImage,
                                    right: rightImage,
                                    leftLabel: left.providerName,
                                    rightLabel: right.providerName,
                                    leftTint: left.locality.multiverseTint,
                                    rightTint: right.locality.multiverseTint,
                                    aspectRatio: generation?.aspectRatio ?? 1,
                                    split: $split)
                .padding(.horizontal, 8)
            VStack(alignment: .leading, spacing: 8) {
                Eyebrow("Left")
                chooser(selected: left.id) { id in
                    withAnimation(Theme.snappy) {
                        if id == other?.id { otherID = left.id }
                        pageID = id
                    }
                }
                Eyebrow("Right")
                chooser(selected: right.id) { id in
                    withAnimation(Theme.snappy) {
                        if id == left.id { pageID = right.id }
                        otherID = id
                    }
                }
            }
            .padding(.horizontal, Theme.gutter)
            Spacer(minLength: 0)
        }
    }

    private func chooser(selected: UUID, onSelect: @escaping (UUID) -> Void) -> some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(finished) { universe in
                    let isSelected = universe.id == selected
                    Button {
                        Haptics.tap()
                        onSelect(universe.id)
                    } label: {
                        HStack(spacing: 6) {
                            Circle().fill(universe.locality.multiverseTint).frame(width: 6, height: 6)
                            Text(universe.providerName)
                                .font(SanctumFont.body(13, weight: .semibold))
                        }
                        .foregroundStyle(isSelected ? Color.black : Theme.textPrimary)
                        .padding(.horizontal, 12)
                        .frame(minHeight: 44)
                        .background(Capsule().fill(isSelected ? Theme.accent : Theme.surfaceRaised))
                        .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(isSelected ? .isSelected : [])
                }
            }
        }
        .scrollIndicators(.hidden)
    }

    // MARK: Bottom bar

    private func bottomBar(for universe: Universe) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(universe.providerName)
                        .font(SanctumFont.body(16, weight: .semibold))
                        .foregroundStyle(Theme.textPrimary)
                    Text(detailLine(for: universe))
                        .font(SanctumFont.body(12))
                        .foregroundStyle(Theme.textSecondary)
                        .lineLimit(1)
                }
                Spacer(minLength: 8)
                LocalityBadge(locality: universe.locality)
            }
            HStack(spacing: 10) {
                Button {
                    Haptics.tap()
                    onKeep(universe.id)
                } label: {
                    if universe.isSaving(0) {
                        ProgressView().tint(Theme.textPrimary)
                    } else {
                        Label(universe.isKept(0) ? "Kept" : "Keep", systemImage: universe.isKept(0) ? "lock.fill" : "lock")
                    }
                }
                .buttonStyle(SanctumButtonStyle(kind: .secondary))
                .disabled(universe.isKept(0) || universe.isSaving(0))

                Button {
                    Haptics.tap()
                    onFork(universe.id)
                    dismiss()
                } label: {
                    Label("Fork", systemImage: "arrow.triangle.branch")
                }
                .buttonStyle(SanctumButtonStyle(kind: .primary))
                .accessibilityHint("Uses this result as the photo for the next generation")
            }
        }
        .padding(.horizontal, Theme.gutter)
        .padding(.top, 12)
        .padding(.bottom, 8)
    }

    private func detailLine(for universe: Universe) -> String {
        var parts = [universe.modelName]
        if let elapsed = universe.elapsed() { parts.append(MultiverseFormat.elapsed(elapsed)) }
        if let generation { parts.append(generation.title) }
        return parts.joined(separator: " · ")
    }
}

// MARK: - Drag-to-compare slider

/// Two results on the same frame; drag the divider to reveal more of one or the other.
struct MultiverseCompareSlider: View {
    let left: UIImage
    let right: UIImage
    let leftLabel: String
    let rightLabel: String
    let leftTint: Color
    let rightTint: Color
    let aspectRatio: CGFloat
    @Binding var split: CGFloat

    var body: some View {
        GeometryReader { geo in
            let width = max(geo.size.width, 1)
            let height = geo.size.height
            let dividerX = width * split
            ZStack(alignment: .topLeading) {
                Image(uiImage: right)
                    .resizable()
                    .scaledToFill()
                    .frame(width: width, height: height)
                    .clipped()
                Image(uiImage: left)
                    .resizable()
                    .scaledToFill()
                    .frame(width: width, height: height)
                    .clipped()
                    .mask(alignment: .leading) {
                        Rectangle().frame(width: dividerX)
                    }
                Rectangle()
                    .fill(Color.white)
                    .frame(width: 2, height: height)
                    .shadow(color: .black.opacity(0.4), radius: 3)
                    .offset(x: dividerX - 1)
                Image(systemName: "chevron.left.chevron.right")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(Color.black)
                    .frame(width: 40, height: 40)
                    .background(Circle().fill(Color.white))
                    .shadow(color: .black.opacity(0.35), radius: 6)
                    .offset(x: dividerX - 20, y: height / 2 - 20)
                label(leftLabel, tint: leftTint)
                    .padding(10)
                    .opacity(split > 0.18 ? 1 : 0)
                label(rightLabel, tint: rightTint)
                    .padding(10)
                    .frame(width: width, alignment: .trailing)
                    .opacity(split < 0.82 ? 1 : 0)
            }
            .contentShape(Rectangle())
            .gesture(
                DragGesture(minimumDistance: 0)
                    .onChanged { value in
                        split = min(max(value.location.x / width, 0.02), 0.98)
                    }
            )
        }
        .aspectRatio(aspectRatio, contentMode: .fit)
        .clipShape(RoundedRectangle(cornerRadius: Theme.cornerSmall, style: .continuous))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Compare \(leftLabel) on the left with \(rightLabel) on the right")
        .accessibilityValue("\(Int((split * 100).rounded())) percent \(leftLabel)")
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: split = min(split + 0.1, 0.98)
            case .decrement: split = max(split - 0.1, 0.02)
            @unknown default: break
            }
        }
    }

    private func label(_ text: String, tint: Color) -> some View {
        HStack(spacing: 5) {
            Circle().fill(tint).frame(width: 6, height: 6)
            Text(text).font(SanctumFont.body(12, weight: .semibold))
        }
        .foregroundStyle(Color.white)
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(Capsule().fill(Color.black.opacity(0.55)))
        .allowsHitTesting(false)
    }
}
