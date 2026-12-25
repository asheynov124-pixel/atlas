import Foundation

/// Header fields in arrival order with case-insensitive lookup.
public struct HTTPHeaders: Equatable, Sendable {
    public struct Field: Equatable, Sendable {
        public var name: String
        public var value: String
        public init(_ name: String, _ value: String) {
            self.name = name
            self.value = value
        }
    }

    public private(set) var fields: [Field]

    public init(_ fields: [Field] = []) {
        self.fields = fields
    }

    public subscript(name: String) -> String? {
        let key = name.lowercased()
        return fields.first { $0.name.lowercased() == key }?.value
    }

    public func values(_ name: String) -> [String] {
        let key = name.lowercased()
        return fields.filter { $0.name.lowercased() == key }.map(\.value)
    }

    public mutating func add(_ name: String, _ value: String) {
        fields.append(Field(name, value))
    }

    public mutating func set(_ name: String, _ value: String) {
        let key = name.lowercased()
        fields.removeAll { $0.name.lowercased() == key }
        fields.append(Field(name, value))
    }

    public func contains(_ name: String) -> Bool { self[name] != nil }
}

/// A parsed request line plus headers.
public struct HTTPRequestHead: Equatable, Sendable {
    public var method: String
    /// The raw request target, e.g. `/v1/vaults/…/files/blobs%2Fab%2Fx.snc?x=1`.
    public var target: String
    /// "HTTP/1.1" or "HTTP/1.0".
    public var version: String
    public var headers: HTTPHeaders
    /// Validated `Content-Length`, nil when absent.
    public var contentLength: Int64?

    public init(method: String, target: String, version: String = "HTTP/1.1",
                headers: HTTPHeaders = HTTPHeaders(), contentLength: Int64? = nil) {
        self.method = method
        self.target = target
        self.version = version
        self.headers = headers
        self.contentLength = contentLength
    }

    /// The target without its query string (still percent-encoded).
    public var path: String {
        if let index = target.firstIndex(where: { $0 == "?" || $0 == "#" }) {
            return String(target[..<index])
        }
        return target
    }

    private func connectionTokens() -> [String] {
        headers.values("Connection")
            .flatMap { $0.split(separator: ",") }
            .map { $0.trimmingCharacters(in: .whitespaces).lowercased() }
    }

    /// HTTP/1.1 keeps the connection unless told `close`; HTTP/1.0 only with `keep-alive`.
    public var keepAlive: Bool {
        let tokens = connectionTokens()
        if version == "HTTP/1.0" { return tokens.contains("keep-alive") }
        return !tokens.contains("close")
    }

    public var expectsContinue: Bool {
        headers["Expect"]?.lowercased() == "100-continue"
    }
}

public enum HTTPParseError: Error, Equatable, Sendable {
    case headerTooLarge
    case malformedRequestLine
    case malformedHeader
    case unsupportedVersion
    case invalidContentLength
    case transferEncodingUnsupported

    /// The status Harbor answers with (then closes the connection).
    public var status: Int {
        switch self {
        case .headerTooLarge: return 431
        case .malformedRequestLine, .malformedHeader, .invalidContentLength: return 400
        case .unsupportedVersion: return 505
        case .transferEncodingUnsupported: return 501
        }
    }

    public var message: String {
        switch self {
        case .headerTooLarge: return "Request headers are larger than 16 KB"
        case .malformedRequestLine: return "Malformed request line"
        case .malformedHeader: return "Malformed header"
        case .unsupportedVersion: return "Only HTTP/1.1 and HTTP/1.0 are supported"
        case .invalidContentLength: return "Invalid Content-Length"
        case .transferEncodingUnsupported: return "Transfer-Encoding isn't supported; send Content-Length"
        }
    }
}

public enum HTTPRequestParser {
    public static let maxHeaderBytes = 16 * 1024
    /// Empty lines allowed before a request line, in bytes. They count towards no other limit.
    static let maxLeadingBlankBytes = 16

    /// Parses one request head from the front of `buffer`.
    /// - Returns: the head and the number of bytes it used (including the blank line), or nil when
    ///   more bytes are needed.
    public static func parseHead(_ buffer: [UInt8], maxHeaderBytes: Int = maxHeaderBytes) throws -> (head: HTTPRequestHead, consumed: Int)? {
        // RFC 9112 §2.2: ignore empty lines before the request line.
        var start = 0
        while start + 1 < buffer.count, buffer[start] == 13, buffer[start + 1] == 10 { start += 2 }
        if start < buffer.count, buffer[start] == 10 { start += 1 }
        guard start <= maxLeadingBlankBytes else { throw HTTPParseError.headerTooLarge }

        let searchLimit = min(buffer.count, start + maxHeaderBytes)
        var end = -1
        var index = start
        while index + 3 < searchLimit {
            if buffer[index] == 13, buffer[index + 1] == 10, buffer[index + 2] == 13, buffer[index + 3] == 10 {
                end = index
                break
            }
            index += 1
        }
        if end < 0 {
            if buffer.count - start >= maxHeaderBytes { throw HTTPParseError.headerTooLarge }
            return nil
        }

        guard let text = String(bytes: buffer[start..<end], encoding: .utf8) else {
            throw HTTPParseError.malformedHeader
        }
        var lines = text.components(separatedBy: "\r\n")
        guard !lines.isEmpty else { throw HTTPParseError.malformedRequestLine }
        let requestLine = lines.removeFirst()

        let parts = requestLine.split(separator: " ", omittingEmptySubsequences: false)
        guard parts.count == 3 else { throw HTTPParseError.malformedRequestLine }
        let method = String(parts[0]), target = String(parts[1]), version = String(parts[2])
        guard !method.isEmpty, method.utf8.allSatisfy({ $0 >= UInt8(ascii: "A") && $0 <= UInt8(ascii: "Z") }) else {
            throw HTTPParseError.malformedRequestLine
        }
        guard target.hasPrefix("/"), !target.contains(where: { $0.isWhitespace }) else {
            throw HTTPParseError.malformedRequestLine
        }
        guard version == "HTTP/1.1" || version == "HTTP/1.0" else {
            if version.hasPrefix("HTTP/") { throw HTTPParseError.unsupportedVersion }
            throw HTTPParseError.malformedRequestLine
        }

        var headers = HTTPHeaders()
        for line in lines {
            guard let first = line.first, first != " ", first != "\t" else {
                throw HTTPParseError.malformedHeader   // obsolete line folding or an empty line
            }
            guard let colon = line.firstIndex(of: ":") else { throw HTTPParseError.malformedHeader }
            let name = String(line[..<colon])
            guard !name.isEmpty, name.utf8.allSatisfy(isTokenChar) else { throw HTTPParseError.malformedHeader }
            let value = line[line.index(after: colon)...].trimmingCharacters(in: CharacterSet(charactersIn: " \t"))
            headers.add(name, value)
        }

        if !headers.values("Transfer-Encoding").isEmpty { throw HTTPParseError.transferEncodingUnsupported }

        var contentLength: Int64?
        for raw in headers.values("Content-Length") {
            // A list like "5, 5" is allowed by RFC 9110 when every member matches.
            for member in raw.split(separator: ",", omittingEmptySubsequences: false) {
                let digits = member.trimmingCharacters(in: .whitespaces)
                guard !digits.isEmpty, digits.utf8.count <= 18,
                      digits.utf8.allSatisfy({ $0 >= UInt8(ascii: "0") && $0 <= UInt8(ascii: "9") }),
                      let value = Int64(digits) else { throw HTTPParseError.invalidContentLength }
                if let existing = contentLength, existing != value { throw HTTPParseError.invalidContentLength }
                contentLength = value
            }
        }

        let head = HTTPRequestHead(method: method, target: target, version: version,
                                   headers: headers, contentLength: contentLength)
        return (head, end + 4)
    }

    private static func isTokenChar(_ c: UInt8) -> Bool {
        switch c {
        case UInt8(ascii: "A")...UInt8(ascii: "Z"), UInt8(ascii: "a")...UInt8(ascii: "z"),
             UInt8(ascii: "0")...UInt8(ascii: "9"):
            return true
        default:
            return Array("!#$%&'*+-.^_`|~".utf8).contains(c)
        }
    }
}

/// A response Harbor sends. File bodies are streamed from disk.
public struct HTTPResponse: Sendable {
    public enum Body: Sendable {
        case empty
        case data(Data)
        case file(URL, length: Int64)
    }

    public var status: Int
    public var headers: HTTPHeaders
    public var body: Body

    public init(status: Int, headers: HTTPHeaders = HTTPHeaders(), body: Body = .empty) {
        self.status = status
        self.headers = headers
        self.body = body
    }

    public var bodyLength: Int64 {
        switch body {
        case .empty: return 0
        case .data(let data): return Int64(data.count)
        case .file(_, let length): return length
        }
    }

    public static func json<T: Encodable>(_ value: T, status: Int = 200) -> HTTPResponse {
        guard let data = try? HarborJSON.encoder().encode(value) else {
            return .error(500, "Couldn't encode the response")
        }
        var headers = HTTPHeaders()
        headers.add("Content-Type", "application/json; charset=utf-8")
        return HTTPResponse(status: status, headers: headers, body: .data(data))
    }

    public static func error(_ status: Int, _ message: String) -> HTTPResponse {
        struct ErrorBody: Encodable { var error: String }
        return .json(ErrorBody(error: message), status: status)
    }

    public static func noContent() -> HTTPResponse {
        HTTPResponse(status: 204)
    }

    public static func file(_ url: URL, length: Int64, sha256: String? = nil) -> HTTPResponse {
        var headers = HTTPHeaders()
        headers.add("Content-Type", "application/octet-stream")
        if let sha256 { headers.add("X-Sanctum-SHA256", sha256) }
        return HTTPResponse(status: 200, headers: headers, body: .file(url, length: length))
    }

    /// Status line + headers + blank line. Adds `Content-Length`, `Connection` and `Date`.
    public func serializedHead(keepAlive: Bool, date: Date = Date()) -> Data {
        var text = "HTTP/1.1 \(status) \(HTTPResponse.reasonPhrase(status))\r\n"
        var fields = headers
        if status != 204 && status != 304 && !(100..<200).contains(status) {
            fields.set("Content-Length", String(bodyLength))
        }
        fields.set("Connection", keepAlive ? "keep-alive" : "close")
        if !fields.contains("Date") { fields.set("Date", HTTPResponse.httpDate(date)) }
        fields.set("Server", "Harbor/\(Harbor.version)")
        for field in fields.fields {
            text += "\(field.name): \(field.value)\r\n"
        }
        text += "\r\n"
        return Data(text.utf8)
    }

    static func httpDate(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: "GMT")
        formatter.dateFormat = "EEE, dd MMM yyyy HH:mm:ss 'GMT'"
        return formatter.string(from: date)
    }

    public static func reasonPhrase(_ status: Int) -> String {
        switch status {
        case 100: return "Continue"
        case 200: return "OK"
        case 201: return "Created"
        case 204: return "No Content"
        case 400: return "Bad Request"
        case 401: return "Unauthorized"
        case 403: return "Forbidden"
        case 404: return "Not Found"
        case 405: return "Method Not Allowed"
        case 408: return "Request Timeout"
        case 409: return "Conflict"
        case 411: return "Length Required"
        case 413: return "Content Too Large"
        case 422: return "Unprocessable Content"
        case 429: return "Too Many Requests"
        case 431: return "Request Header Fields Too Large"
        case 500: return "Internal Server Error"
        case 501: return "Not Implemented"
        case 503: return "Service Unavailable"
        case 505: return "HTTP Version Not Supported"
        case 507: return "Insufficient Storage"
        default: return "Status"
        }
    }
}
