import XCTest
import CryptoKit
@testable import HarborCore

final class AuthTests: XCTestCase {
    func testTokenShape() {
        let token = PairingToken.generate()
        XCTAssertEqual(token.count, 43)
        XCTAssertTrue(PairingToken.isWellFormed(token))
        XCTAssertEqual(Base64URL.decode(token)?.count, 32)
        XCTAssertFalse(token.contains("="))
        XCTAssertFalse(token.contains("+"))
        XCTAssertFalse(token.contains("/"))
        XCTAssertNotEqual(token, PairingToken.generate())
        XCTAssertEqual(PairingToken.fingerprint(token).count, 8)
        XCTAssertFalse(PairingToken.isWellFormed("short"))
    }

    func testConstantTimeEquals() {
        XCTAssertTrue(ConstantTime.equals(Array("abc".utf8), Array("abc".utf8)))
        XCTAssertFalse(ConstantTime.equals(Array("abc".utf8), Array("abd".utf8)))
        XCTAssertFalse(ConstantTime.equals(Array("abc".utf8), Array("abcd".utf8)))
        XCTAssertTrue(ConstantTime.equals([UInt8](), [UInt8]()))
    }

    // MARK: Request signatures

    static let vectorToken = "q8Jz1v0kT3m9Lw2xYb7cRd4eFg6hNs5u"

    /// The same vectors are in SanctumTests (HarborSigningTests), so both sides agree byte for byte.
    func testSignatureKnownAnswers() {
        XCTAssertEqual(RequestSignature.canonicalString(method: "get", path: "/v1/hello", date: "1700000000",
                                                        bodySHA256: RequestSignature.emptyBodySHA256),
                       "GET\n/v1/hello\n1700000000\n" + RequestSignature.emptyBodySHA256)
        XCTAssertEqual(RequestSignature.signature(token: Self.vectorToken, method: "GET", path: "/v1/hello",
                                                  date: "1700000000", bodySHA256: RequestSignature.emptyBodySHA256),
                       "100f90b60065123a5e2bb821ea76bf62f27506b605263f5b4efbf5fbd4ad733b")
        XCTAssertEqual(RequestSignature.signature(
            token: Self.vectorToken, method: "PUT",
            path: "/v1/vaults/3f2504e0-4f89-41d3-9a0c-0305e82c3301/files/blobs%2Fab%2Fx.snc",
            date: "1700000000", bodySHA256: "2CF24DBA5FB0A30E26E83B2AC5B9E29E1B161E5C1FA7425E73043362938B9824"),
            "304b9bed2f810e939ab44e175b080b8f9b87d2aab5e6a24bd636f7d936d7d93e")
        XCTAssertEqual(Hex.encode(SHA256.hash(data: Data())), RequestSignature.emptyBodySHA256)
    }

    private func signedHead(_ method: String, _ target: String, token: String, date: Date,
                            bodySHA256: String = RequestSignature.emptyBodySHA256, length: Int64? = nil) -> HTTPRequestHead {
        var headers = HTTPHeaders()
        let path = HTTPRequestHead(method: method, target: target).path
        for (name, value) in RequestSignature.headers(token: token, method: method, path: path,
                                                      bodySHA256: bodySHA256, now: date) {
            headers.add(name, value)
        }
        return HTTPRequestHead(method: method, target: target, headers: headers, contentLength: length)
    }

    func testVerifierAcceptsOnceAndRefusesReplays() {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let verifier = RequestVerifier(clock: { now })
        let token = PairingToken.generate()
        let head = signedHead("GET", "/v1/hello", token: token, date: now)
        XCTAssertEqual(verifier.verify(head, token: token),
                       .success(RequestVerifier.Verified(bodySHA256: RequestSignature.emptyBodySHA256)))
        XCTAssertEqual(verifier.verify(head, token: token), .failure(.replay))
        // A fresh date makes a fresh signature.
        let next = signedHead("GET", "/v1/hello", token: token, date: now.addingTimeInterval(1))
        XCTAssertEqual(verifier.verify(next, token: token).isSuccess, true)
        XCTAssertEqual(verifier.rememberedCount, 2)
    }

    func testVerifierRefusesClockSkew() {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let verifier = RequestVerifier(clock: { now })
        let token = PairingToken.generate()
        for offset in [-121.0, 121, -3600, 86_400] {
            let head = signedHead("GET", "/v1/hello", token: token, date: now.addingTimeInterval(offset))
            XCTAssertEqual(verifier.verify(head, token: token), .failure(.clock), "\(offset)")
        }
        for offset in [-120.0, 0, 119] {
            let head = signedHead("GET", "/v1/hello", token: token, date: now.addingTimeInterval(offset))
            XCTAssertEqual(verifier.verify(head, token: token).isSuccess, true, "\(offset)")
        }
    }

    func testVerifierRefusesTamperedRequests() {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let verifier = RequestVerifier(clock: { now })
        let token = PairingToken.generate()
        let original = signedHead("DELETE", "/v1/vaults/x/files/keys.json", token: token, date: now)

        var otherMethod = original
        otherMethod.method = "GET"
        XCTAssertEqual(verifier.verify(otherMethod, token: token), .failure(.signature))

        var otherPath = original
        otherPath.target = "/v1/vaults/x/files/index.snc"
        XCTAssertEqual(verifier.verify(otherPath, token: token), .failure(.signature))

        var otherBody = original
        otherBody.headers.set(RequestSignature.contentHashHeader, String(repeating: "a", count: 64))
        XCTAssertEqual(verifier.verify(otherBody, token: token), .failure(.signature))

        var otherDate = original
        otherDate.headers.set(RequestSignature.dateHeader, "1700000001")
        XCTAssertEqual(verifier.verify(otherDate, token: token), .failure(.signature))

        XCTAssertEqual(verifier.verify(original, token: PairingToken.generate()), .failure(.signature))
        // The query string isn't signed, and Harbor ignores it.
        var withQuery = original
        withQuery.target += "?x=1"
        XCTAssertEqual(verifier.verify(withQuery, token: token).isSuccess, true)
    }

    func testVerifierNeedsSignatureHeaders() {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let verifier = RequestVerifier(clock: { now })
        let token = PairingToken.generate()
        var bearerOnly = HTTPHeaders()
        bearerOnly.add("Authorization", "Bearer \(token)")
        XCTAssertEqual(verifier.verify(HTTPRequestHead(method: "GET", target: "/v1/hello", headers: bearerOnly), token: token),
                       .failure(.missing))
        XCTAssertEqual(verifier.verify(signedHead("GET", "/v1/hello", token: token, date: now), token: nil),
                       .failure(.unpaired))
        XCTAssertEqual(verifier.verify(signedHead("GET", "/v1/hello", token: token, date: now), token: ""),
                       .failure(.unpaired))

        var badDate = signedHead("GET", "/v1/hello", token: token, date: now)
        badDate.headers.set(RequestSignature.dateHeader, "1.7e9")
        XCTAssertEqual(verifier.verify(badDate, token: token), .failure(.signature))

        // A body needs a declared hash.
        var undeclared = signedHead("POST", "/v1/jobs", token: token, date: now, length: 10)
        undeclared.headers = HTTPHeaders(undeclared.headers.fields.filter { $0.name != RequestSignature.contentHashHeader })
        XCTAssertEqual(verifier.verify(undeclared, token: token), .failure(.signature))

        // Signatures are hex, either case.
        var upper = signedHead("GET", "/v1/hello", token: token, date: now)
        upper.headers.set(RequestSignature.signatureHeader, upper.headers[RequestSignature.signatureHeader]!.uppercased())
        XCTAssertEqual(verifier.verify(upper, token: token).isSuccess, true)
    }

    func testVerifierForgetsOldSignaturesButStaysBounded() {
        var now = Date(timeIntervalSince1970: 1_700_000_000)
        let box = DateBox(now)
        let verifier = RequestVerifier(maxRemembered: 3, clock: { box.value })
        let token = PairingToken.generate()
        for i in 0 ..< 3 {
            let head = signedHead("GET", "/v1/hello", token: token, date: now.addingTimeInterval(Double(i)))
            XCTAssertEqual(verifier.verify(head, token: token).isSuccess, true)
        }
        // Full of pairs still inside the window: refuse rather than forget one.
        let fourth = signedHead("GET", "/v1/hello", token: token, date: now.addingTimeInterval(3))
        XCTAssertEqual(verifier.verify(fourth, token: token), .failure(.replay))
        // Five minutes later the old pairs are gone, and new requests go through.
        now = now.addingTimeInterval(301)
        box.value = now
        XCTAssertEqual(verifier.verify(signedHead("GET", "/v1/hello", token: token, date: now), token: token).isSuccess, true)
        XCTAssertEqual(verifier.rememberedCount, 1)
    }

    func testRateLimiter() {
        let limiter = RateLimiter(threshold: 20, window: 600, delay: 10)
        let start = Date(timeIntervalSince1970: 1_000_000)
        for i in 0..<19 { limiter.recordFailure("100.1.1.1", now: start.addingTimeInterval(Double(i))) }
        XCTAssertFalse(limiter.isThrottled("100.1.1.1", now: start.addingTimeInterval(30)))
        limiter.recordFailure("100.1.1.1", now: start.addingTimeInterval(30))
        XCTAssertTrue(limiter.isThrottled("100.1.1.1", now: start.addingTimeInterval(31)))
        XCTAssertFalse(limiter.isThrottled("100.2.2.2", now: start.addingTimeInterval(31)))
        XCTAssertEqual(limiter.failureCount("100.1.1.1", now: start.addingTimeInterval(31)), 20)
        // Failures older than ten minutes stop counting.
        XCTAssertFalse(limiter.isThrottled("100.1.1.1", now: start.addingTimeInterval(615)))
    }
}

final class DateBox: @unchecked Sendable {
    var value: Date
    init(_ value: Date) { self.value = value }
}

extension Result {
    var isSuccess: Bool {
        if case .success = self { return true }
        return false
    }
}
