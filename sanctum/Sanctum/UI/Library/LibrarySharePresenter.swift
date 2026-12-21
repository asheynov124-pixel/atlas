import UIKit

/// Presents the system share sheet for plaintext temp copies (from `VaultStore.temporaryPlaintextURL`).
/// Presented from the top-most view controller so it works from grids, the viewer and sheets alike.
///
/// Locking dismisses it (AppModel.lockNow walks and dismisses every presented controller). A share task that
/// finishes decrypting after the vault locked must not put a share sheet over the lock screen, nor over a vault
/// unlocked since (possibly the decoy), so `present` checks that the vault the copies came from is still the open
/// one and deletes the plaintext copies when it is not (PRIV-2, LOCK-02).
///
/// The copies are deleted as soon as the sheet is done with them, whether the user shared or cancelled (PRIV-7):
/// the sheet's completion handler releases a `TemporaryPlaintextLease`, and the lease deletes them anyway when the
/// sheet goes away without calling it. Anything still left is wiped on lock and at launch.
@MainActor
enum LibrarySharePresenter {
    /// The open vault, or nil while locked. Supplied by AppModel at launch.
    static var currentStore: @MainActor () -> VaultStore? = { nil }

    /// Prefer `present(_:from:)`: without the source store, a sheet started in one session could still show the
    /// old vault's files over a session unlocked since.
    @available(*, deprecated, message: "Pass the store the copies were decrypted from: present(_:from:)")
    static func present(_ urls: [URL]) {
        present(urls, from: nil)
    }

    /// True while `store` is the app's open vault: not locked, not closing, not replaced by another unlock.
    static func isCurrent(_ store: VaultStore) -> Bool {
        isPresentable(from: store, current: currentStore())
    }

    /// The presentation rule, separated for tests: a vault must be open and not closed, and the copies must come
    /// from that very vault (`source == nil` only checks that some vault is open).
    static func isPresentable(from source: VaultStore?, current: VaultStore?) -> Bool {
        guard let current, !current.isClosed else { return false }
        guard let source else { return true }
        return source === current && !source.isClosed
    }

    /// `store`: the vault the copies were decrypted from. The sheet is dropped (and the copies deleted) if that vault
    /// has been locked since, even if the owner has unlocked again in the meantime.
    static func present(_ urls: [URL], from store: VaultStore?) {
        guard !urls.isEmpty else { return }
        guard isPresentable(from: store, current: currentStore()), let presenter = topViewController() else {
            discard(urls)
            return
        }
        let lease = TemporaryPlaintextLease(urls)
        let controller = UIActivityViewController(activityItems: urls, applicationActivities: nil)
        controller.completionWithItemsHandler = { [weak controller] _, _, _, _ in
            // Called when an activity finished or was cancelled, and when the sheet is dismissed. Delete the copies
            // once the sheet is really gone; while it is still up the user may pick another activity, and the lease
            // (owned by this handler, so by the sheet) deletes them when the sheet is released.
            let sheet = controller
            Task { @MainActor in
                if let sheet, sheet.presentingViewController != nil, !sheet.isBeingDismissed {
                    return
                }
                lease.release()
            }
        }
        if let popover = controller.popoverPresentationController {
            let view: UIView = presenter.view
            popover.sourceView = view
            popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.maxY - 80, width: 1, height: 1)
            popover.permittedArrowDirections = []
        }
        presenter.present(controller, animated: true)
    }

    /// Deletes plaintext copies that will not be shown (stale session, nothing to present from, task abandoned).
    static func discard(_ urls: [URL]) {
        TemporaryPlaintextLease.delete(urls)
    }

    private static func topViewController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        // App windows only: never the privacy shield, which sits above `.normal`.
        let windows = scenes.flatMap(\.windows).filter {
            !$0.isHidden && $0.windowLevel.rawValue <= UIWindow.Level.normal.rawValue
        }
        let window = windows.first(where: \.isKeyWindow) ?? windows.first
        var top = window?.rootViewController
        while let presented = top?.presentedViewController, !presented.isBeingDismissed {
            top = presented
        }
        return top
    }
}
