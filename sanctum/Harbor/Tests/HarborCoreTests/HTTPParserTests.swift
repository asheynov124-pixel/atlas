import XCTest
@testable import HarborCore

final class HTTPParserTests: XCTestCase {
    func parse(_ text: String) throws -> (head: HTTPRequestHead, consumed: Int)? {
        try HTTPRequestParser.parseHead(Array(text.utf8))
    }

    func testParsesAPut() throws {
        let text = "PUT /v1/vaults/x/files/keys.json?a=1 HTTP/1.1\r\nHost: mac\r\nAuthorization: Bearer abc\r\n"
            + "X-Sanctum-SHA256:  ff00 \r\nContent-Length: 12\r\n\r\nbody follows"
        let result = try XCTUnwrap(try parse(text))
        XCTAssertEqual(result.head.method, "PUT")
        XCTAssertEqual(result.head.target, "/v1/vaults/x/files/keys.json?a=1")
        XCTAssertEqual(result.head.path, "/v1/vaults/x/files/keys.json")
        XCTAssertEqual(result.head.version, "HTTP/1.1")
        XCTAssertEqual(result.head.headers["authorization"], "Bearer abc")
        XCTAssertEqual(result.head.headers["x-sanctum-sha256"], "ff00")
        XCTAssertEqual(result.head.contentLength, 12)
        XCTAssertEqual(result.consumed, text.utf8.count - "body follows".utf8.count)
        XCTAssertTrue(result.head.keepAlive)
    }

    func testNeedsMoreBytes() throws {
        XCTAssertNil(try parse("GET /v1/hello HTTP/1.1\r\nHost: x\r\n"))
        XCTAssertNil(try parse(""))
    }

    func testSkipsLeadingBlankLines() throws {
        let result = try XCTUnwrap(try parse("\r\n\r\nGET /v1/hello HTTP/1.1\r\n\r\n"))
        XCTAssertEqual(result.head.method, "GET")
        XCTAssertEqual(result.consumed, 4 + "GET /v1/hello HTTP/1.1\r\n\r\n".utf8.count)
    }

    func testBlankLinesBeforeARequestAreLimited() {
        for blanks in [20, 20_000] {
            let only = Array(String(repeating: "\r\n", count: blanks / 2).utf8)
            XCTAssertThrowsError(try HTTPRequestParser.parseHead(only)) {
                XCTAssertEqual($0 as? HTTPParseError, .headerTooLarge)
            }
            let followed = only + Array("GET /v1/hello HTTP/1.1\r\n\r\n".utf8)
            XCTAssertThrowsError(try HTTPRequestParser.parseHead(followed)) {
                XCTAssertEqual($0 as? HTTPParseError, .headerTooLarge)
            }
        }
    }

    func testPipelinedRequests() throws {
        let one = "GET /v1/hello HTTP/1.1\r\n\r\n"
        let two = "DELETE /v1/jobs/x HTTP/1.1\r\nConnection: close\r\n\r\n"
        var buffer = Array((one + two).utf8)
        let first = try XCTUnwrap(try HTTPRequestParser.parseHead(buffer))
        XCTAssertEqual(first.head.method, "GET")
        buffer.removeFirst(first.consumed)
        let second = try XCTUnwrap(try HTTPRequestParser.parseHead(buffer))
        XCTAssertEqual(second.head.method, "DELETE")
        XCTAssertFalse(second.head.keepAlive)
        XCTAssertEqual(second.consumed, buffer.count)
    }

    func testKeepAliveRules() throws {
        XCTAssertFalse(try XCTUnwrap(try parse("GET / HTTP/1.0\r\n\r\n")).head.keepAlive)
        XCTAssertTrue(try XCTUnwrap(try parse("GET / HTTP/1.0\r\nConnection: Keep-Alive\r\n\r\n")).head.keepAlive)
        XCTAssertFalse(try XCTUnwrap(try parse("GET / HTTP/1.1\r\nConnection: foo, close\r\n\r\n")).head.keepAlive)
        XCTAssertTrue(try XCTUnwrap(try parse("PUT / HTTP/1.1\r\nExpect: 100-continue\r\n\r\n")).head.expectsContinue)
    }

    func testRejectsMalformedRequests() {
        let cases: [(String, HTTPParseError)] = [
            ("GET /v1/hello\r\n\r\n", .malformedRequestLine),
            ("GET  /v1/hello HTTP/1.1\r\n\r\n", .malformedRequestLine),
            ("get /v1/hello HTTP/1.1\r\n\r\n", .malformedRequestLine),
            ("GET v1/hello HTTP/1.1\r\n\r\n", .malformedRequestLine),
            ("GET http://x/v1/hello HTTP/1.1\r\n\r\n", .malformedRequestLine),
            ("GET /v1/hello HTTP/2.0\r\n\r\n", .unsupportedVersion),
            ("GET /v1/hello FOO/1.1\r\n\r\n", .malformedRequestLine),
            ("GET / HTTP/1.1\r\nNoColon\r\n\r\n", .malformedHeader),
            ("GET / HTTP/1.1\r\nBad Name: x\r\n\r\n", .malformedHeader),
            ("GET / HTTP/1.1\r\nA: b\r\n folded\r\n\r\n", .malformedHeader),
            ("GET / HTTP/1.1\r\n: empty\r\n\r\n", .malformedHeader),
            ("PUT / HTTP/1.1\r\nContent-Length: -1\r\n\r\n", .invalidContentLength),
            ("PUT / HTTP/1.1\r\nContent-Length: 1e3\r\n\r\n", .invalidContentLength),
            ("PUT / HTTP/1.1\r\nContent-Length: \r\n\r\n", .invalidContentLength),
            ("PUT / HTTP/1.1\r\nContent-Length: 5\r\nContent-Length: 6\r\n\r\n", .invalidContentLength),
            ("PUT / HTTP/1.1\r\nContent-Length: 5, 6\r\n\r\n", .invalidContentLength),
            ("PUT / HTTP/1.1\r\nContent-Length: 99999999999999999999\r\n\r\n", .invalidContentLength),
            ("PUT / HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n", .transferEncodingUnsupported),
        ]
        for (text, expected) in cases {
            XCTAssertThrowsError(try parse(text), text.debugDescription) { error in
                XCTAssertEqual(error as? HTTPParseError, expected, text.debugDescription)
            }
        }
    }

    func testRepeatedEqualContentLengthIsFine() throws {
        XCTAssertEqual(try XCTUnwrap(try parse("PUT / HTTP/1.1\r\nContent-Length: 5\r\nContent-Length: 5, 5\r\n\r\n")).head.contentLength, 5)
    }

    func testHeaderSizeLimit() {
        let big = "GET / HTTP/1.1\r\nX-Big: " + String(repeating: "a", count: 17_000)
        XCTAssertThrowsError(try parse(big)) { XCTAssertEqual($0 as? HTTPParseError, .headerTooLarge) }
        XCTAssertThrowsError(try parse(big + "\r\n\r\n")) { XCTAssertEqual($0 as? HTTPParseError, .headerTooLarge) }
        // Just under the limit is fine.
        let fits = "GET / HTTP/1.1\r\nX-Big: " + String(repeating: "a", count: 16_000) + "\r\n\r\n"
        XCTAssertNoThrow(try parse(fits))
        XCTAssertEqual(HTTPParseError.headerTooLarge.status, 431)
    }

    func testRejectsInvalidUTF8() {
        var bytes = Array("GET / HTTP/1.1\r\nX: ".utf8)
        bytes += [0xFF, 0xFE]
        bytes += Array("\r\n\r\n".utf8)
        XCTAssertThrowsError(try HTTPRequestParser.parseHead(bytes)) { XCTAssertEqual($0 as? HTTPParseError, .malformedHeader) }
    }

    // MARK: Responses

    func testSerializesJSONResponses() throws {
        let response = HTTPResponse.json(["ok": true])
        let head = String(decoding: response.serializedHead(keepAlive: true, date: Date(timeIntervalSince1970: 0)), as: UTF8.self)
        XCTAssertTrue(head.hasPrefix("HTTP/1.1 200 OK\r\n"))
        XCTAssertTrue(head.contains("Content-Type: application/json; charset=utf-8\r\n"))
        XCTAssertTrue(head.contains("Content-Length: \(response.bodyLength)\r\n"))
        XCTAssertTrue(head.contains("Connection: keep-alive\r\n"))
        XCTAssertTrue(head.contains("Date: Thu, 01 Jan 1970 00:00:00 GMT\r\n"))
        XCTAssertTrue(head.hasSuffix("\r\n\r\n"))
    }

    func testNoContentHasNoLength() {
        let head = String(decoding: HTTPResponse.noContent().serializedHead(keepAlive: false), as: UTF8.self)
        XCTAssertTrue(head.hasPrefix("HTTP/1.1 204 No Content\r\n"))
        XCTAssertFalse(head.contains("Content-Length"))
        XCTAssertTrue(head.contains("Connection: close\r\n"))
    }

    func testErrorBodyAndFileHeaders() throws {
        let error = HTTPResponse.error(422, "Hash mismatch")
        guard case .data(let data) = error.body else { return XCTFail() }
        XCTAssertEqual(try JSONSerialization.jsonObject(with: data) as? [String: String], ["error": "Hash mismatch"])
        let head = String(decoding: error.serializedHead(keepAlive: true), as: UTF8.self)
        XCTAssertTrue(head.hasPrefix("HTTP/1.1 422 Unprocessable Content\r\n"))

        let file = HTTPResponse.file(URL(fileURLWithPath: "/x"), length: 99, sha256: "abc")
        let fileHead = String(decoding: file.serializedHead(keepAlive: true), as: UTF8.self)
        XCTAssertTrue(fileHead.contains("Content-Length: 99\r\n"))
        XCTAssertTrue(fileHead.contains("X-Sanctum-SHA256: abc\r\n"))
    }

    func testHeadersAreCaseInsensitive() {
        var headers = HTTPHeaders()
        headers.add("Content-Type", "a")
        headers.set("content-type", "b")
        XCTAssertEqual(headers["CONTENT-TYPE"], "b")
        XCTAssertEqual(headers.values("Content-Type"), ["b"])
    }
}
