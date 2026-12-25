import Foundation
#if canImport(Darwin)
import Darwin
#elseif canImport(Glibc)
import Glibc
#endif

/// Makes sure only one `harbor serve` uses a data folder: an advisory lock on `harbor.lock`, held for as
/// long as this object lives. The system drops it when the process ends, however it ends.
public final class InstanceLock: @unchecked Sendable {
    private let descriptor: Int32

    private init(descriptor: Int32) {
        self.descriptor = descriptor
    }

    deinit {
        _ = close(descriptor)
    }

    /// The lock, or nil when another copy of Harbor holds it. A volume that can't lock files (some network
    /// disks) can't tell, so there Harbor goes ahead as if it were alone.
    public static func acquire(at url: URL) throws -> InstanceLock? {
        let descriptor = open(url.path, O_RDWR | O_CREAT | O_CLOEXEC, 0o600)
        guard descriptor >= 0 else { throw FileOps.posixError() }
        if flock(descriptor, LOCK_EX | LOCK_NB) == 0 { return InstanceLock(descriptor: descriptor) }
        let code = errno
        if code == ENOTSUP || code == EOPNOTSUPP || code == ENOLCK { return InstanceLock(descriptor: descriptor) }
        _ = close(descriptor)
        if code == EWOULDBLOCK { return nil }
        throw FileOps.posixError(code)
    }
}
