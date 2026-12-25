import XCTest
@testable import HarborCore

final class ConnectionLimitsTests: XCTestCase {
    func testOnePeerCantTakeEveryConnection() {
        func allows(_ peer: String, _ open: [String]) -> Bool {
            ConnectionLimits.allows(peer: peer, openPeers: open, total: 64, perPeer: 24)
        }
        let greedy = Array(repeating: "100.64.0.5", count: 24)
        XCTAssertTrue(allows("100.64.0.5", Array(greedy.dropLast())))
        XCTAssertFalse(allows("100.64.0.5", greedy))
        XCTAssertTrue(allows("100.64.0.9", greedy))
        XCTAssertFalse(allows("100.64.0.9", (0..<64).map { "100.64.1.\($0)" }))
    }

    func testARequestHeadHasADeadlineHoweverSteadilyItArrives() {
        var clock = ConnectionClock(now: 100)
        for second in stride(from: 110.0, through: 130.0, by: 10) {
            clock.received(awaitingHead: true, now: second)
            XCTAssertFalse(clock.isExpired(now: second))
        }
        XCTAssertTrue(clock.isExpired(now: 131))
    }

    func testBodiesAndResponsesHaveNoDeadlineWhileBytesMove() {
        var clock = ConnectionClock(now: 0)
        clock.received(awaitingHead: true, now: 1)
        clock.headFinished()
        for second in stride(from: 25.0, through: 7_200, by: 25) {
            clock.received(awaitingHead: false, now: second)
            XCTAssertFalse(clock.isExpired(now: second + 25))
        }
        clock.sent(now: 7_230)
        XCTAssertFalse(clock.isExpired(now: 7_260))
        XCTAssertTrue(clock.isExpired(now: 7_261))
    }

    func testAKeptConnectionStartsTheNextDeadlineAtItsFirstByte() {
        var clock = ConnectionClock(now: 0)
        clock.headFinished()
        clock.awaitNextHead(hasBytes: false, now: 100)
        XCTAssertFalse(clock.isExpired(now: 129))
        clock.received(awaitingHead: true, now: 129)
        clock.received(awaitingHead: true, now: 150)
        XCTAssertFalse(clock.isExpired(now: 159))
        XCTAssertTrue(clock.isExpired(now: 160))

        // Bytes of the next request that are already here count from now.
        clock.headFinished()
        clock.awaitNextHead(hasBytes: true, now: 200)
        clock.received(awaitingHead: true, now: 225)
        XCTAssertTrue(clock.isExpired(now: 231))
    }

    func testLogLinesAreLimited() {
        var limiter = LogLimiter(interval: 60)
        XCTAssertTrue(limiter.allows(now: 5))
        XCTAssertFalse(limiter.allows(now: 64))
        XCTAssertTrue(limiter.allows(now: 65))
        XCTAssertFalse(limiter.allows(now: 66))
    }
}
