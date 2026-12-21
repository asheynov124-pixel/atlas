import SwiftUI

/// Clean Up: exact duplicates, bursts, large videos and screenshots, found on this iPhone.
/// Push it inside an existing NavigationStack (it does not own one). Reads `@Environment(AppModel.self)`.
struct CleanupView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        Group {
            if let store = app.store {
                CleanupScreen(store: store, engine: Intelligence.engine(for: store))
            } else {
                ContentUnavailableView("Sanctum is locked", systemImage: "lock.fill",
                                       description: Text("Unlock to review duplicates on this iPhone."))
            }
        }
        .navigationTitle("Clean Up")
        .navigationBarTitleDisplayMode(.inline)
        .sanctumBackground()
        .accessibilityIdentifier(AXID.cleanupView)
    }
}

/// A group as currently shown: trashed members removed, keeper first.
struct CleanupVisibleGroup: Identifiable, Hashable {
    let group: DuplicateGroup
    let ids: [UUID]
    let keeper: UUID
    var id: UUID { group.id }
    var others: [UUID] { ids.filter { $0 != keeper } }
}

private struct CleanupUndo: Equatable {
    let token = UUID()
    let ids: [UUID]
    let message: String
}

private enum CleanupConfirmation: Identifiable, Equatable {
    case keepBestEverywhere(count: Int)
    case screenshots(count: Int)
    var id: String {
        switch self {
        case .keepBestEverywhere(let count): return "all-\(count)"
        case .screenshots(let count): return "shots-\(count)"
        }
    }
}

private enum CleanupSection: Hashable {
    case duplicates, bursts, videos, screenshots
}

private struct CleanupScreen: View {
    let store: VaultStore
    let engine: IntelligenceEngine

    @Environment(AppModel.self) private var app
    @State private var groups: [DuplicateGroup] = []
    @State private var hasScanned = false
    @State private var keeperOverrides: [UUID: UUID] = [:]
    @State private var undo: CleanupUndo?
    @State private var confirmation: CleanupConfirmation?
    @State private var showsAllScreenshots = false

    private static let largeVideoBytes: Int64 = 100 * 1024 * 1024
    private static let screenshotPreviewCount = 12

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    header
                    if engine.isWorking || !hasScanned {
                        progressCard
                    }
                    tiles(proxy: proxy)
                    let visible = visibleGroups
                    if !visible.isEmpty {
                        keepBestEverywhereButton(visible)
                    }
                    groupSection(title: "Duplicates", groups: visible.filter { $0.group.kind == .exact })
                        .id(CleanupSection.duplicates)
                    groupSection(title: "Similar bursts", groups: visible.filter { $0.group.kind == .burst })
                        .id(CleanupSection.bursts)
                    largeVideosSection
                        .id(CleanupSection.videos)
                    screenshotsSection
                        .id(CleanupSection.screenshots)
                    if hasScanned, !engine.isWorking, visible.isEmpty, largeVideos.isEmpty, screenshots.isEmpty {
                        allClearCard
                    }
                    footer
                }
                .padding(.horizontal, Theme.gutter)
                .padding(.top, 12)
                .padding(.bottom, undo == nil ? 32 : 96)
            }
            .scrollIndicators(.hidden)
            .tabBarScrollClearance()
        }
        .overlay(alignment: .bottom) {
            if let undo {
                CleanupUndoBanner(message: undo.message) { restore(undo) }
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(Theme.spring, value: undo)
        .task {
            // Opening Clean Up is an explicit request, so prints run even if background indexing is off,
            // and at full speed while this screen is open.
            engine.isWatched = true
            engine.start(captions: store.settings.searchIndexingEnabled)
        }
        .onDisappear { engine.isWatched = false }
        .task(id: engine.revision) {
            await rescan(debounce: hasScanned)
        }
        .confirmationDialog("Move to Recently Deleted?",
                            isPresented: Binding(get: { confirmation != nil },
                                                 set: { if !$0 { confirmation = nil } }),
                            titleVisibility: .visible,
                            presenting: confirmation) { pending in
            switch pending {
            case .keepBestEverywhere(let count):
                Button("Move \(count) to Recently Deleted", role: .destructive) { keepBestEverywhere() }
            case .screenshots(let count):
                Button("Move \(count) Screenshots", role: .destructive) { trashScreenshots() }
            }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("They stay in Recently Deleted for 30 days, and you can undo right away.")
        }
    }

    // MARK: Header and progress

    private var header: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Clean Up")
                .font(SanctumFont.display(34))
                .foregroundStyle(Theme.textPrimary)
                .accessibilityAddTraits(.isHeader)
            Text("Sanctum compares your photos and videos on this iPhone to find copies and bursts. Nothing is uploaded.")
                .font(SanctumFont.body(15))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
            LocalityBadge(locality: .onDevice)
        }
    }

    private var progressCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                ProgressView()
                    .tint(Theme.accent)
                Text(progressTitle)
                    .font(SanctumFont.body(15, weight: .semibold))
                    .foregroundStyle(Theme.textPrimary)
            }
            ProgressView(value: engine.progress)
                .tint(Theme.accent)
            Text(progressDetail)
                .font(SanctumFont.body(13))
                .foregroundStyle(Theme.textSecondary)
        }
        .padding(16)
        .sanctumCard(cornerRadius: Theme.cornerSmall)
        .accessibilityElement(children: .combine)
    }

    private var progressTitle: String {
        switch engine.phase {
        case .captioning: return "Adding search words on this iPhone"
        case .loading: return "Opening your analysis"
        default: return "Looking for duplicates on this iPhone"
        }
    }

    private var progressDetail: String {
        let done = engine.printedCount.formatted()
        let total = engine.eligibleCount.formatted()
        if engine.eligibleCount == 0 { return "Runs quietly in the background, on this iPhone." }
        return "\(done) of \(total) analysed. Runs quietly in the background, on this iPhone."
    }

    // MARK: Tiles

    private func tiles(proxy: ScrollViewProxy) -> some View {
        let visible = visibleGroups
        let duplicateCount = visible.filter { $0.group.kind == .exact }.reduce(0) { $0 + $1.others.count }
        let burstCount = visible.filter { $0.group.kind == .burst }.count
        let videos = largeVideos
        let videoBytes = videos.reduce(Int64(0)) { $0 + $1.byteSize }
        let shots = screenshots.count
        let columns = [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]
        return LazyVGrid(columns: columns, spacing: 12) {
            CleanupSummaryTile(title: "Duplicates", value: duplicateCount.formatted(),
                               systemImage: "square.on.square", isHighlighted: duplicateCount > 0) {
                scroll(proxy, to: .duplicates)
            }
            CleanupSummaryTile(title: "Similar bursts", value: burstCount.formatted(),
                               systemImage: "square.stack.3d.down.right", isHighlighted: burstCount > 0) {
                scroll(proxy, to: .bursts)
            }
            CleanupSummaryTile(title: videos.isEmpty ? "Large videos" : "Large videos · \(videos.count)",
                               value: videos.isEmpty ? 0.formatted() : Format.bytes(videoBytes),
                               systemImage: "film.stack", isHighlighted: !videos.isEmpty) {
                scroll(proxy, to: .videos)
            }
            CleanupSummaryTile(title: "Screenshots", value: shots.formatted(),
                               systemImage: "camera.viewfinder", isHighlighted: shots > 0) {
                scroll(proxy, to: .screenshots)
            }
        }
    }

    private func scroll(_ proxy: ScrollViewProxy, to section: CleanupSection) {
        withAnimation(Theme.spring) { proxy.scrollTo(section, anchor: .top) }
    }

    private func keepBestEverywhereButton(_ visible: [CleanupVisibleGroup]) -> some View {
        let count = visible.reduce(0) { $0 + $1.others.count }
        return Button {
            Haptics.tap()
            confirmation = .keepBestEverywhere(count: count)
        } label: {
            Label("Keep best of every group", systemImage: "sparkles")
                .frame(maxWidth: .infinity)
        }
        .buttonStyle(SanctumButtonStyle(kind: .primary))
        .accessibilityHint(Text("Moves \(count) items to Recently Deleted"))
    }

    // MARK: Groups

    @ViewBuilder
    private func groupSection(title: String, groups: [CleanupVisibleGroup]) -> some View {
        if !groups.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                Eyebrow("\(title) · \(groups.count)")
                ForEach(groups) { group in
                    CleanupGroupCard(store: store,
                                     group: group,
                                     onChooseKeeper: { id in
                                         Haptics.tap()
                                         keeperOverrides[group.id] = id
                                     },
                                     onOpen: { id in CleanupNavigation.open(id, app: app) },
                                     onKeepBest: { keepBest(of: group) })
                }
            }
        }
    }

    private var visibleGroups: [CleanupVisibleGroup] {
        groups.compactMap { group in
            let ids = group.itemIDs.filter { id in
                guard let item = store.item(id: id) else { return false }
                return !item.isTrashed
            }
            guard ids.count > 1 else { return nil }
            var keeper = keeperOverrides[group.id] ?? group.keeperID
            if !ids.contains(keeper) { keeper = engine.bestOf(ids) ?? ids[0] }
            return CleanupVisibleGroup(group: group, ids: [keeper] + ids.filter { $0 != keeper }, keeper: keeper)
        }
    }

    // MARK: Large videos

    private var largeVideos: [MediaItem] {
        store.videos
            .filter { $0.byteSize >= Self.largeVideoBytes }
            .sorted { $0.byteSize > $1.byteSize }
    }

    @ViewBuilder
    private var largeVideosSection: some View {
        let videos = largeVideos
        if !videos.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                Eyebrow("Large videos · \(videos.count)")
                VStack(spacing: 0) {
                    ForEach(Array(videos.prefix(30).enumerated()), id: \.element.id) { offset, video in
                        largeVideoRow(video)
                        if offset < min(videos.count, 30) - 1 {
                            Rectangle().fill(Theme.hairline).frame(height: 1).padding(.leading, 92)
                        }
                    }
                }
                .sanctumCard(cornerRadius: Theme.cornerSmall)
            }
        }
    }

    private func largeVideoRow(_ video: MediaItem) -> some View {
        HStack(spacing: 14) {
            Button {
                CleanupNavigation.open(video.id, app: app)
            } label: {
                HStack(spacing: 14) {
                    CleanupThumbnail(store: store, itemID: video.id, cornerRadius: 10)
                        .frame(width: 62, height: 62)
                        .overlay(alignment: .bottomTrailing) {
                            if let duration = video.duration {
                                Text(Format.duration(duration))
                                    .font(SanctumFont.mono(10))
                                    .foregroundStyle(.white)
                                    .padding(.horizontal, 5)
                                    .padding(.vertical, 2)
                                    .background(Capsule().fill(.black.opacity(0.55)))
                                    .padding(4)
                            }
                        }
                    VStack(alignment: .leading, spacing: 3) {
                        Text(Format.bytes(video.byteSize))
                            .font(SanctumFont.body(16, weight: .semibold))
                            .foregroundStyle(Theme.textPrimary)
                        Text(Format.dayHeader(video.createdAt))
                            .font(SanctumFont.body(13))
                            .foregroundStyle(Theme.textSecondary)
                    }
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("Video, \(Format.bytes(video.byteSize)), \(Format.dayHeader(video.createdAt))"))
            .accessibilityHint(Text("Opens the video"))

            Button {
                moveToTrash([video.id], message: "Moved a \(Format.bytes(video.byteSize)) video to Recently Deleted")
            } label: {
                Image(systemName: "trash")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(Theme.danger)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text("Move to Recently Deleted"))
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
    }

    // MARK: Screenshots

    private var screenshots: [MediaItem] {
        store.library.filter { IntelligenceText.isScreenshot($0) }
    }

    @ViewBuilder
    private var screenshotsSection: some View {
        let shots = screenshots
        if !shots.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                Eyebrow("Screenshots · \(shots.count)")
                let shown = showsAllScreenshots ? shots : Array(shots.prefix(Self.screenshotPreviewCount))
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 4), spacing: 6) {
                    ForEach(shown) { shot in
                        Button {
                            CleanupNavigation.open(shot.id, app: app)
                        } label: {
                            CleanupThumbnail(store: store, itemID: shot.id, cornerRadius: 8)
                                .aspectRatio(0.62, contentMode: .fit)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text("Screenshot, \(Format.dayHeader(shot.createdAt))"))
                    }
                }
                if shots.count > Self.screenshotPreviewCount {
                    Button(showsAllScreenshots ? "Show fewer" : "Show all \(shots.count)") {
                        withAnimation(Theme.spring) { showsAllScreenshots.toggle() }
                    }
                    .buttonStyle(SanctumButtonStyle(kind: .plain))
                }
                Button {
                    Haptics.tap()
                    confirmation = .screenshots(count: shots.count)
                } label: {
                    Label("Move \(shots.count) to Recently Deleted", systemImage: "trash")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(SanctumButtonStyle(kind: .destructive))
            }
        }
    }

    // MARK: Empty and footer

    private var allClearCard: some View {
        VStack(spacing: 10) {
            Image(systemName: "checkmark.seal")
                .font(.system(size: 30, weight: .medium))
                .foregroundStyle(Theme.onDevice)
            Text("Nothing to clean up")
                .font(SanctumFont.title(20))
                .foregroundStyle(Theme.textPrimary)
            Text("Sanctum checked \(engine.printedCount.formatted()) items on this iPhone and found no copies or bursts.")
                .font(SanctumFont.body(14))
                .foregroundStyle(Theme.textSecondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(24)
        .sanctumCard()
        .accessibilityElement(children: .combine)
    }

    private var footer: some View {
        Text("Analysis happens on this iPhone and is stored encrypted in your vault. Moved items wait in Recently Deleted for 30 days.")
            .font(SanctumFont.body(13))
            .foregroundStyle(Theme.textTertiary)
            .fixedSize(horizontal: false, vertical: true)
    }

    // MARK: Actions

    private func rescan(debounce: Bool) async {
        if debounce {
            // Prints arrive in small batches; regroup at most about once a second.
            try? await Task.sleep(for: .milliseconds(900))
            if Task.isCancelled { return }
        }
        let found = await engine.duplicateGroups()
        guard !Task.isCancelled else { return }
        groups = found
        hasScanned = true
    }

    private func keepBest(of group: CleanupVisibleGroup) {
        let others = group.others
        let noun = others.count == 1 ? "1 other" : "\(others.count) others"
        moveToTrash(others, message: "Kept the best, moved \(noun) to Recently Deleted")
    }

    private func keepBestEverywhere() {
        let others = visibleGroups.flatMap(\.others)
        moveToTrash(others, message: "Moved \(others.count) to Recently Deleted")
    }

    private func trashScreenshots() {
        let ids = screenshots.map(\.id)
        moveToTrash(ids, message: "Moved \(ids.count) screenshots to Recently Deleted")
    }

    private func moveToTrash(_ ids: [UUID], message: String) {
        guard !ids.isEmpty else { return }
        store.moveToTrash(ids)
        Haptics.success()
        let entry = CleanupUndo(ids: ids, message: message)
        undo = entry
        Task {
            try? await Task.sleep(for: .seconds(6))
            if undo?.token == entry.token { undo = nil }
        }
    }

    private func restore(_ entry: CleanupUndo) {
        store.restore(entry.ids)
        if undo?.token == entry.token { undo = nil }
        app.showToast("Restored \(entry.ids.count == 1 ? "1 item" : "\(entry.ids.count) items")")
    }
}

/// One group: thumbnails with the keeper badged, tap to choose a different keeper, one-tap cleanup.
struct CleanupGroupCard: View {
    let store: VaultStore
    let group: CleanupVisibleGroup
    let onChooseKeeper: (UUID) -> Void
    let onOpen: (UUID) -> Void
    let onKeepBest: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(SanctumFont.body(16, weight: .semibold))
                    .foregroundStyle(Theme.textPrimary)
                Text(subtitle)
                    .font(SanctumFont.body(13))
                    .foregroundStyle(Theme.textSecondary)
            }
            .accessibilityElement(children: .combine)

            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    ForEach(group.ids, id: \.self) { id in
                        thumbnail(id)
                    }
                }
                .padding(.vertical, 2)
            }
            .scrollIndicators(.hidden)

            Button(action: onKeepBest) {
                Text(group.others.count == 1 ? "Keep best, move 1 to Recently Deleted"
                                             : "Keep best, move \(group.others.count) to Recently Deleted")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(SanctumButtonStyle(kind: .secondary))
        }
        .padding(16)
        .sanctumCard(cornerRadius: Theme.cornerSmall)
    }

    private var title: String {
        switch group.group.kind {
        case .exact: return group.ids.count == 2 ? "2 identical copies" : "\(group.ids.count) identical copies"
        case .burst: return "Burst · \(group.ids.count) shots"
        }
    }

    private var subtitle: String {
        let freed = group.others.compactMap { store.item(id: $0)?.byteSize }.reduce(Int64(0), +)
        let date = store.item(id: group.keeper).map { Format.dayHeader($0.createdAt) } ?? ""
        let saving = "\(Format.bytes(freed)) to free"
        return date.isEmpty ? saving : "\(date) · \(saving)"
    }

    private func thumbnail(_ id: UUID) -> some View {
        let isKeeper = id == group.keeper
        return Button {
            onChooseKeeper(id)
        } label: {
            CleanupThumbnail(store: store, itemID: id)
                .frame(width: 104, height: 104)
                .overlay {
                    RoundedRectangle(cornerRadius: Theme.cornerSmall, style: .continuous)
                        .strokeBorder(isKeeper ? Theme.accent : Color.clear, lineWidth: 2)
                }
                .overlay(alignment: .topLeading) {
                    if isKeeper { KeeperBadge().padding(6) }
                }
                .opacity(isKeeper ? 1 : 0.78)
        }
        .buttonStyle(.plain)
        .contextMenu {
            Button("Open", systemImage: "arrow.up.forward.square") { onOpen(id) }
            if !isKeeper {
                Button("Keep This One", systemImage: "star") { onChooseKeeper(id) }
            }
        }
        .accessibilityLabel(Text(accessibilityLabel(for: id, isKeeper: isKeeper)))
        .accessibilityHint(Text(isKeeper ? "Suggested keeper" : "Makes this the one to keep"))
    }

    private func accessibilityLabel(for id: UUID, isKeeper: Bool) -> String {
        guard let item = store.item(id: id) else { return "Item" }
        let size = item.pixelWidth > 0 ? "\(item.pixelWidth) by \(item.pixelHeight)" : ""
        let favourite = item.isFavorite ? ", favourite" : ""
        let keeper = isKeeper ? ", best" : ""
        return "Photo \(size)\(favourite)\(keeper)"
    }
}
