import Foundation
import CryptoKit
#if canImport(Darwin)
import Darwin
#elseif canImport(Glibc)
import Glibc
#endif

/// Small, durable file-system helpers.
public enum FileOps {
    static func posixError(_ code: Int32 = errno) -> NSError {
        NSError(domain: NSPOSIXErrorDomain, code: Int(code))
    }

    /// Creates `url` (and parents) with mode 0700 if it doesn't exist.
    public static func ensureDirectory(_ url: URL) throws {
        var isDirectory: ObjCBool = false
        if FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory) {
            if isDirectory.boolValue { return }
            throw posixError(ENOTDIR)
        }
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true,
                                                attributes: [.posixPermissions: 0o700])
    }

    /// Flushes a file descriptor all the way to the storage device (F_FULLFSYNC on macOS).
    public static func fullSync(_ fd: Int32) {
        #if os(macOS)
        if fcntl(fd, F_FULLFSYNC) == 0 { return }
        #endif
        _ = fsync(fd)
    }

    /// Flushes a directory entry so a rename survives a power cut.
    public static func syncDirectory(_ url: URL) {
        let fd = open(url.path, O_RDONLY)
        guard fd >= 0 else { return }
        _ = fsync(fd)
        _ = close(fd)
    }

    /// Atomically replaces `destination` with `source` (both on the same volume).
    public static func atomicRename(_ source: URL, to destination: URL) throws {
        if rename(source.path, destination.path) != 0 {
            throw posixError()
        }
    }

    /// Gives the file at `source` a second name, `destination` (which mustn't exist yet), without taking more
    /// space. On a volume without hard links it makes a copy instead.
    static func linkOrCopy(_ source: URL, to destination: URL, tmpDirectory: URL) throws {
        if link(source.path, destination.path) == 0 { return }
        try copyDurably(source, to: destination, tmpDirectory: tmpDirectory)
    }

    /// Copies a file by way of `tmpDirectory`, so `destination` only ever appears complete and flushed to disk.
    static func copyDurably(_ source: URL, to destination: URL, tmpDirectory: URL) throws {
        try ensureDirectory(tmpDirectory)
        let temp = tmpDirectory.appendingPathComponent("c-" + UUID().lowercasedString + ".tmp")
        do {
            try FileManager.default.copyItem(at: source, to: temp)
            let handle = try FileHandle(forReadingFrom: temp)
            fullSync(handle.fileDescriptor)
            try handle.close()
            try atomicRename(temp, to: destination)
        } catch {
            try? FileManager.default.removeItem(at: temp)
            throw error
        }
    }

    /// Writes `data` to a temp file in `tmpDirectory`, fsyncs it, sets `mode` and renames it over `destination`.
    public static func writeAtomically(_ data: Data, to destination: URL, tmpDirectory: URL, mode: Int = 0o600) throws {
        try ensureDirectory(tmpDirectory)
        try ensureDirectory(destination.deletingLastPathComponent())
        let temp = tmpDirectory.appendingPathComponent("w-" + UUID().lowercasedString + ".tmp")
        guard FileManager.default.createFile(atPath: temp.path, contents: nil,
                                             attributes: [.posixPermissions: mode]) else {
            throw posixError(EIO)
        }
        do {
            let handle = try FileHandle(forWritingTo: temp)
            do {
                try handle.write(contentsOf: data)
                fullSync(handle.fileDescriptor)
                try handle.close()
            } catch {
                try? handle.close()
                throw error
            }
            try atomicRename(temp, to: destination)
            syncDirectory(destination.deletingLastPathComponent())
        } catch {
            try? FileManager.default.removeItem(at: temp)
            throw error
        }
    }

    /// Streams a file through SHA-256 and returns the lowercase hex digest.
    public static func sha256(ofFileAt url: URL) throws -> String {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        var hasher = SHA256()
        while true {
            let chunk = try handle.read(upToCount: 1 << 20) ?? Data()
            if chunk.isEmpty { break }
            hasher.update(data: chunk)
        }
        return Hex.encode(hasher.finalize())
    }

    public struct FileStat: Equatable, Sendable {
        public var size: Int64
        public var modified: Double
        public var created: Date
        public var isRegularFile: Bool
    }

    /// Size, modification time and type, without following symlinks.
    public static func stat(_ url: URL) -> FileStat? {
        guard let attributes = try? FileManager.default.attributesOfItem(atPath: url.path) else { return nil }
        let type = attributes[.type] as? FileAttributeType
        let modified = (attributes[.modificationDate] as? Date) ?? Date(timeIntervalSince1970: 0)
        let created = (attributes[.creationDate] as? Date) ?? modified
        return FileStat(size: int64(attributes[.size]),
                        modified: modified.timeIntervalSince1970,
                        created: created,
                        isRegularFile: type == .typeRegular)
    }

    static func int64(_ value: Any?) -> Int64 {
        if let number = value as? NSNumber { return number.int64Value }
        if let value = value as? Int64 { return value }
        if let value = value as? UInt64 { return Int64(clamping: value) }
        if let value = value as? Int { return Int64(value) }
        return 0
    }

    /// Bytes available on the volume that holds `url`.
    public static func freeBytes(at url: URL) -> Int64? {
        #if os(macOS)
        if let values = try? url.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]),
           let important = values.volumeAvailableCapacityForImportantUsage {
            return important
        }
        #endif
        if let values = try? url.resourceValues(forKeys: [.volumeAvailableCapacityKey]),
           let available = values.volumeAvailableCapacity {
            return Int64(available)
        }
        return nil
    }

    /// Removes empty directories from `start` up to (not including) `stop`.
    public static func pruneEmptyDirectories(from start: URL, stopAt stop: URL) {
        var current = start.standardizedFileURL
        let stopPath = stop.standardizedFileURL.path
        while current.path.hasPrefix(stopPath + "/") {
            guard let contents = try? FileManager.default.contentsOfDirectory(atPath: current.path),
                  contents.isEmpty else { return }
            try? FileManager.default.removeItem(at: current)
            current = current.deletingLastPathComponent()
        }
    }
}
