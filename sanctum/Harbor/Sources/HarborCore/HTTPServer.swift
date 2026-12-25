import Foundation
import Network

/// A small HTTP/1.1 server on Network.framework: request line + headers (16 KB max), bodies by
/// Content-Length (PUT bodies are streamed to disk), optional keep-alive, 30-second idle timeout, and
/// 30 seconds for each whole request head.
///
/// It listens only on the local addresses it is given (Harbor passes its Tailscale addresses), one
/// listener per address, and drops any connection whose remote address `peerPolicy` doesn't allow.
/// An empty `bindAddresses` listens on every interface; only `harbor serve --allow-lan` asks for that.
public final class HTTPServer: @unchecked Sendable {
    public enum ServerError: Error, CustomStringConvertible {
        case invalidPort
        case invalidBindAddress(String)

        public var description: String {
            switch self {
            case .invalidPort: return "invalid port"
            case .invalidBindAddress(let address): return "\(address) isn't an IP address"
            }
        }
    }

    public let port: UInt16
    public let bindAddresses: [String]
    public let peerPolicy: PeerPolicy
    public var maxConnections = 64
    /// Well above what one phone uses (4 per client, a few clients, plus some left over from a network
    /// change), and well below `maxConnections`, so one device can't shut the others out.
    public var maxConnectionsPerPeer = 24
    private let handler: HTTPRequestHandling
    private let queue = DispatchQueue(label: "app.sanctum.harbor.listener")
    private var listeners: [NWListener] = []
    private var readyCount = 0
    private var reportedOutcome = false
    private var connections: [ObjectIdentifier: HTTPConnection] = [:]
    private var outsiderLog = LogLimiter(interval: 60)
    private var busyLog = LogLimiter(interval: 60)

    public init(port: UInt16, bindAddresses: [String], peerPolicy: PeerPolicy, handler: HTTPRequestHandling) {
        self.port = port
        self.bindAddresses = bindAddresses
        self.peerPolicy = peerPolicy
        self.handler = handler
    }

    /// Starts one listener per bind address. `onReady` runs once every listener is up; `onFailure` runs
    /// once, for the first listener that fails (including later, when its address goes away).
    public func start(onReady: @escaping @Sendable () -> Void, onFailure: @escaping @Sendable (Error) -> Void) throws {
        guard let nwPort = NWEndpoint.Port(rawValue: port) else { throw ServerError.invalidPort }
        var created: [NWListener] = []
        if bindAddresses.isEmpty {
            created.append(try NWListener(using: Self.parameters(), on: nwPort))
        } else {
            for address in bindAddresses {
                let host: NWEndpoint.Host
                if let v4 = IPv4Address(address) {
                    host = .ipv4(v4)
                } else if let v6 = IPv6Address(address) {
                    host = .ipv6(v6)
                } else {
                    throw ServerError.invalidBindAddress(address)
                }
                let parameters = Self.parameters()
                parameters.requiredLocalEndpoint = .hostPort(host: host, port: nwPort)
                created.append(try NWListener(using: parameters))
            }
        }
        let total = created.count
        for listener in created {
            listener.stateUpdateHandler = { [weak self] state in
                guard let self else { return }
                switch state {
                case .ready:
                    self.readyCount += 1
                    if self.readyCount == total, !self.reportedOutcome {
                        self.reportedOutcome = true
                        onReady()
                    }
                case .failed(let error):
                    if !self.reportedOutcome || self.readyCount == total {
                        self.reportedOutcome = true
                        self.readyCount = -1
                        onFailure(error)
                    }
                default:
                    break
                }
            }
            listener.newConnectionHandler = { [weak self] connection in
                self?.accept(connection)
            }
        }
        queue.sync { listeners = created }
        for listener in created { listener.start(queue: queue) }
    }

    private static func parameters() -> NWParameters {
        let parameters = NWParameters.tcp
        parameters.allowLocalEndpointReuse = true
        if let tcp = parameters.defaultProtocolStack.transportProtocol as? NWProtocolTCP.Options {
            tcp.noDelay = true
            tcp.enableKeepalive = true
            tcp.keepaliveIdle = 60
        }
        return parameters
    }

    /// Stops accepting. Idle connections close now; busy ones finish their current response first.
    public func stop() {
        queue.async {
            for listener in self.listeners { listener.cancel() }
            self.listeners = []
            for connection in self.connections.values { connection.drain() }
        }
    }

    public var connectionCount: Int {
        queue.sync { connections.count }
    }

    /// The remote address of a connection as bytes and text, or nil when it isn't an IP endpoint.
    static func remoteAddress(_ endpoint: NWEndpoint) -> (bytes: [UInt8], text: String)? {
        guard case .hostPort(let host, _) = endpoint else { return nil }
        let raw: Data
        switch host {
        case .ipv4(let address): raw = address.rawValue
        case .ipv6(let address): raw = address.rawValue
        default: return nil
        }
        let bytes = IPAddressBytes.normalized(Array(raw))
        guard let text = IPAddressBytes.format(bytes) else { return nil }
        return (bytes, text)
    }

    private func accept(_ connection: NWConnection) {
        guard !listeners.isEmpty else {
            connection.cancel()
            return
        }
        // Second check after binding: never talk to an address outside the tailnet (or LAN with --allow-lan).
        guard let remote = Self.remoteAddress(connection.endpoint), peerPolicy.allows(bytes: remote.bytes) else {
            if outsiderLog.allows(now: HTTPConnection.uptime()) {
                HarborLog.info("Refused a connection from outside the tailnet")
            }
            connection.cancel()
            return
        }
        guard ConnectionLimits.allows(peer: remote.text, openPeers: connections.values.map { $0.peer },
                                      total: maxConnections, perPeer: maxConnectionsPerPeer) else {
            if busyLog.allows(now: HTTPConnection.uptime()) {
                HarborLog.info("Refused a connection: too many are open already")
            }
            connection.cancel()
            return
        }
        let wrapper = HTTPConnection(connection: connection, peer: remote.text, handler: handler) { [weak self] closed in
            guard let self else { return }
            self.queue.async { self.connections[ObjectIdentifier(closed)] = nil }
        }
        connections[ObjectIdentifier(wrapper)] = wrapper
        wrapper.start()
    }
}

/// One TCP connection. All state lives on `queue`.
final class HTTPConnection: @unchecked Sendable {
    private enum State { case awaitingHead, processing, receivingBody, sending, closed }

    static let readSize = 1 << 20
    static let fileChunk = 1 << 20

    private let connection: NWConnection
    private let handler: HTTPRequestHandling
    private let onClose: (HTTPConnection) -> Void
    private let queue = DispatchQueue(label: "app.sanctum.harbor.connection")
    let peer: String

    private var state: State = .awaitingHead
    private var buffer: [UInt8] = []
    private var peerFinished = false
    private var draining = false
    private var timer: DispatchSourceTimer?
    private var clock = ConnectionClock(now: HTTPConnection.uptime())

    // The request in flight.
    private var head: HTTPRequestHead?
    private var template = "-"
    private var startedAt = DispatchTime.now()
    private var keepAlive = true
    private var remainingBody: Int64 = 0
    private var memoryBody = Data()
    private var memoryHandler: (@Sendable (Data) async -> HTTPResponse)?
    private var sink: UploadSink?
    private var sinkHandler: (@Sendable (UploadSink) async -> HTTPResponse)?

    init(connection: NWConnection, peer: String, handler: HTTPRequestHandling, onClose: @escaping (HTTPConnection) -> Void) {
        self.connection = connection
        self.peer = peer
        self.handler = handler
        self.onClose = onClose
    }

    func start() {
        connection.stateUpdateHandler = { [weak self] state in
            switch state {
            case .failed, .cancelled: self?.close()
            default: break
            }
        }
        connection.start(queue: queue)
        queue.async {
            self.startTimer()
            self.receive()
        }
    }

    /// Server is stopping: finish what's in flight, take no new requests.
    func drain() {
        queue.async {
            self.draining = true
            if self.state == .awaitingHead && self.buffer.isEmpty { self.close() }
        }
    }

    // MARK: Reading

    private func receive() {
        guard state != .closed else { return }
        connection.receive(minimumIncompleteLength: 1, maximumLength: HTTPConnection.readSize) { [weak self] data, _, isComplete, error in
            guard let self, self.state != .closed else { return }
            if error != nil {
                self.close()
                return
            }
            if let data, !data.isEmpty {
                self.clock.received(awaitingHead: self.state == .awaitingHead, now: HTTPConnection.uptime())
                self.ingest(data)
            }
            if isComplete { self.peerFinished = true }
            self.advance()
        }
    }

    private func ingest(_ data: Data) {
        if state == .receivingBody && buffer.isEmpty {
            if Int64(data.count) <= remainingBody {
                _ = writeBody(data)
            } else {
                let take = Int(remainingBody)
                if writeBody(data.prefix(take)) {
                    buffer.append(contentsOf: data.dropFirst(take))
                }
            }
        } else {
            buffer.append(contentsOf: data)
        }
    }

    private func advance() {
        switch state {
        case .awaitingHead:
            parseHead()
        case .receivingBody:
            if remainingBody > 0, !buffer.isEmpty {
                let take = Int(min(Int64(buffer.count), remainingBody))
                let chunk = Data(buffer[0..<take])
                buffer.removeFirst(take)
                guard writeBody(chunk) else { return }
            }
            if state != .receivingBody { return }      // a write failed and we answered
            if remainingBody == 0 {
                finishBody()
            } else if peerFinished {
                close()
            } else {
                receive()
            }
        case .processing, .sending, .closed:
            break
        }
    }

    private func parseHead() {
        if buffer.isEmpty && (draining || peerFinished) {
            close()
            return
        }
        do {
            guard let result = try HTTPRequestParser.parseHead(buffer) else {
                if peerFinished { close() } else { receive() }
                return
            }
            buffer.removeFirst(result.consumed)
            begin(result.head)
        } catch let error as HTTPParseError {
            clock.headFinished()
            template = "-"
            startedAt = .now()
            head = nil
            keepAlive = false
            send(.error(error.status, error.message))
        } catch {
            close()
        }
    }

    private func begin(_ parsed: HTTPRequestHead) {
        state = .processing
        clock.headFinished()
        head = parsed
        template = "-"
        startedAt = .now()
        keepAlive = parsed.keepAlive && !draining
        let handler = self.handler
        let peer = self.peer
        Task {
            let plan = await handler.plan(for: parsed, peer: peer)
            self.queue.async { self.apply(plan) }
        }
    }

    private func apply(_ plan: RequestPlan) {
        guard state == .processing, let head else {
            if case .stream(let sink, _) = plan.action { sink.discard() }
            return
        }
        template = plan.template
        let length = head.contentLength ?? 0
        switch plan.action {
        case .respond(let response):
            if length > 0 { keepAlive = false }   // the body stays unread
            send(response)
        case .collect(let limit, let handler):
            guard length <= Int64(limit) else {
                keepAlive = false
                send(.error(413, "The request body is too large"))
                return
            }
            memoryBody = Data()
            memoryBody.reserveCapacity(Int(length))
            memoryHandler = handler
            startBody(length: length, expectsContinue: head.expectsContinue)
        case .stream(let sink, let handler):
            self.sink = sink
            sinkHandler = handler
            startBody(length: length, expectsContinue: head.expectsContinue)
        }
    }

    private func startBody(length: Int64, expectsContinue: Bool) {
        remainingBody = length
        state = .receivingBody
        if expectsContinue && length > 0 && buffer.isEmpty {
            connection.send(content: Data("HTTP/1.1 100 Continue\r\n\r\n".utf8), completion: .contentProcessed { _ in })
        }
        advance()
    }

    /// Returns false (and answers) if the body couldn't be stored.
    private func writeBody(_ chunk: Data) -> Bool {
        remainingBody -= Int64(chunk.count)
        if let sink {
            do {
                try sink.write(chunk)
            } catch {
                sink.discard()
                self.sink = nil
                sinkHandler = nil
                keepAlive = false
                send(.error(507, "Harbor couldn't write the upload (is the disk full?)"))
                return false
            }
        } else {
            memoryBody.append(chunk)
        }
        return true
    }

    private func finishBody() {
        state = .processing
        if let sink, let handler = sinkHandler {
            self.sink = nil
            sinkHandler = nil
            Task {
                let response = await handler(sink)
                self.queue.async { self.send(response) }
            }
        } else if let handler = memoryHandler {
            let body = memoryBody
            memoryBody = Data()
            memoryHandler = nil
            Task {
                let response = await handler(body)
                self.queue.async { self.send(response) }
            }
        } else {
            send(.error(500, "No handler for the request body"))
        }
    }

    // MARK: Writing

    private func send(_ response: HTTPResponse) {
        guard state != .closed else { return }
        state = .sending
        let keep = keepAlive && !draining && !peerFinished
        keepAlive = keep
        let headData = response.serializedHead(keepAlive: keep)
        switch response.body {
        case .empty:
            write(headData) { self.finishResponse(status: response.status) }
        case .data(let data):
            var combined = headData
            combined.append(data)
            write(combined) { self.finishResponse(status: response.status) }
        case .file(let url, let length):
            guard let handle = try? FileHandle(forReadingFrom: url) else {
                close()
                return
            }
            write(headData) { self.streamFile(handle, remaining: length, status: response.status) }
        }
    }

    private func streamFile(_ handle: FileHandle, remaining: Int64, status: Int) {
        if remaining <= 0 {
            try? handle.close()
            finishResponse(status: status)
            return
        }
        let want = Int(min(Int64(HTTPConnection.fileChunk), remaining))
        guard let chunk = try? handle.read(upToCount: want), !chunk.isEmpty else {
            // The file shrank under us: the declared length can't be honoured.
            try? handle.close()
            close()
            return
        }
        write(chunk) { self.streamFile(handle, remaining: remaining - Int64(chunk.count), status: status) }
    }

    private func write(_ data: Data, then next: @escaping () -> Void) {
        connection.send(content: data, completion: .contentProcessed { [weak self] error in
            guard let self, self.state != .closed else { return }
            if error != nil {
                self.close()
                return
            }
            self.clock.sent(now: HTTPConnection.uptime())
            next()
        })
    }

    private func finishResponse(status: Int) {
        let elapsed = Int((DispatchTime.now().uptimeNanoseconds - startedAt.uptimeNanoseconds) / 1_000_000)
        HarborLog.request(method: head?.method ?? "-", template: template, status: status, milliseconds: elapsed)
        head = nil
        if keepAlive && !draining && !peerFinished {
            state = .awaitingHead
            clock.awaitNextHead(hasBytes: !buffer.isEmpty, now: HTTPConnection.uptime())
            advance()
        } else {
            close()
        }
    }

    // MARK: Lifetime

    private func startTimer() {
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + 5, repeating: 5)
        timer.setEventHandler { [weak self] in self?.checkIdle() }
        timer.resume()
        self.timer = timer
    }

    private func checkIdle() {
        guard state != .processing, state != .closed else { return }
        if clock.isExpired(now: HTTPConnection.uptime()) { close() }
    }

    static func uptime() -> Double {
        Double(DispatchTime.now().uptimeNanoseconds) / 1e9
    }

    private func close() {
        guard state != .closed else { return }
        state = .closed
        timer?.cancel()
        timer = nil
        sink?.discard()
        sink = nil
        sinkHandler = nil
        memoryHandler = nil
        memoryBody = Data()
        buffer = []
        connection.cancel()
        onClose(self)
    }
}
