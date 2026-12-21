import SwiftUI

/// One page of the viewer; picks the photo or the player presentation for the item's kind.
struct ViewerPage: View {
    let item: MediaItem
    let store: VaultStore
    let isCurrent: Bool
    let chromeVisible: Bool
    /// Bumped by the top bar's Live button to play the motion of the current Live Photo once.
    let livePlayRequest: Int
    let onToggleChrome: () -> Void
    let onZoomChanged: (Bool) -> Void

    var body: some View {
        switch item.kind {
        case .photo, .gif, .livePhoto:
            ViewerPhotoPage(item: item,
                            store: store,
                            isCurrent: isCurrent,
                            livePlayRequest: livePlayRequest,
                            onToggleChrome: onToggleChrome,
                            onZoomChanged: onZoomChanged)
        case .video, .audio:
            ViewerVideoPage(item: item,
                            store: store,
                            isCurrent: isCurrent,
                            chromeVisible: chromeVisible,
                            onToggleChrome: onToggleChrome)
        }
    }
}
