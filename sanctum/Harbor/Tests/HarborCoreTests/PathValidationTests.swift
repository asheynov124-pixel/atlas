import XCTest
@testable import HarborCore

final class PathValidationTests: XCTestCase {
    let vault = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"

    func testAcceptsVaultPaths() {
        for path in ["keys.json", "index.snc", "blobs/ab/3F2504E0-4F89-41D3-9A0C-0305E82C3301.thumb.snc",
                     "a-b_c.d/e", ".hidden", "a..b", String(repeating: "a", count: 200)] {
            XCTAssertNotNil(MirrorPath(path), path)
        }
    }

    func testRejectsTraversalAndAbsolutePaths() {
        for path in ["..", "../keys.json", "blobs/../../etc/passwd", "blobs/..", "./keys.json", "blobs/./x",
                     "/etc/passwd", "/keys.json", "blobs//x", "blobs/", "", "a/b/.."] {
            XCTAssertNil(MirrorPath(path), path)
        }
    }

    func testRejectsOddCharacters() {
        for path in ["a b", "a\\b", "a%2Fb", "a:b", "ä.snc", "a\u{0}b", "a\nb", "a?b", "a#b", "a*b", "~/x", "a+b"] {
            XCTAssertNil(MirrorPath(path), path.debugDescription)
        }
    }

    func testRejectsTooLongPaths() {
        XCTAssertNil(MirrorPath(String(repeating: "a", count: 201)))
        XCTAssertNotNil(MirrorPath(String(repeating: "ab/", count: 66) + "ab"))   // 200 characters
    }

    func testVaultIDs() {
        XCTAssertEqual(VaultID(vault)?.rawValue, vault)
        XCTAssertEqual(VaultID(vault.uppercased())?.rawValue, vault)
        XCTAssertNil(VaultID("not-a-uuid"))
        XCTAssertNil(VaultID("{\(vault)}"))
        XCTAssertNil(VaultID(vault + "0"))
        XCTAssertNil(VaultID("../" + vault))
    }

    func testInboxNames() {
        let id = UUID()
        XCTAssertEqual(InboxName(id.uuidString + ".snx")?.rawValue, id.lowercasedString + ".snx")
        XCTAssertEqual(InboxName(id: id).rawValue, id.lowercasedString + ".snx")
        XCTAssertNil(InboxName(id.uuidString))
        XCTAssertNil(InboxName(id.uuidString + ".snc"))
        XCTAssertNil(InboxName("../\(id.uuidString).snx"))
        XCTAssertNil(InboxName(".snx"))
    }

    // MARK: Routes

    func testRoutes() {
        let v = VaultID(vault)!
        XCTAssertEqual(Route.match(path: "/v1/hello"), .route(.hello))
        XCTAssertEqual(Route.match(path: "/v1/vaults"), .route(.vaults))
        XCTAssertEqual(Route.match(path: "/v1/vaults/\(vault)/manifest"), .route(.manifest(v)))
        XCTAssertEqual(Route.match(path: "/v1/vaults/\(vault)/files/keys.json"), .route(.file(v, MirrorPath("keys.json")!)))
        XCTAssertEqual(Route.match(path: "/v1/vaults/\(vault)/files/blobs/ab/x.snc"),
                       .route(.file(v, MirrorPath("blobs/ab/x.snc")!)))
        XCTAssertEqual(Route.match(path: "/v1/vaults/\(vault)/files/blobs%2Fab%2Fx.snc"),
                       .route(.file(v, MirrorPath("blobs/ab/x.snc")!)))
        XCTAssertEqual(Route.match(path: "/v1/jobs"), .route(.jobs))
        let job = UUID()
        XCTAssertEqual(Route.match(path: "/v1/jobs/\(job.uuidString)"), .route(.job(job)))
        XCTAssertEqual(Route.match(path: "/v1/inbox/\(vault)"), .route(.inbox(v)))
        let item = UUID()
        XCTAssertEqual(Route.match(path: "/v1/inbox/\(vault)/\(item.lowercasedString).snx"),
                       .route(.inboxItem(v, InboxName(id: item))))
    }

    func testRouteRejectsEncodedTraversal() {
        for path in ["/v1/vaults/\(vault)/files/..%2Fkeys.json", "/v1/vaults/\(vault)/files/%2E%2E/x",
                     "/v1/vaults/\(vault)/files/a/../b", "/v1/vaults/\(vault)/files/%2Fetc%2Fpasswd",
                     "/v1/vaults/\(vault)/files/a%20b", "/v1/vaults/\(vault)/files/", "/v1/vaults/\(vault)/files/a%zz"] {
            guard case .badRequest = Route.match(path: path) else {
                return XCTFail("expected 400 for \(path)")
            }
        }
        guard case .badRequest = Route.match(path: "/v1/vaults/nope/manifest") else { return XCTFail() }
        guard case .badRequest = Route.match(path: "/v1/jobs/nope") else { return XCTFail() }
        guard case .badRequest = Route.match(path: "/v1/inbox/\(vault)/nope.snx") else { return XCTFail() }
    }

    func testUnknownRoutes() {
        for path in ["/", "/v1", "/v1/", "/v2/hello", "/v1/hello/x", "/v1/vaults/\(vault)", "/v1/vaults/\(vault)/manifest/x",
                     "/v1/vaults/\(vault)/other", "/v1/jobs/a/b", "/v1/inbox/\(vault)/a/b", "/v1/nothing"] {
            XCTAssertEqual(Route.match(path: path), .notFound, path)
        }
    }

    func testAllowedMethods() {
        XCTAssertEqual(Route.hello.allowedMethods, ["GET"])
        XCTAssertEqual(Route.file(VaultID(vault)!, MirrorPath("a")!).allowedMethods, ["GET", "PUT", "DELETE"])
        XCTAssertEqual(Route.jobs.allowedMethods, ["POST"])
    }

    func testFileURLStaysInsideTheVault() {
        let paths = HarborPaths(root: URL(fileURLWithPath: "/tmp/harbor-test-root", isDirectory: true))
        let v = VaultID(vault)!
        let url = paths.fileURL(v, MirrorPath("blobs/ab/x.snc")!)
        XCTAssertTrue(url.path.hasPrefix(paths.vaultDirectory(v).path + "/"))
        XCTAssertTrue(url.path.hasSuffix("/vaults/\(vault)/blobs/ab/x.snc"))
    }
}
