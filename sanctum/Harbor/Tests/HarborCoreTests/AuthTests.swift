import XCTest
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

    func testBearerParsing() {
        XCTAssertEqual(TokenAuth.bearerToken(from: "Bearer abc"), "abc")
        XCTAssertEqual(TokenAuth.bearerToken(from: "bearer   abc "), "abc")
        XCTAssertNil(TokenAuth.bearerToken(from: "Basic abc"))
        XCTAssertNil(TokenAuth.bearerToken(from: "Bearer"))
        XCTAssertNil(TokenAuth.bearerToken(from: nil))
    }

    func testVerify() {
        let token = PairingToken.generate()
        XCTAssertTrue(TokenAuth.verify(authorizationHeader: "Bearer \(token)", expected: token))
        XCTAssertFalse(TokenAuth.verify(authorizationHeader: "Bearer \(token)x", expected: token))
        XCTAssertFalse(TokenAuth.verify(authorizationHeader: "Bearer \(token.dropLast())", expected: token))
        XCTAssertFalse(TokenAuth.verify(authorizationHeader: nil, expected: token))
        XCTAssertFalse(TokenAuth.verify(authorizationHeader: "Bearer \(token)", expected: nil))
        XCTAssertFalse(TokenAuth.verify(authorizationHeader: "Bearer ", expected: ""))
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
