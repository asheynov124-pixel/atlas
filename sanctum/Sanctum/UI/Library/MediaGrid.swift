import SwiftUI

/// The shared photo grid used by Library, album and smart-collection details, and Search.
///
/// - Square aspect-fill cells, 2 pt spacing, column count from the bound value (3/4/5/7).
/// - Pinch to change columns live (snaps with a haptic, animated with `Theme.spring`).
/// - Optional day or adaptive (day / month) sections with pinned serif headers.
/// - Selection mode: tap to toggle, swipe sideways across cells to select a range.
/// - Every cell is a zoom-transition source (`matchedTransitionSource`) for the viewer.
struct MediaGrid<Header: View>: View {
    let items: [MediaItem]
    @Binding var columns: Int
    @Binding var selection: Set<UUID>
    var isSelecting: Bool
    var grouping: MediaGridGrouping
    let namespace: Namespace.ID
    var tracker: ViewerTracker?
    var cellCaption: ((MediaItem) -> String?)?
    var allowsContextMenu: Bool
    var gridAccessibilityID: String?
    var cellAccessibilityPrefix: String?
    let onOpen: (MediaItem) -> Void
    let header: Header

    @Environment(AppModel.self) private var app
    @State private var layoutCache = MediaGridLayoutCache()
    @State private var dragState = MediaGridDragState()
    @State private var pinchState = MediaGridPinchState()

    private static var coordinateSpaceName: String { "sanctum.mediaGrid" }

    init(items: [MediaItem],
         columns: Binding<Int>,
         selection: Binding<Set<UUID>> = .constant([]),
         isSelecting: Bool = false,
         grouping: MediaGridGrouping = .day,
         namespace: Namespace.ID,
         tracker: ViewerTracker? = nil,
         cellCaption: ((MediaItem) -> String?)? = nil,
         allowsContextMenu: Bool = true,
         gridAccessibilityID: String? = nil,
         cellAccessibilityPrefix: String? = nil,
         onOpen: @escaping (MediaItem) -> Void,
         @ViewBuilder header: () -> Header) {
        self.items = items
        self._columns = columns
        self._selection = selection
        self.isSelecting = isSelecting
        self.grouping = grouping
        self.namespace = namespace
        self.tracker = tracker
        self.cellCaption = cellCaption
        self.allowsContextMenu = allowsContextMenu
        self.gridAccessibilityID = gridAccessibilityID
        self.cellAccessibilityPrefix = cellAccessibilityPrefix
        self.onOpen = onOpen
        self.header = header()
    }

    var body: some View {
        let columnCount = MediaGridColumns.normalized(columns)
        let sections = layoutCache.sections(for: items, grouping: grouping)
        let gridItems = Array(repeating: GridItem(.flexible(), spacing: Theme.gridSpacing), count: columnCount)

        ScrollViewReader { proxy in
            ScrollView {
                VStack(spacing: 0) {
                    header
                    LazyVGrid(columns: gridItems,
                              spacing: Theme.gridSpacing,
                              pinnedViews: grouping == .none ? [] : [.sectionHeaders]) {
                        ForEach(sections) { section in
                            Section {
                                ForEach(section.entries, id: \.id) { entry in
                                    cell(at: entry.index, dense: columnCount >= 7)
                                }
                            } header: {
                                if let title = section.title {
                                    MediaGridDayHeader(title: title, count: section.entries.count)
                                }
                            }
                        }
                    }
                    .coordinateSpace(.named(Self.coordinateSpaceName))
                    .simultaneousGesture(dragToSelect, including: isSelecting ? .all : .subviews)
                }
            }
            .scrollDismissesKeyboard(.immediately)
            .tabBarScrollClearance()
            .simultaneousGesture(pinchToResize)
            .accessibilityIdentifier(gridAccessibilityID ?? "")
            .onChange(of: tracker?.currentID) { _, id in
                // Keep the cell of the item shown in the viewer on screen, so the zoom
                // transition can fly back into it when the viewer closes.
                guard let id, items.contains(where: { $0.id == id }) else { return }
                proxy.scrollTo(id)
            }
            .onChange(of: columnCount) { dragState.frames.removeAll() }
            .onChange(of: items.count) { dragState.frames.removeAll() }
        }
    }

    // MARK: Cells

    @ViewBuilder
    private func cell(at index: Int, dense: Bool) -> some View {
        if let store = app.store, items.indices.contains(index) {
            let item = items[index]
            MediaGridCell(store: store,
                          item: item,
                          isSelecting: isSelecting,
                          isSelected: selection.contains(item.id),
                          isDense: dense,
                          caption: cellCaption?(item))
                .matchedTransitionSource(id: item.id, in: namespace)
                .contentShape(Rectangle())
                .onTapGesture { handleTap(item) }
                .contextMenu {
                    if allowsContextMenu && !isSelecting {
                        contextMenuButtons(for: item, store: store)
                    }
                }
                .onGeometryChange(for: CGRect.self) { proxy in
                    proxy.frame(in: .named(Self.coordinateSpaceName))
                } action: { frame in
                    dragState.frames[index] = frame
                }
                .accessibilityIdentifier(cellAccessibilityPrefix.map { "\($0)\(index)" } ?? "")
        }
    }

    private func handleTap(_ item: MediaItem) {
        guard isSelecting else {
            onOpen(item)
            return
        }
        if selection.contains(item.id) {
            selection.remove(item.id)
        } else {
            selection.insert(item.id)
        }
    }

    @ViewBuilder
    private func contextMenuButtons(for item: MediaItem, store: VaultStore) -> some View {
        Button {
            store.setFavorite([item.id], !item.isFavorite)
            Haptics.tap()
        } label: {
            Label(item.isFavorite ? "Unfavourite" : "Favourite", systemImage: item.isFavorite ? "heart.slash" : "heart")
        }
        Button {
            Task {
                do {
                    let url = try await store.temporaryPlaintextURL(for: item.id, variant: .original)
                    // Refuses (and deletes the copy) if this vault locked or was replaced meanwhile (PRIV-2);
                    // otherwise the copy is deleted when the sheet closes (PRIV-7).
                    LibrarySharePresenter.present([url], from: store)
                } catch {
                    guard LibrarySharePresenter.isCurrent(store) else { return }
                    app.showToast("Couldn’t prepare this item for sharing")
                }
            }
        } label: {
            Label("Share…", systemImage: "square.and.arrow.up")
        }
        Divider()
        Button(role: .destructive) {
            withAnimation(Theme.spring) { store.moveToTrash([item.id]) }
            Haptics.warning()
            app.showToast("Moved to Recently Deleted")
        } label: {
            Label("Move to Recently Deleted", systemImage: "trash")
        }
    }

    // MARK: Gestures

    private var pinchToResize: some Gesture {
        MagnifyGesture(minimumScaleDelta: 0.02)
            .onChanged { value in
                let ratio = value.magnification / max(pinchState.baseline, 0.01)
                let current = MediaGridColumns.normalized(columns)
                if ratio > 1.2, let next = MediaGridColumns.fewer(than: current) {
                    pinchState.baseline = value.magnification
                    step(to: next)
                } else if ratio < 0.83, let next = MediaGridColumns.more(than: current) {
                    pinchState.baseline = value.magnification
                    step(to: next)
                }
            }
            .onEnded { _ in pinchState.baseline = 1 }
    }

    private func step(to next: Int) {
        Haptics.tap()
        withAnimation(Theme.spring) { columns = next }
    }

    /// A sideways swipe starting on a cell selects (or deselects) every cell between the start and the finger.
    /// Vertical drags are ignored so the grid keeps scrolling.
    private var dragToSelect: some Gesture {
        DragGesture(minimumDistance: 10, coordinateSpace: .named(Self.coordinateSpaceName))
            .onChanged { value in
                if dragState.isHorizontal == nil {
                    let horizontal = abs(value.translation.width) > abs(value.translation.height)
                    dragState.isHorizontal = horizontal
                    guard horizontal, let start = dragState.index(at: value.startLocation), items.indices.contains(start) else {
                        dragState.isHorizontal = false
                        return
                    }
                    dragState.anchorIndex = start
                    dragState.baseline = selection
                    dragState.adds = !selection.contains(items[start].id)
                }
                guard dragState.isHorizontal == true,
                      let anchor = dragState.anchorIndex,
                      let current = dragState.index(at: value.location),
                      current != dragState.lastIndex else { return }
                dragState.lastIndex = current

                var updated = dragState.baseline
                let lower = max(0, min(anchor, current))
                let upper = min(items.count - 1, max(anchor, current))
                if lower <= upper {
                    for index in lower...upper {
                        let id = items[index].id
                        if dragState.adds { updated.insert(id) } else { updated.remove(id) }
                    }
                }
                if updated != selection { selection = updated }
            }
            .onEnded { _ in dragState.reset() }
    }
}

extension MediaGrid where Header == EmptyView {
    init(items: [MediaItem],
         columns: Binding<Int>,
         selection: Binding<Set<UUID>> = .constant([]),
         isSelecting: Bool = false,
         grouping: MediaGridGrouping = .day,
         namespace: Namespace.ID,
         tracker: ViewerTracker? = nil,
         cellCaption: ((MediaItem) -> String?)? = nil,
         allowsContextMenu: Bool = true,
         gridAccessibilityID: String? = nil,
         cellAccessibilityPrefix: String? = nil,
         onOpen: @escaping (MediaItem) -> Void) {
        self.init(items: items, columns: columns, selection: selection, isSelecting: isSelecting,
                  grouping: grouping, namespace: namespace, tracker: tracker, cellCaption: cellCaption,
                  allowsContextMenu: allowsContextMenu, gridAccessibilityID: gridAccessibilityID,
                  cellAccessibilityPrefix: cellAccessibilityPrefix, onOpen: onOpen, header: { EmptyView() })
    }
}

/// Pinned day header: serif day name and an item count over a soft graphite fade.
struct MediaGridDayHeader: View {
    let title: String
    let count: Int

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(title)
                .font(SanctumFont.display(21))
                .foregroundStyle(Theme.textPrimary)
            Text(MediaDescriptions.itemCount(count))
                .font(SanctumFont.eyebrow())
                .textCase(.uppercase)
                .foregroundStyle(Theme.textTertiary)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, Theme.gutter)
        .padding(.top, 16)
        .padding(.bottom, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            LinearGradient(colors: [Theme.background.opacity(0.94), Theme.background.opacity(0.0)],
                           startPoint: .top, endPoint: .bottom)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}
