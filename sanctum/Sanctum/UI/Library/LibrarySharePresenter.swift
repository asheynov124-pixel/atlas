import UIKit

/// Presents the system share sheet for plaintext temp copies (from `VaultStore.temporaryPlaintextURL`).
/// Presented from the top-most view controller so it works from grids, the viewer and sheets alike.
///
/// Locking dismisses it (AppModel.lockNow walks and dismisses every presented controller). A share task that
/// finishes decrypting after the vault locked must not put a share sheet over the lock screen, so `present`
/// checks that a vault is still open and deletes the plaintext copies when it is not (PRIV-2, LOCK-02).
@MainActor
enum LibrarySharePresenter {
    /// The open vault, or nil while locked. Supplied by AppModel at launch.
    static var currentStore: @MainActor () -> VaultStore? = { nil }

    static func present(_ urls: [URL]) {
        present(urls, from: nil)
    }

    /// `store`: the vault the copies were decrypted from. When given, the sheet is also dropped if that vault
    /// has been locked since (even if the owner has unlocked again in the meantime).
    static func present(_ urls: [URL], from store: VaultStore?) {
        guard !urls.isEmpty else { return }
        guard let current = currentStore(), store.map({ $0 === current }) ?? true else {
            discard(urls)
            return
        }
        guard let presenter = topViewController() else { return }
        let controller = UIActivityViewController(activityItems: urls, applicationActivities: nil)
        if let popover = controller.popoverPresentationController {
            let view: UIView = presenter.view
            popover.sourceView = view
            popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.maxY - 80, width: 1, height: 1)
            popover.permittedArrowDirections = []
        }
        presenter.present(controller, animated: true)
    }

    /// The copies were made for a session that is gone: delete them rather than leave plaintext on disk.
    private static func discard(_ urls: [URL]) {
        for url in urls {
            VaultFiles.removeIfTemporary(url)
        }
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
