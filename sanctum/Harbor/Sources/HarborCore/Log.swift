import Foundation

/// Harbor's log: one line per event on stderr (launchd sends it to ~/Library/Logs/Harbor/harbor.log).
/// Requests are logged as method, path template, status and duration only: never tokens, bodies,
/// file names, ids or prompts.
public enum HarborLog {
    private static let lock = NSLock()
    public static var isEnabled = true

    public static func info(_ message: String) {
        guard isEnabled else { return }
        let line = "\(HarborJSON.isoString(Date())) harbor: \(message)\n"
        lock.lock()
        FileHandle.standardError.write(Data(line.utf8))
        lock.unlock()
    }

    public static func request(method: String, template: String, status: Int, milliseconds: Int) {
        info("\(method) \(template) \(status) \(milliseconds)ms")
    }
}
