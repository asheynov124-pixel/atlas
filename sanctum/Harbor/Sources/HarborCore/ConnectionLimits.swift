import Foundation

/// How many connections the server keeps open at once.
enum ConnectionLimits {
    /// Whether to take one more connection from `peer`, given the peers of the connections already open.
    /// The share per peer is below the total, so one device can never use up every slot.
    static func allows(peer: String, openPeers: [String], total: Int, perPeer: Int) -> Bool {
        openPeers.count < total && openPeers.filter { $0 == peer }.count < perPeer
    }
}

/// Decides when a connection has kept Harbor waiting too long. Times are uptime in seconds.
struct ConnectionClock {
    /// Longest silence, whatever the connection is doing.
    static let idleTimeout: Double = 30
    /// Longest time for one whole request head, however steadily its bytes arrive. Bodies have no such
    /// limit: they're signed, and a large upload can take hours.
    static let headTimeout: Double = 30

    private var lastActivity: Double
    /// When the request head being received began, or nil while none is.
    private var headStarted: Double?

    /// The first head is due from the moment the connection opens.
    init(now: Double) {
        lastActivity = now
        headStarted = now
    }

    mutating func received(awaitingHead: Bool, now: Double) {
        lastActivity = now
        if awaitingHead && headStarted == nil { headStarted = now }
    }

    mutating func sent(now: Double) {
        lastActivity = now
    }

    mutating func headFinished() {
        headStarted = nil
    }

    /// The response is out and the connection stays open. The next head is due from its first byte.
    mutating func awaitNextHead(hasBytes: Bool, now: Double) {
        lastActivity = now
        headStarted = hasBytes ? now : nil
    }

    func isExpired(now: Double) -> Bool {
        if now - lastActivity > ConnectionClock.idleTimeout { return true }
        if let headStarted { return now - headStarted > ConnectionClock.headTimeout }
        return false
    }
}

/// Lets a log line through at most once per `interval` seconds, so refused connections can't fill the disk.
struct LogLimiter {
    let interval: Double
    private var last: Double?

    init(interval: Double) {
        self.interval = interval
    }

    mutating func allows(now: Double) -> Bool {
        if let last, now - last < interval { return false }
        last = now
        return true
    }
}
