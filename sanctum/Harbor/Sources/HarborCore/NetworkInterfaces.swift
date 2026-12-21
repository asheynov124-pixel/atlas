import Foundation
#if canImport(Darwin)
import Darwin
#elseif canImport(Glibc)
import Glibc
#endif

/// This Mac's interface addresses: which ones are Tailscale's (Harbor listens only there) and which
/// one to put in a pairing line.
public enum NetworkInterfaces {
    public struct Address: Equatable, Sendable {
        public var interface: String
        /// Host byte order.
        public var value: UInt32
        public var dotted: String { NetworkInterfaces.dotted(value) }

        public init(interface: String, value: UInt32) {
            self.interface = interface
            self.value = value
        }
    }

    public struct Address6: Equatable, Sendable {
        public var interface: String
        /// The 16 address bytes in network order.
        public var bytes: [UInt8]
        public var text: String { IPAddressBytes.format(bytes) ?? "::" }

        public init(interface: String, bytes: [UInt8]) {
            self.interface = interface
            self.bytes = bytes
        }
    }

    public static func dotted(_ value: UInt32) -> String {
        "\(value >> 24 & 0xFF).\(value >> 16 & 0xFF).\(value >> 8 & 0xFF).\(value & 0xFF)"
    }

    /// Tailscale hands out IPv4 addresses from the CGNAT range 100.64.0.0/10.
    public static func isTailscale(_ value: UInt32) -> Bool {
        value & 0xFFC0_0000 == 0x6440_0000
    }

    public static func isPrivateLAN(_ value: UInt32) -> Bool {
        value & 0xFF00_0000 == 0x0A00_0000        // 10/8
            || value & 0xFFF0_0000 == 0xAC10_0000 // 172.16/12
            || value & 0xFFFF_0000 == 0xC0A8_0000 // 192.168/16
    }

    static func isLinkLocal(_ value: UInt32) -> Bool { value & 0xFFFF_0000 == 0xA9FE_0000 }

    /// Tailscale's tunnel: `utunN` on macOS (`tailscale0` where the Linux daemon runs). A 100.64/10
    /// address on any other interface is someone else's CGNAT (some ISPs and hotspots use that range),
    /// not the tailnet.
    public static func isTunnelInterface(_ name: String) -> Bool {
        name.hasPrefix("utun") || name.hasPrefix("tailscale")
    }

    /// Every up, non-loopback IPv4 address.
    public static func ipv4Addresses() -> [Address] {
        var result: [Address] = []
        forEachAddress(family: AF_INET) { name, address in
            let value = address.withMemoryRebound(to: sockaddr_in.self, capacity: 1) {
                UInt32(bigEndian: $0.pointee.sin_addr.s_addr)
            }
            result.append(Address(interface: name, value: value))
        }
        return result
    }

    /// Every up, non-loopback IPv6 address.
    public static func ipv6Addresses() -> [Address6] {
        var result: [Address6] = []
        forEachAddress(family: AF_INET6) { name, address in
            let bytes = address.withMemoryRebound(to: sockaddr_in6.self, capacity: 1) { pointer -> [UInt8] in
                var raw = pointer.pointee.sin6_addr
                return withUnsafeBytes(of: &raw) { Array($0) }
            }
            result.append(Address6(interface: name, bytes: bytes))
        }
        return result
    }

    private static func forEachAddress(family: Int32, _ body: (String, UnsafeMutablePointer<sockaddr>) -> Void) {
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0, let first = list else { return }
        defer { freeifaddrs(list) }
        var cursor: UnsafeMutablePointer<ifaddrs>? = first
        while let entry = cursor {
            defer { cursor = entry.pointee.ifa_next }
            let flags = Int32(truncatingIfNeeded: entry.pointee.ifa_flags)
            guard flags & Int32(IFF_UP) != 0, flags & Int32(IFF_LOOPBACK) == 0,
                  let address = entry.pointee.ifa_addr,
                  Int32(address.pointee.sa_family) == family else { continue }
            body(String(cString: entry.pointee.ifa_name), address)
        }
    }

    /// The addresses Harbor listens on: IPv4 in 100.64.0.0/10 and IPv6 in fd7a:115c:a1e0::/48, on the
    /// Tailscale tunnel interface only. IPv4 first. Empty when Tailscale isn't connected.
    public static func tailnetListenAddresses(ipv4: [Address] = ipv4Addresses(),
                                              ipv6: [Address6] = ipv6Addresses()) -> [String] {
        var result: [String] = []
        for address in ipv4 where isTunnelInterface(address.interface) && isTailscale(address.value) {
            if !result.contains(address.dotted) { result.append(address.dotted) }
        }
        for address in ipv6 where isTunnelInterface(address.interface) && IPAddressBytes.isTailnet(address.bytes) {
            let text = address.text
            if !result.contains(text) { result.append(text) }
        }
        return result
    }

    /// The Tailscale IPv4 address for the pairing line (tunnel interface only), or nil.
    public static func tailscaleIPv4(from addresses: [Address] = ipv4Addresses()) -> String? {
        addresses.first { isTunnelInterface($0.interface) && isTailscale($0.value) }?.dotted
    }

    /// Best LAN address (only for `--allow-lan`): a private address on en*, then any private one.
    public static func lanIPv4(from addresses: [Address] = ipv4Addresses()) -> String? {
        let usable = addresses.filter { !isTailscale($0.value) && !isLinkLocal($0.value) }
        if let wired = usable.first(where: { $0.interface.hasPrefix("en") && isPrivateLAN($0.value) }) { return wired.dotted }
        return usable.first(where: { isPrivateLAN($0.value) })?.dotted
    }
}

/// IP addresses as raw bytes (4 for IPv4, 16 for IPv6, network order) and the ranges Harbor cares about.
public enum IPAddressBytes {
    /// Parses "100.64.0.9", "fd7a:115c:a1e0::1", "[fd7a:115c:a1e0::1]" or "fe80::1%utun3" (the zone is
    /// dropped). IPv4-mapped IPv6 (`::ffff:a.b.c.d`) comes back as the 4-byte IPv4 address.
    public static func parse(_ text: String) -> [UInt8]? {
        var string = text.trimmingCharacters(in: .whitespaces)
        if string.hasPrefix("["), string.hasSuffix("]") { string = String(string.dropFirst().dropLast()) }
        if let percent = string.firstIndex(of: "%") { string = String(string[..<percent]) }
        guard !string.isEmpty else { return nil }
        if string.contains(":") {
            var address = in6_addr()
            guard string.withCString({ inet_pton(AF_INET6, $0, &address) }) == 1 else { return nil }
            return normalized(withUnsafeBytes(of: &address) { Array($0) })
        }
        var address = in_addr()
        guard string.withCString({ inet_pton(AF_INET, $0, &address) }) == 1 else { return nil }
        return withUnsafeBytes(of: &address) { Array($0) }
    }

    /// Unwraps an IPv4-mapped IPv6 address to its 4 IPv4 bytes; anything else is returned as is.
    public static func normalized(_ bytes: [UInt8]) -> [UInt8] {
        if bytes.count == 16, bytes[0 ..< 10].allSatisfy({ $0 == 0 }), bytes[10] == 0xFF, bytes[11] == 0xFF {
            return Array(bytes[12 ..< 16])
        }
        return bytes
    }

    /// "100.64.0.9" or "fd7a:115c:a1e0::1".
    public static func format(_ bytes: [UInt8]) -> String? {
        let bytes = normalized(bytes)
        var buffer = [CChar](repeating: 0, count: 64)
        let family: Int32
        switch bytes.count {
        case 4: family = AF_INET
        case 16: family = AF_INET6
        default: return nil
        }
        let ok = bytes.withUnsafeBytes { raw in
            inet_ntop(family, raw.baseAddress, &buffer, socklen_t(buffer.count)) != nil
        }
        return ok ? String(cString: buffer) : nil
    }

    /// 100.64.0.0/10 (Tailscale IPv4) or fd7a:115c:a1e0::/48 (Tailscale IPv6).
    public static func isTailnet(_ raw: [UInt8]) -> Bool {
        let bytes = normalized(raw)
        switch bytes.count {
        case 4: return bytes[0] == 100 && bytes[1] & 0xC0 == 0x40
        case 16: return bytes[0 ..< 6].elementsEqual([0xFD, 0x7A, 0x11, 0x5C, 0xA1, 0xE0])
        default: return false
        }
    }

    /// 127.0.0.0/8 or ::1.
    public static func isLoopback(_ raw: [UInt8]) -> Bool {
        let bytes = normalized(raw)
        switch bytes.count {
        case 4: return bytes[0] == 127
        case 16: return bytes[0 ..< 15].allSatisfy { $0 == 0 } && bytes[15] == 1
        default: return false
        }
    }

    /// 10/8, 172.16/12, 192.168/16, 169.254/16, fc00::/7 or fe80::/10.
    public static func isPrivateLAN(_ raw: [UInt8]) -> Bool {
        let bytes = normalized(raw)
        switch bytes.count {
        case 4:
            return bytes[0] == 10 || (bytes[0] == 172 && bytes[1] & 0xF0 == 16)
                || (bytes[0] == 192 && bytes[1] == 168) || (bytes[0] == 169 && bytes[1] == 254)
        case 16:
            return bytes[0] & 0xFE == 0xFC || (bytes[0] == 0xFE && bytes[1] & 0xC0 == 0x80)
        default:
            return false
        }
    }
}

/// Which remote addresses may talk to Harbor at all. This is checked twice: when a connection is
/// accepted and again for every request, after Harbor has already bound only its tailnet addresses.
public struct PeerPolicy: Equatable, Sendable {
    /// `--allow-lan`: private LAN ranges are accepted too.
    public var allowsLAN: Bool

    public init(allowsLAN: Bool = false) {
        self.allowsLAN = allowsLAN
    }

    /// Tailnet and loopback only.
    public static let tailnet = PeerPolicy(allowsLAN: false)

    public func allows(bytes: [UInt8]) -> Bool {
        if IPAddressBytes.isTailnet(bytes) || IPAddressBytes.isLoopback(bytes) { return true }
        return allowsLAN && IPAddressBytes.isPrivateLAN(bytes)
    }

    public func allows(_ address: String) -> Bool {
        guard let bytes = IPAddressBytes.parse(address) else { return false }
        return allows(bytes: bytes)
    }
}

/// Where `harbor serve` listens and whom it answers, decided before any socket is opened.
public struct ListenPlan: Equatable, Sendable {
    /// Local addresses to bind. Empty means every interface (only with `--allow-lan`).
    public var bindAddresses: [String]
    public var peerPolicy: PeerPolicy

    public enum Failure: Error, Equatable, CustomStringConvertible {
        case noTailscale

        public var description: String {
            switch self {
            case .noTailscale:
                return """
                Tailscale isn't connected on this Mac, so Harbor won't start: it only listens on its Tailscale \
                address (100.x.y.z), never on your Wi-Fi or Ethernet. Open Tailscale, sign in and connect, then \
                start Harbor again.
                """
            }
        }
    }

    public static func make(allowLAN: Bool, tailnetAddresses: [String]) -> Result<ListenPlan, Failure> {
        if allowLAN {
            return .success(ListenPlan(bindAddresses: [], peerPolicy: PeerPolicy(allowsLAN: true)))
        }
        guard !tailnetAddresses.isEmpty else { return .failure(.noTailscale) }
        return .success(ListenPlan(bindAddresses: tailnetAddresses, peerPolicy: .tailnet))
    }

    /// Printed by `harbor serve --allow-lan` and `harbor pair --allow-lan`.
    public static let lanWarning = """
    ************************************************************************
    WARNING: --allow-lan. Harbor will answer on EVERY network this Mac is on.
    Outside Tailscale, traffic is plain HTTP: anyone on the same Wi-Fi can
    read night-shift photos the phone sends, see which files the mirror
    holds, and watch every request. Requests stay signed, so they can't
    forge or replay them, but they can read them.
    Use this only on a network you trust, and only for as long as you need.
    ************************************************************************
    """
}
