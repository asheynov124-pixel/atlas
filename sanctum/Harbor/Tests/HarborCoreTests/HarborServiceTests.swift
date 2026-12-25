import XCTest
import CryptoKit
@testable import HarborCore

/// Drives HarborService.plan(for:peer:) the way HTTPConnection does, without a socket.
final class HarborServiceTests: XCTestCase {
    var root: URL!
    var paths: HarborPaths!
    var service: HarborService!
    let token = PairingToken.generate()
    var signedRequests = 0
    let vault = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
    static let helloSHA = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("harbor-service-\(UUID().uuidString)", isDirectory: true)
        paths = HarborPaths(root: root)
        try paths.prepare()
        let store = ConfigStore(paths: paths)
        // Port 9 (discard) is closed, so the Draw Things probe fails fast.
        try store.save(HarborConfig(token: token, drawThingsURL: "http://127.0.0.1:9", name: "Test Mac"))
        service = HarborService(paths: paths, configStore: store,
                                limiter: RateLimiter(threshold: 3, window: 600, delay: 0), machineName: "Fallback",
                                freeSpace: { _ in 1 << 40 })   // plenty, whatever the CI machine's disk holds
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    /// A request signed the way the phone signs it. `body` sets the declared hash (and the length,
    /// unless `length` says otherwise); `signer` nil sends no signature at all.
    func head(_ method: String, _ target: String, headers extra: [(String, String)] = [], body: Data? = nil,
              length: Int64? = nil, signer: String?? = .none, date: Date? = nil) -> HTTPRequestHead {
        // Each request gets its own second (all well inside the allowed skew), so two identical
        // requests in one test aren't mistaken for a replay.
        signedRequests += 1
        let date = date ?? Date().addingTimeInterval(Double(signedRequests) - 60)
        var headers = HTTPHeaders()
        let signingToken: String? = signer ?? token
        if let signingToken {
            let path = HTTPRequestHead(method: method, target: target).path
            let bodySHA = body.map { Hex.encode(SHA256.hash(data: $0)) } ?? RequestSignature.emptyBodySHA256
            for (name, value) in RequestSignature.headers(token: signingToken, method: method, path: path,
                                                          bodySHA256: bodySHA, now: date) {
                headers.add(name, value)
            }
        }
        for (name, value) in extra { headers.set(name, value) }
        return HTTPRequestHead(method: method, target: target, headers: headers,
                               contentLength: length ?? body.map { Int64($0.count) })
    }

    /// Runs a plan to completion with an optional body.
    func send(_ head: HTTPRequestHead, body: Data = Data(), peer: String = "100.64.0.9") async throws -> HTTPResponse {
        let plan = await service.plan(for: head, peer: peer)
        switch plan.action {
        case .respond(let response):
            return response
        case .collect(_, let handler):
            return await handler(body)
        case .stream(let sink, let handler):
            try sink.write(body)
            return await handler(sink)
        }
    }

    func json(_ response: HTTPResponse) throws -> Any {
        guard case .data(let data) = response.body else { throw XCTSkip("not a data body") }
        return try JSONSerialization.jsonObject(with: data)
    }

    func testRejectsUnsignedOrWronglySignedRequests() async throws {
        // The bare token is no longer a credential, even when it's right.
        let bearer = try await send(head("GET", "/v1/hello", headers: [("Authorization", "Bearer \(token)")], signer: .some(nil)))
        XCTAssertEqual(bearer.status, 401)
        XCTAssertEqual(bearer.headers["WWW-Authenticate"], RequestSignature.authScheme)
        XCTAssertEqual(bearer.headers[RequestSignature.errorHeader], "missing")

        let wrongToken = try await send(head("GET", "/v1/hello", signer: PairingToken.generate()))
        XCTAssertEqual(wrongToken.status, 401)
        XCTAssertEqual(wrongToken.headers[RequestSignature.errorHeader], "signature")

        let stale = try await send(head("GET", "/v1/hello", date: Date().addingTimeInterval(-600)))
        XCTAssertEqual(stale.status, 401)
        XCTAssertEqual(stale.headers[RequestSignature.errorHeader], "clock")
        // Only wrong signatures are guesses at the token: the unsigned and stale requests don't count.
        XCTAssertEqual(service.limiter.failureCount("100.64.0.9"), 1)
        XCTAssertFalse(service.limiter.isThrottled("100.64.0.9"))
        for _ in 0..<2 { _ = try await send(head("GET", "/v1/hello", signer: PairingToken.generate())) }
        XCTAssertTrue(service.limiter.isThrottled("100.64.0.9"))

        let good = try await send(head("GET", "/v1/hello"), peer: "100.64.0.10")
        XCTAssertEqual(good.status, 200)
    }

    func testOnlyRefusalsWaitOnceAnAddressIsThrottled() async throws {
        let slow = HarborService(paths: paths, configStore: ConfigStore(paths: paths),
                                 limiter: RateLimiter(threshold: 3, window: 600, delay: 2), machineName: "Fallback")
        let peer = "100.64.0.9"
        func answer(_ request: HTTPRequestHead) async -> (status: Int, seconds: Double) {
            let start = DispatchTime.now().uptimeNanoseconds
            let plan = await slow.plan(for: request, peer: peer)
            let seconds = Double(DispatchTime.now().uptimeNanoseconds - start) / 1e9
            guard case .respond(let response) = plan.action else { return (0, seconds) }
            return (response.status, seconds)
        }
        for _ in 0..<3 { slow.limiter.recordFailure(peer) }
        // Every kind of refusal waits, not only a wrong signature.
        let wrong = await answer(head("GET", "/v1/nothing", signer: PairingToken.generate()))
        XCTAssertEqual(wrong.status, 401)
        XCTAssertGreaterThanOrEqual(wrong.seconds, 1.9)
        let unsigned = await answer(head("GET", "/v1/nothing", signer: .some(nil)))
        XCTAssertEqual(unsigned.status, 401)
        XCTAssertGreaterThanOrEqual(unsigned.seconds, 1.9)
        // A phone that has just been paired again gets its answer at once, and the address starts afresh.
        let good = await answer(head("GET", "/v1/nothing"))
        XCTAssertEqual(good.status, 404)
        XCTAssertLessThan(good.seconds, 1.5)
        XCTAssertEqual(slow.limiter.failureCount(peer), 0)
    }

    func testCapturedRequestCantBeReplayedOrRetargeted() async throws {
        let captured = head("DELETE", "/v1/vaults/\(vault)/files/keys.json")
        let first = try await send(captured)
        XCTAssertEqual(first.status, 204)
        let again = try await send(captured)
        XCTAssertEqual(again.status, 401)
        XCTAssertEqual(again.headers[RequestSignature.errorHeader], "replay")

        // The same signature on another path, or with another method, is worthless.
        var retargeted = head("GET", "/v1/vaults/\(vault)/manifest")
        retargeted.target = "/v1/vaults/\(vault)/files/index.snc"
        retargeted.method = "DELETE"
        let moved = try await send(retargeted)
        XCTAssertEqual(moved.status, 401)
        XCTAssertEqual(moved.headers[RequestSignature.errorHeader], "signature")
    }

    func testRefusesPeersOutsideTheTailnet() async throws {
        for peer in ["192.168.1.20", "10.0.0.5", "8.8.8.8", "fe80::1", "2001:db8::1", "not an address", "100.128.0.1"] {
            let response = try await send(head("GET", "/v1/hello"), peer: peer)
            XCTAssertEqual(response.status, 403, peer)
        }
        for peer in ["100.64.0.9", "100.101.102.103", "fd7a:115c:a1e0::5", "127.0.0.1", "::1"] {
            let response = try await send(head("GET", "/v1/hello"), peer: peer)
            XCTAssertEqual(response.status, 200, peer)
        }
        // Refused peers don't even count as failed guesses.
        XCTAssertEqual(service.limiter.failureCount("192.168.1.20"), 0)
    }

    func testAllowLANAcceptsPrivatePeersOnly() async throws {
        let lan = HarborService(paths: paths, configStore: ConfigStore(paths: paths),
                                limiter: RateLimiter(threshold: 3, window: 600, delay: 0),
                                peerPolicy: PeerPolicy(allowsLAN: true), machineName: "Fallback")
        for peer in ["192.168.1.20", "10.0.0.5", "172.16.4.4", "fe80::1", "100.64.0.9"] {
            let plan = await lan.plan(for: head("GET", "/v1/hello"), peer: peer)
            guard case .respond(let response) = plan.action else { return XCTFail("expected a response") }
            XCTAssertEqual(response.status, 200, peer)
        }
        let plan = await lan.plan(for: head("GET", "/v1/hello"), peer: "8.8.8.8")
        guard case .respond(let response) = plan.action else { return XCTFail("expected a response") }
        XCTAssertEqual(response.status, 403)
    }

    func testUnpairedHarborRefusesEverything() async throws {
        try ConfigStore(paths: paths).save(HarborConfig(token: nil))
        let response = try await send(head("GET", "/v1/hello"))
        XCTAssertEqual(response.status, 401)
        XCTAssertEqual(response.headers[RequestSignature.errorHeader], "unpaired")
    }

    func testHello() async throws {
        let response = try await send(head("GET", "/v1/hello"))
        XCTAssertEqual(response.status, 200)
        let object = try XCTUnwrap(json(response) as? [String: Any])
        XCTAssertEqual(object["name"] as? String, "Test Mac")
        XCTAssertEqual(object["version"] as? String, "1.0")
        XCTAssertEqual(object["drawThings"] as? Bool, false)
        XCTAssertEqual(object["drawThingsURL"] as? String, "http://127.0.0.1:9")
        XCTAssertNotNil(object["freeBytes"] as? Int)
    }

    func testMethodNotAllowedAndNotFound() async throws {
        let wrongMethod = try await send(head("POST", "/v1/hello"))
        XCTAssertEqual(wrongMethod.status, 405)
        XCTAssertEqual(wrongMethod.headers["Allow"], "GET")
        let missing = try await send(head("GET", "/v1/nothing"))
        XCTAssertEqual(missing.status, 404)
        let badPath = try await send(head("GET", "/v1/vaults/\(vault)/files/..%2Fconfig.json"))
        XCTAssertEqual(badPath.status, 400)
    }

    func testPutGetManifestDelete() async throws {
        let target = "/v1/vaults/\(vault)/files/blobs%2Fab%2Fx.snc"
        let put = try await send(head("PUT", target, headers: [("X-Sanctum-SHA256", Self.helloSHA.uppercased())],
                                      body: Data("hello".utf8)),
                                 body: Data("hello".utf8))
        XCTAssertEqual(put.status, 204)

        let get = try await send(head("GET", target))
        XCTAssertEqual(get.status, 200)
        XCTAssertEqual(get.headers["X-Sanctum-SHA256"], Self.helloSHA)
        guard case .file(let url, let length) = get.body else { return XCTFail("expected a file body") }
        XCTAssertEqual(length, 5)
        XCTAssertEqual(try Data(contentsOf: url), Data("hello".utf8))

        let manifest = try await send(head("GET", "/v1/vaults/\(vault)/manifest"))
        let files = try XCTUnwrap((json(manifest) as? [String: Any])?["files"] as? [[String: Any]])
        XCTAssertEqual(files.count, 1)
        XCTAssertEqual(files.first?["path"] as? String, "blobs/ab/x.snc")
        XCTAssertEqual(files.first?["sha256"] as? String, Self.helloSHA)
        XCTAssertEqual(files.first?["size"] as? Int, 5)

        let list = try await send(head("GET", "/v1/vaults"))
        let vaults = try XCTUnwrap((json(list) as? [String: Any])?["vaults"] as? [[String: Any]])
        XCTAssertEqual(vaults.count, 1)
        XCTAssertEqual(vaults.first?["id"] as? String, vault)
        XCTAssertEqual(vaults.first?["files"] as? Int, 1)
        XCTAssertEqual(vaults.first?["bytes"] as? Int, 5)
        XCTAssertNotNil(vaults.first?["updatedAt"] as? String)

        let delete = try await send(head("DELETE", target))
        XCTAssertEqual(delete.status, 204)
        let gone = try await send(head("GET", target))
        XCTAssertEqual(gone.status, 404)
    }

    func testPutRefusesWhenTheMacIsLowOnSpace() async throws {
        let tight = HarborService(paths: paths, configStore: ConfigStore(paths: paths),
                                  limiter: RateLimiter(threshold: 3, window: 600, delay: 0), machineName: "Fallback",
                                  freeSpace: { _ in HarborService.diskReserveBytes + 2 })
        let hello = Data("hello".utf8)
        let request = head("PUT", "/v1/vaults/\(vault)/files/keys.json", headers: [("X-Sanctum-SHA256", Self.helloSHA)],
                           body: hello)
        let plan = await tight.plan(for: request, peer: "100.64.0.9")
        guard case .respond(let response) = plan.action else { return XCTFail("expected an immediate response") }
        XCTAssertEqual(response.status, 507)
    }

    func testPutValidation() async throws {
        let target = "/v1/vaults/\(vault)/files/keys.json"
        let hello = Data("hello".utf8)
        let noHash = try await send(head("PUT", target, body: hello), body: hello)
        XCTAssertEqual(noHash.status, 400)
        let noLength = try await send(head("PUT", target, headers: [("X-Sanctum-SHA256", Self.helloSHA)], body: hello,
                                           length: nil).withoutLength())
        XCTAssertEqual(noLength.status, 411)
        let tooBig = try await send(head("PUT", target, headers: [("X-Sanctum-SHA256", Self.helloSHA)], body: hello,
                                         length: HarborService.maxUploadBytes + 1))
        XCTAssertEqual(tooBig.status, 413)
        let mismatch = try await send(head("PUT", target, headers: [("X-Sanctum-SHA256", Self.helloSHA)], body: hello),
                                      body: Data("HELLO".utf8))
        XCTAssertEqual(mismatch.status, 422)
        // X-Sanctum-SHA256 has to be the hash the signature covers.
        let unsigned = try await send(head("PUT", target, headers: [("X-Sanctum-SHA256", String(repeating: "0", count: 64))],
                                           body: hello), body: hello)
        XCTAssertEqual(unsigned.status, 400)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: paths.tmpDirectory.path), [])
    }

    func testEmptyManifestAndInbox() async throws {
        let manifest = try await send(head("GET", "/v1/vaults/\(vault)/manifest"))
        XCTAssertEqual(((try json(manifest) as? [String: Any])?["files"] as? [Any])?.count, 0)
        let inbox = try await send(head("GET", "/v1/inbox/\(vault)"))
        XCTAssertEqual(inbox.status, 200)
        XCTAssertEqual(((try json(inbox) as? [String: Any])?["items"] as? [Any])?.count, 0)
    }

    func testInboxDownloadAndDelete() async throws {
        let inbox = InboxStore(paths: paths)
        let name = try inbox.write(Data("sealed bytes".utf8), vault: VaultID(vault)!)
        let list = try await send(head("GET", "/v1/inbox/\(vault)"))
        let items = try XCTUnwrap((json(list) as? [String: Any])?["items"] as? [[String: Any]])
        XCTAssertEqual(items.first?["name"] as? String, name.rawValue)
        XCTAssertEqual(items.first?["size"] as? Int, 12)
        XCTAssertNotNil(items.first?["createdAt"] as? String)

        let get = try await send(head("GET", "/v1/inbox/\(vault)/\(name.rawValue)"))
        guard case .file(let url, _) = get.body else { return XCTFail("expected a file body") }
        XCTAssertEqual(try Data(contentsOf: url), Data("sealed bytes".utf8))

        let delete = try await send(head("DELETE", "/v1/inbox/\(vault)/\(name.rawValue)"))
        XCTAssertEqual(delete.status, 204)
        let missing = try await send(head("GET", "/v1/inbox/\(vault)/\(name.rawValue)"))
        XCTAssertEqual(missing.status, 404)
    }

    func testJobs() async throws {
        let notJSON = Data("not json".utf8)
        let bad = try await send(head("POST", "/v1/jobs", body: notJSON), body: notJSON)
        XCTAssertEqual(bad.status, 400)
        let invalidBody = Data(#"{"vault":"x","recipientPublicKey":"","style":{},"items":[]}"#.utf8)
        let invalid = try await send(head("POST", "/v1/jobs", body: invalidBody), body: invalidBody)
        XCTAssertEqual(invalid.status, 400)
        // A body other than the one that was signed is refused before it's parsed.
        let swapped = try await send(head("POST", "/v1/jobs", body: invalidBody), body: notJSON)
        XCTAssertEqual(swapped.status, 422)

        let png: [UInt8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13] + Array("IHDR".utf8)
            + [0, 0, 2, 0, 0, 0, 2, 0, 8, 6, 0, 0, 0]
        let body: [String: Any] = [
            "vault": vault,
            "recipientPublicKey": Curve25519Key.publicKeyBase64(),
            "style": ["prompt": "35mm film still"],
            "items": [["id": UUID().uuidString, "jpegBase64": Data(png).base64EncodedString()]],
        ]
        let jobBody = try JSONSerialization.data(withJSONObject: body)
        let created = try await send(head("POST", "/v1/jobs", body: jobBody), body: jobBody)
        XCTAssertEqual(created.status, 200)
        let jobID = try XCTUnwrap((json(created) as? [String: Any])?["jobID"] as? String)
        XCTAssertEqual(jobID, jobID.lowercased())

        let status = try await send(head("GET", "/v1/jobs/\(jobID)"))
        XCTAssertEqual(status.status, 200)
        let snapshot = try XCTUnwrap(json(status) as? [String: Any])
        XCTAssertEqual(snapshot["total"] as? Int, 1)
        XCTAssertNotNil(snapshot["status"] as? String)

        let cancel = try await send(head("DELETE", "/v1/jobs/\(jobID)"))
        XCTAssertEqual(cancel.status, 204)
        let unknown = try await send(head("DELETE", "/v1/jobs/\(UUID().uuidString)"))
        XCTAssertEqual(unknown.status, 404)
        await service.shutdown()
    }
}

extension HTTPRequestHead {
    func withoutLength() -> HTTPRequestHead {
        var copy = self
        copy.contentLength = nil
        return copy
    }
}
