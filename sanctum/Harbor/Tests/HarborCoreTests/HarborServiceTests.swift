import XCTest
@testable import HarborCore

/// Drives HarborService.plan(for:peer:) the way HTTPConnection does, without a socket.
final class HarborServiceTests: XCTestCase {
    var root: URL!
    var paths: HarborPaths!
    var service: HarborService!
    let token = PairingToken.generate()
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
                                limiter: RateLimiter(threshold: 3, window: 600, delay: 0), machineName: "Fallback")
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    func head(_ method: String, _ target: String, auth: String? = nil, headers extra: [(String, String)] = [],
              length: Int64? = nil) -> HTTPRequestHead {
        var headers = HTTPHeaders()
        headers.add("Authorization", auth ?? "Bearer \(token)")
        for (name, value) in extra { headers.add(name, value) }
        return HTTPRequestHead(method: method, target: target, headers: headers, contentLength: length)
    }

    /// Runs a plan to completion with an optional body.
    func send(_ head: HTTPRequestHead, body: Data = Data()) async throws -> HTTPResponse {
        let plan = await service.plan(for: head, peer: "100.64.0.9")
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

    func testRejectsMissingOrWrongTokens() async throws {
        for auth in ["", "Bearer nope", "Basic \(token)", "Bearer \(token) "] {
            let response = try await send(head("GET", "/v1/hello", auth: auth))
            if auth == "Bearer \(token) " {
                XCTAssertEqual(response.status, 200)   // trailing space is trimmed
            } else {
                XCTAssertEqual(response.status, 401, auth)
                XCTAssertEqual(response.headers["WWW-Authenticate"], "Bearer")
            }
        }
        XCTAssertTrue(service.limiter.isThrottled("100.64.0.9"))
    }

    func testUnpairedHarborRefusesEverything() async throws {
        try ConfigStore(paths: paths).save(HarborConfig(token: nil))
        let response = try await send(head("GET", "/v1/hello"))
        XCTAssertEqual(response.status, 401)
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
        let put = try await send(head("PUT", target, headers: [("X-Sanctum-SHA256", Self.helloSHA.uppercased())], length: 5),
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

    func testPutValidation() async throws {
        let target = "/v1/vaults/\(vault)/files/keys.json"
        let noHash = try await send(head("PUT", target, length: 5), body: Data("hello".utf8))
        XCTAssertEqual(noHash.status, 400)
        let noLength = try await send(head("PUT", target, headers: [("X-Sanctum-SHA256", Self.helloSHA)]))
        XCTAssertEqual(noLength.status, 411)
        let tooBig = try await send(head("PUT", target, headers: [("X-Sanctum-SHA256", Self.helloSHA)],
                                         length: HarborService.maxUploadBytes + 1))
        XCTAssertEqual(tooBig.status, 413)
        let mismatch = try await send(head("PUT", target, headers: [("X-Sanctum-SHA256", Self.helloSHA)], length: 5),
                                      body: Data("HELLO".utf8))
        XCTAssertEqual(mismatch.status, 422)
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
        let bad = try await send(head("POST", "/v1/jobs"), body: Data("not json".utf8))
        XCTAssertEqual(bad.status, 400)
        let invalid = try await send(head("POST", "/v1/jobs"),
                                     body: Data(#"{"vault":"x","recipientPublicKey":"","style":{},"items":[]}"#.utf8))
        XCTAssertEqual(invalid.status, 400)

        let png: [UInt8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13] + Array("IHDR".utf8)
            + [0, 0, 2, 0, 0, 0, 2, 0, 8, 6, 0, 0, 0]
        let body: [String: Any] = [
            "vault": vault,
            "recipientPublicKey": Curve25519Key.publicKeyBase64(),
            "style": ["prompt": "35mm film still"],
            "items": [["id": UUID().uuidString, "jpegBase64": Data(png).base64EncodedString()]],
        ]
        let created = try await send(head("POST", "/v1/jobs"), body: try JSONSerialization.data(withJSONObject: body))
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
