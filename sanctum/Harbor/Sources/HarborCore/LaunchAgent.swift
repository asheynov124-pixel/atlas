import Foundation
#if canImport(Darwin)
import Darwin
#endif

/// `~/Library/LaunchAgents/app.sanctum.harbor.plist`: keeps `harbor serve` running whenever you're logged in.
public enum LaunchAgent {
    public static let label = "app.sanctum.harbor"

    public static var home: URL { FileManager.default.homeDirectoryForCurrentUser }
    public static var plistURL: URL { home.appendingPathComponent("Library/LaunchAgents/\(label).plist") }
    public static var logDirectory: URL { home.appendingPathComponent("Library/Logs/Harbor", isDirectory: true) }
    public static var logURL: URL { logDirectory.appendingPathComponent("harbor.log") }

    static var domain: String { "gui/\(getuid())" }
    static var serviceTarget: String { "\(domain)/\(label)" }

    /// `serve --wait`: at login Tailscale may not be connected yet, so the agent waits for it rather than
    /// exiting and being restarted every few seconds.
    public static let defaultArguments = ["serve", "--wait"]

    /// The property list: RunAtLoad + KeepAlive, running `<executable> serve --wait` (plus `--allow-lan`
    /// when the owner installed with it).
    public static func plistData(executablePath: String, environment: [String: String] = [:],
                                 arguments: [String] = defaultArguments) throws -> Data {
        var plist: [String: Any] = [
            "Label": label,
            "ProgramArguments": [executablePath] + arguments,
            "RunAtLoad": true,
            "KeepAlive": true,
            "ThrottleInterval": 10,
            "StandardOutPath": logURL.path,
            "StandardErrorPath": logURL.path,
            "ProcessType": "Standard",
        ]
        if !environment.isEmpty { plist["EnvironmentVariables"] = environment }
        return try PropertyListSerialization.data(fromPropertyList: plist, format: .xml, options: 0)
    }

    public struct CommandResult {
        public var status: Int32
        public var output: String
    }

    @discardableResult
    public static func launchctl(_ arguments: [String]) -> CommandResult {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/bin/launchctl")
        process.arguments = arguments
        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = pipe
        do {
            try process.run()
        } catch {
            return CommandResult(status: -1, output: "\(error)")
        }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        return CommandResult(status: process.terminationStatus, output: String(decoding: data, as: UTF8.self))
    }

    public static var isInstalled: Bool { FileManager.default.fileExists(atPath: plistURL.path) }

    public static var isLoaded: Bool { launchctl(["print", serviceTarget]).status == 0 }

    /// Writes the plist and (re)loads it. Returns a launchctl error message on failure.
    public static func install(executablePath: String, environment: [String: String] = [:],
                               arguments: [String] = defaultArguments) throws -> String? {
        try FileManager.default.createDirectory(at: plistURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: logDirectory, withIntermediateDirectories: true)
        let data = try plistData(executablePath: executablePath, environment: environment, arguments: arguments)
        try data.write(to: plistURL, options: .atomic)
        _ = chmod(plistURL.path, 0o644)

        launchctl(["bootout", serviceTarget])          // fine if it wasn't loaded
        launchctl(["enable", serviceTarget])
        var result = launchctl(["bootstrap", domain, plistURL.path])
        if result.status != 0 {
            // A bootout can take a moment to finish; try once more.
            Thread.sleep(forTimeInterval: 1.0)
            result = launchctl(["bootstrap", domain, plistURL.path])
        }
        guard result.status == 0 else {
            return result.output.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        launchctl(["kickstart", serviceTarget])
        return nil
    }

    /// Unloads and deletes the plist. Data in Application Support is kept.
    public static func uninstall() throws {
        launchctl(["bootout", serviceTarget])
        if isInstalled { try FileManager.default.removeItem(at: plistURL) }
    }

    /// Restarts the running agent (after a config change that needs it, such as the port).
    @discardableResult
    public static func restart() -> Bool {
        guard isInstalled else { return false }
        return launchctl(["kickstart", "-k", serviceTarget]).status == 0
    }
}
