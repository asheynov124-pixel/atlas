import XCTest
import CryptoKit
@testable import HarborCore

final class MiscTests: XCTestCase {
    // MARK: Pairing line

    func testPairingLineRoundTrip() throws {
        let token = PairingToken.generate()
        let line = PairingLink.make(host: "100.101.102.103", port: 7878, token: token, name: "Jordan’s MacBook Pro")
        XCTAssertTrue(line.hasPrefix("sanctum-harbor://pair?host=100.101.102.103:7878&token="))
        XCTAssertFalse(line.contains(" "))
        let parsed = try XCTUnwrap(PairingLink.parse(line))
        XCTAssertEqual(parsed.host, "100.101.102.103")
        XCTAssertEqual(parsed.port, 7878)
        XCTAssertEqual(parsed.token, token)
        XCTAssertEqual(parsed.name, "Jordan’s MacBook Pro")
    }

    func testPairingLineBracketsIPv6() throws {
        let line = PairingLink.make(host: "fd7a:115c:a1e0::1", port: 7878, token: PairingToken.generate(), name: "Mac")
        // The phone reads the decoded value "[fd7a:115c:a1e0::1]:7878".
        let items = try XCTUnwrap(URLComponents(string: line)?.queryItems)
        XCTAssertEqual(items.first { $0.name == "host" }?.value, "[fd7a:115c:a1e0::1]:7878")
        let parsed = try XCTUnwrap(PairingLink.parse(line))
        XCTAssertEqual(parsed.host, "fd7a:115c:a1e0::1")
        XCTAssertEqual(parsed.port, 7878)
        // Already bracketed hosts are left alone.
        let again = PairingLink.make(host: "[fd7a:115c:a1e0::1]", port: 7878, token: PairingToken.generate(), name: "Mac")
        XCTAssertEqual(PairingLink.parse(again)?.host, "fd7a:115c:a1e0::1")
    }

    func testPairingLineFitsAQRCode() throws {
        let line = PairingLink.make(host: "100.101.102.103", port: 7878, token: PairingToken.generate(),
                                    name: String(repeating: "Very long name ", count: 20))
        XCTAssertLessThanOrEqual(line.utf8.count, PairingLink.maxLength)
        XCTAssertNoThrow(try QRCode.encode(text: line))
    }

    // MARK: Image sizes

    func testPNGSize() {
        var png: [UInt8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13]
        png += Array("IHDR".utf8)
        png += [0, 0, 0x05, 0x00, 0, 0, 0x02, 0xD0, 8, 6, 0, 0, 0]   // 1280 × 720
        XCTAssertEqual(ImageSize.format(Data(png)), .png)
        XCTAssertEqual(ImageSize.of(Data(png)), PixelSize(width: 1280, height: 720))
    }

    func testJPEGSize() {
        var jpeg: [UInt8] = [0xFF, 0xD8]
        jpeg += [0xFF, 0xE0, 0x00, 0x10] + Array("JFIF\0".utf8) + [1, 1, 0, 0, 1, 0, 1, 0, 0]   // APP0
        jpeg += [0xFF, 0xDB, 0x00, 0x04, 0x00, 0x00]                                              // DQT (short)
        jpeg += [0xFF, 0xC2, 0x00, 0x11, 0x08, 0x03, 0xE8, 0x05, 0xDC, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1] // SOF2 1500×1000
        XCTAssertEqual(ImageSize.format(Data(jpeg)), .jpeg)
        XCTAssertEqual(ImageSize.of(Data(jpeg)), PixelSize(width: 1500, height: 1000))
        XCTAssertEqual(ImageSize.of(Data(jpeg))?.roundedTo64, PixelSize(width: 1472, height: 960))
        XCTAssertNil(ImageSize.of(Data("GIF89a".utf8)))
    }

    func testRoundingNeverGoesBelow64() {
        XCTAssertEqual(PixelSize(width: 50, height: 1536).roundedTo64, PixelSize(width: 64, height: 1536))
    }

    // MARK: Draw Things request

    func testImg2ImgBodyHasOnlyAllowedKeys() throws {
        var body = Img2ImgRequest(prompt: "p", negativePrompt: "", strength: 0.45, steps: 24, guidanceScale: 5.5,
                                  seed: -1, width: 1024, height: 768, initImages: ["abc"], model: "")
        var object = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(body)) as? [String: Any])
        XCTAssertEqual(Set(object.keys), ["prompt", "negative_prompt", "strength", "steps", "guidance_scale", "seed",
                                          "width", "height", "init_images"])
        XCTAssertEqual((object["init_images"] as? [String])?.count, 1)
        body.model = "flux_1_schnell_q5p.ckpt"
        object = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(body)) as? [String: Any])
        XCTAssertEqual(object["model"] as? String, "flux_1_schnell_q5p.ckpt")
    }

    func testFirstImageStripsDataPrefix() throws {
        let png: [UInt8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3]
        let json = #"{"images":["data:image/png;base64,\#(Data(png).base64EncodedString())"]}"#
        XCTAssertEqual(try DrawThingsClient.firstImage(in: Data(json.utf8)), Data(png))
        XCTAssertThrowsError(try DrawThingsClient.firstImage(in: Data(#"{"images":[]}"#.utf8)))
        XCTAssertThrowsError(try DrawThingsClient.firstImage(in: Data(#"{"images":["bm90IGFuIGltYWdl"]}"#.utf8)))
    }

    // MARK: Night-shift requests

    func testStyleDefaultsAndClamping() throws {
        let style = try JSONDecoder().decode(NightShiftStyle.self, from: Data(#"{"prompt":"film"}"#.utf8))
        XCTAssertEqual(style.strength, 0.45)
        XCTAssertEqual(style.steps, 24)
        XCTAssertEqual(style.guidance, 5.5)
        XCTAssertEqual(style.seed, -1)
        XCTAssertEqual(style.model, "")
        let wild = NightShiftStyle(prompt: "x", strength: 7, steps: 100_000, guidance: -3).clamped
        XCTAssertLessThanOrEqual(wild.strength, 1)
        XCTAssertLessThanOrEqual(wild.steps, 150)
        XCTAssertGreaterThanOrEqual(wild.guidance, 0)
    }

    func testJobValidation() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("harbor-jobs-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let paths = HarborPaths(root: root)
        try paths.prepare()
        let queue = NightShiftQueue(inbox: InboxStore(paths: paths), drawThingsURL: { "http://127.0.0.1:9" })
        let vault = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
        let key = Curve25519Key.publicKeyBase64()
        let style = NightShiftStyle(prompt: "film")
        let jpeg = Data([0xFF, 0xD8, 0xFF, 0xC0, 0x00, 0x11, 0x08, 0x02, 0x00, 0x02, 0x00, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])

        func expectStatus(_ request: NightShiftRequest, _ status: Int) async {
            do {
                _ = try await queue.submit(request)
                XCTFail("expected \(status)")
            } catch let error as NightShiftError {
                XCTAssertEqual(error.status, status, error.message)
            } catch {
                XCTFail("\(error)")
            }
        }
        let item = NightShiftItem(id: UUID(), jpegBase64: jpeg.base64EncodedString())
        await expectStatus(NightShiftRequest(vault: "nope", recipientPublicKey: key, style: style, items: [item]), 400)
        await expectStatus(NightShiftRequest(vault: vault, recipientPublicKey: "AAAA", style: style, items: [item]), 400)
        await expectStatus(NightShiftRequest(vault: vault, recipientPublicKey: key, style: style, items: []), 400)
        await expectStatus(NightShiftRequest(vault: vault, recipientPublicKey: key, style: style,
                                             items: [NightShiftItem(id: UUID(), jpegBase64: "bm90IGFuIGltYWdl")]), 400)

        let id = try await queue.submit(NightShiftRequest(vault: vault, recipientPublicKey: key, style: style, items: [item]))
        let snapshot = await queue.snapshot(id)
        XCTAssertEqual(snapshot?.total, 1)
        let cancelled = await queue.cancel(id)
        XCTAssertTrue(cancelled)
        let missing = await queue.snapshot(UUID())
        XCTAssertNil(missing)
        await queue.shutdown()
    }

    // MARK: LaunchAgent

    func testLaunchAgentPlist() throws {
        let data = try LaunchAgent.plistData(executablePath: "/Users/me/Library/Application Support/Harbor/bin/harbor",
                                             environment: ["HARBOR_HOME": "/tmp/h"])
        let plist = try XCTUnwrap(PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any])
        XCTAssertEqual(plist["Label"] as? String, "app.sanctum.harbor")
        XCTAssertEqual(plist["ProgramArguments"] as? [String],
                       ["/Users/me/Library/Application Support/Harbor/bin/harbor", "serve"])
        XCTAssertEqual(plist["RunAtLoad"] as? Bool, true)
        XCTAssertEqual(plist["KeepAlive"] as? Bool, true)
        XCTAssertEqual((plist["EnvironmentVariables"] as? [String: String])?["HARBOR_HOME"], "/tmp/h")
        XCTAssertNotNil(plist["StandardErrorPath"] as? String)
    }

    // MARK: Encoding helpers

    func testHexAndBase64URL() {
        XCTAssertEqual(Hex.encode([0x00, 0xAB, 0xFF]), "00abff")
        XCTAssertEqual(Hex.decode("00ABff"), Data([0x00, 0xAB, 0xFF]))
        XCTAssertNil(Hex.decode("abc"))
        XCTAssertNil(Hex.decode("zz"))
        XCTAssertTrue(Hex.isSHA256(String(repeating: "a", count: 64)))
        XCTAssertTrue(Hex.isSHA256(String(repeating: "A", count: 64)))
        XCTAssertFalse(Hex.isSHA256(String(repeating: "g", count: 64)))
        XCTAssertFalse(Hex.isSHA256(String(repeating: "a", count: 63)))
        XCTAssertEqual(Base64URL.encode(Data([0xFB, 0xFF])), "-_8")
        XCTAssertEqual(Base64URL.decode("-_8"), Data([0xFB, 0xFF]))
        XCTAssertNil(Base64URL.decode("a+b/"))
    }
}

enum Curve25519Key {
    static func publicKeyBase64() -> String {
        Curve25519.KeyAgreement.PrivateKey().publicKey.rawRepresentation.base64EncodedString()
    }
}
