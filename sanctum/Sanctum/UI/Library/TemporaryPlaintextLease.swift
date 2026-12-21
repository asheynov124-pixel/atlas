import Foundation

/// Owns the plaintext copies behind one share sheet (from `VaultStore.temporaryPlaintextURL`) and deletes them
/// exactly once (PRIV-7): when `release()` is called (the sheet finished or was cancelled), or, as a backstop, when
/// the lease itself goes away (the sheet was dismissed without calling its completion handler, e.g. by a lock).
///
/// Only files in the app's temporary directory are ever deleted. Safe to release from any thread.
final class TemporaryPlaintextLease: @unchecked Sendable {
    private let lock = NSLock()
    private var pending: [URL]

    init(_ urls: [URL]) {
        pending = urls
    }

    /// True until the copies have been deleted.
    var isHeld: Bool {
        lock.lock()
        defer { lock.unlock() }
        return !pending.isEmpty
    }

    /// Deletes the copies now. Later calls do nothing.
    func release() {
        lock.lock()
        let urls = pending
        pending = []
        lock.unlock()
        Self.delete(urls)
    }

    deinit {
        release()
    }

    /// Deletes plaintext copies: the per-request folder for copies in `tmp/sanctum-plain/<item>/<request>/`, the
    /// file itself for anything else in tmp. URLs outside the temporary directory are left alone.
    static func delete(_ urls: [URL]) {
        guard !urls.isEmpty else { return }
        VaultFiles.discardTemporaryPlaintext(urls)
        for url in urls {
            VaultFiles.removeIfTemporary(url)
        }
    }
}
