import Foundation

/// The pairing line the phone scans or pastes:
/// `sanctum-harbor://pair?host=<ip>:<port>&token=<base64url>&name=<mac name>[&lan=1]`.
/// `lan=1` appears only with `harbor pair --allow-lan`; without it the phone accepts tailnet hosts only.
public enum PairingLink {
    /// Longest line we put in a QR code (version 10-M holds 213 bytes).
    public static let maxLength = 200

    private static let unreserved = CharacterSet(charactersIn:
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")

    public static func percentEncode(_ string: String) -> String {
        string.addingPercentEncoding(withAllowedCharacters: unreserved) ?? ""
    }

    /// A host the phone accepts without `lan=1`: a Tailscale IP (100.64.0.0/10, fd7a:115c:a1e0::/48)
    /// or a MagicDNS machine name (`<machine>.<tailnet>.ts.net`, so at least four labels).
    public static func isTailnetHost(_ host: String) -> Bool {
        var trimmed = host.trimmingCharacters(in: .whitespaces).lowercased()
        if trimmed.hasPrefix("["), trimmed.hasSuffix("]") { trimmed = String(trimmed.dropFirst().dropLast()) }
        if let bytes = IPAddressBytes.parse(trimmed) { return IPAddressBytes.isTailnet(bytes) }
        let labels = trimmed.split(separator: ".", omittingEmptySubsequences: false)
        let allowed = Set("abcdefghijklmnopqrstuvwxyz0123456789-")
        return labels.count >= 4 && trimmed.hasSuffix(".ts.net")
            && labels.allSatisfy { !$0.isEmpty && $0.count <= 63 && $0.allSatisfy(allowed.contains) }
    }

    /// Builds the line; shortens the name if needed so the line still fits a QR code.
    public static func make(host: String, port: Int, token: String, name: String, lan: Bool = false) -> String {
        var trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmedName.isEmpty { trimmedName = "Mac" }
        // An IPv6 literal goes in brackets ("[fd7a:115c::1]:7878"), which is the only form the phone accepts.
        let hostField = host.contains(":") && !host.hasPrefix("[") ? "[\(host)]" : host
        func line(_ n: String) -> String {
            "sanctum-harbor://pair?host=\(percentEncode(hostField)):\(port)&token=\(percentEncode(token))&name=\(percentEncode(n))"
                + (lan ? "&lan=1" : "")
        }
        var result = line(trimmedName)
        while result.utf8.count > maxLength, trimmedName.count > 1 {
            trimmedName = String(trimmedName.dropLast())
            result = line(trimmedName)
        }
        return result
    }

    /// Parses a pairing line back into its parts (used by tests and `harbor status`).
    public static func parse(_ line: String) -> (host: String, port: Int, token: String, name: String, lan: Bool)? {
        guard let components = URLComponents(string: line), components.scheme == "sanctum-harbor",
              components.host == "pair", let items = components.queryItems else { return nil }
        func value(_ key: String) -> String? { items.first { $0.name == key }?.value }
        guard let hostPort = value("host"), let token = value("token"),
              let colon = hostPort.lastIndex(of: ":"), let port = Int(hostPort[hostPort.index(after: colon)...]) else {
            return nil
        }
        var host = String(hostPort[..<colon])
        if host.hasPrefix("["), host.hasSuffix("]") { host = String(host.dropFirst().dropLast()) }
        return (host, port, token, value("name") ?? "", value("lan") == "1")
    }
}

/// Draws a QR code in the terminal with Unicode half blocks: two module rows per text line.
/// Light modules are drawn in the foreground colour, dark ones are left as background; with `ansi`
/// the colours are forced to white-on-black so it scans on light and dark terminal themes alike.
public enum TerminalQR {
    public static func render(_ qr: QRCode, border: Int = 2, ansi: Bool = true) -> String {
        let lo = -border, hi = qr.size + border
        var lines: [String] = []
        var y = lo
        while y < hi {
            var line = ansi ? "\u{1B}[97;40m" : ""
            for x in lo..<hi {
                let top = qr.isDark(x: x, y: y)
                let bottom = y + 1 < hi ? qr.isDark(x: x, y: y + 1) : false
                switch (top, bottom) {
                case (false, false): line += "\u{2588}"   // █ both light
                case (false, true): line += "\u{2580}"    // ▀ top light
                case (true, false): line += "\u{2584}"    // ▄ bottom light
                case (true, true): line += " "            // both dark
                }
            }
            if ansi { line += "\u{1B}[0m" }
            lines.append(line)
            y += 2
        }
        return lines.joined(separator: "\n")
    }
}

/// This Mac's friendly name ("Jordan's MacBook Pro"), falling back to the host name.
public enum MachineName {
    public static func current() -> String {
        #if os(macOS)
        if let name = Host.current().localizedName, !name.isEmpty { return name }
        #endif
        let host = ProcessInfo.processInfo.hostName
        if host.hasSuffix(".local") { return String(host.dropLast(6)) }
        return host.isEmpty ? "Mac" : host
    }
}
