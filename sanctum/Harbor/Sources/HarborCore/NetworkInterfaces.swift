import Foundation
#if canImport(Darwin)
import Darwin
#elseif canImport(Glibc)
import Glibc
#endif

/// IPv4 addresses of this Mac's interfaces, used to build the pairing line.
public enum NetworkInterfaces {
    public struct Address: Equatable, Sendable {
        public var interface: String
        /// Host byte order.
        public var value: UInt32
        public var dotted: String { NetworkInterfaces.dotted(value) }
    }

    public static func dotted(_ value: UInt32) -> String {
        "\(value >> 24 & 0xFF).\(value >> 16 & 0xFF).\(value >> 8 & 0xFF).\(value & 0xFF)"
    }

    /// Tailscale hands out addresses from the CGNAT range 100.64.0.0/10.
    public static func isTailscale(_ value: UInt32) -> Bool {
        value & 0xFFC0_0000 == 0x6440_0000
    }

    public static func isPrivateLAN(_ value: UInt32) -> Bool {
        value & 0xFF00_0000 == 0x0A00_0000        // 10/8
            || value & 0xFFF0_0000 == 0xAC10_0000 // 172.16/12
            || value & 0xFFFF_0000 == 0xC0A8_0000 // 192.168/16
    }

    static func isLinkLocal(_ value: UInt32) -> Bool { value & 0xFFFF_0000 == 0xA9FE_0000 }

    /// Every up, non-loopback IPv4 address.
    public static func ipv4Addresses() -> [Address] {
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0, let first = list else { return [] }
        defer { freeifaddrs(list) }
        var result: [Address] = []
        var cursor: UnsafeMutablePointer<ifaddrs>? = first
        while let entry = cursor {
            defer { cursor = entry.pointee.ifa_next }
            let flags = Int32(truncatingIfNeeded: entry.pointee.ifa_flags)
            guard flags & Int32(IFF_UP) != 0, flags & Int32(IFF_LOOPBACK) == 0,
                  let address = entry.pointee.ifa_addr,
                  Int32(address.pointee.sa_family) == AF_INET else { continue }
            let value = address.withMemoryRebound(to: sockaddr_in.self, capacity: 1) {
                UInt32(bigEndian: $0.pointee.sin_addr.s_addr)
            }
            result.append(Address(interface: String(cString: entry.pointee.ifa_name), value: value))
        }
        return result
    }

    public static func tailscaleIPv4(from addresses: [Address] = ipv4Addresses()) -> String? {
        let candidates = addresses.filter { isTailscale($0.value) }
        return (candidates.first { $0.interface.hasPrefix("utun") } ?? candidates.first)?.dotted
    }

    /// Best LAN address: a private address on en*, then any private one, then anything routable.
    public static func lanIPv4(from addresses: [Address] = ipv4Addresses()) -> String? {
        let usable = addresses.filter { !isTailscale($0.value) && !isLinkLocal($0.value) }
        if let wired = usable.first(where: { $0.interface.hasPrefix("en") && isPrivateLAN($0.value) }) { return wired.dotted }
        if let privateAddress = usable.first(where: { isPrivateLAN($0.value) }) { return privateAddress.dotted }
        return usable.first?.dotted
    }
}
