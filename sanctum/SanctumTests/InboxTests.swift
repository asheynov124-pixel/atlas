import CoreGraphics
import CryptoKit
import ImageIO
import UniformTypeIdentifiers
import XCTest
@testable import Sanctum

// MARK: - SNX1

final class InboxSealTests: XCTestCase {
    /// Whole seconds: the header carries ISO-8601 dates without fractions.
    private let fixedDate = Date(timeIntervalSince1970: 1_766_000_000)

    private func header(generation: Data? = nil) -> InboxHeader {
        InboxHeader(kind: "photo", uti: "public.jpeg", source: "studio", createdAt: fixedDate,
                    filename: "night.jpg", parentItemID: UUID(uuidString: "6F9619FF-8B86-D011-B42D-00C04FC964FF"),
                    generationJSON: generation)
    }

    func testRoundTrip() throws {
        let recipient = Curve25519.KeyAgreement.PrivateKey()
        let payload = Data((0 ..< 4096).map { UInt8(truncatingIfNeeded: $0 &* 31) })
        let sealed = try InboxSeal.seal(payload: payload, header: header(),
                                        recipientPublicKey: recipient.publicKey.rawRepresentation)
        let opened = try InboxSeal.open(sealed, privateKey: recipient)
        XCTAssertEqual(opened.payload, payload)
        XCTAssertEqual(opened.header, header())
    }

    func testEmptyPayloadRoundTrip() throws {
        let recipient = Curve25519.KeyAgreement.PrivateKey()
        let sealed = try InboxSeal.seal(payload: Data(), header: header(),
                                        recipientPublicKey: recipient.publicKey.rawRepresentation)
        let opened = try InboxSeal.open(sealed, privateKey: recipient)
        XCTAssertTrue(opened.payload.isEmpty)
    }

    /// Opens the container by hand from the spec, so a change to the byte layout can't go unnoticed.
    func testByteLayoutMatchesSpec() throws {
        let recipient = Curve25519.KeyAgreement.PrivateKey()
        let payload = Data("hello harbor".utf8)
        let sealed = try InboxSeal.seal(payload: payload, header: header(),
                                        recipientPublicKey: recipient.publicKey.rawRepresentation)

        XCTAssertEqual(Data(sealed.prefix(4)), Data("SNX1".utf8))
        let ephemeralPublic = Data(sealed[4 ..< 36])
        let combined = Data(sealed[36...])
        XCTAssertGreaterThanOrEqual(combined.count, 12 + 16)

        let ephemeral = try Curve25519.KeyAgreement.PublicKey(rawRepresentation: ephemeralPublic)
        let shared = try recipient.sharedSecretFromKeyAgreement(with: ephemeral)
        let key = shared.hkdfDerivedSymmetricKey(using: SHA256.self,
                                                 salt: ephemeralPublic + recipient.publicKey.rawRepresentation,
                                                 sharedInfo: Data("sanctum.inbox.v1".utf8),
                                                 outputByteCount: 32)
        let box = try AES.GCM.SealedBox(combined: combined)
        let plaintext = try AES.GCM.open(box, using: key, authenticating: Data("SNX1".utf8) + ephemeralPublic)

        let bytes = [UInt8](plaintext)
        let headerLength = Int(bytes[0]) << 24 | Int(bytes[1]) << 16 | Int(bytes[2]) << 8 | Int(bytes[3])
        XCTAssertGreaterThan(headerLength, 0)
        let headerData = Data(bytes[4 ..< 4 + headerLength])
        let tail = Data(bytes[(4 + headerLength)...])
        XCTAssertEqual(tail, payload)

        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: headerData) as? [String: Any])
        XCTAssertEqual(json["kind"] as? String, "photo")
        XCTAssertEqual(json["uti"] as? String, "public.jpeg")
        XCTAssertEqual(json["source"] as? String, "studio")
        XCTAssertEqual(json["filename"] as? String, "night.jpg")
        XCTAssertEqual(json["parentItemID"] as? String, "6f9619ff-8b86-d011-b42d-00c04fc964ff")
        let created = try XCTUnwrap(json["createdAt"] as? String)
        XCTAssertEqual(InboxWire.date(fromISO8601: created), fixedDate)
        XCTAssertNil(json["generation"], "absent generation is omitted, not null")
    }

    func testFlippedCiphertextByteIsRejected() throws {
        let recipient = Curve25519.KeyAgreement.PrivateKey()
        var sealed = try InboxSeal.seal(payload: Data(repeating: 7, count: 256), header: header(),
                                        recipientPublicKey: recipient.publicKey.rawRepresentation)
        let index = sealed.startIndex + 36 + 12 + 5   // inside the ciphertext
        sealed[index] ^= 0x01
        XCTAssertThrowsError(try InboxSeal.open(sealed, privateKey: recipient)) { error in
            XCTAssertEqual(error as? InboxSealError, .authenticationFailed)
        }
    }

    func testFlippedTagIsRejected() throws {
        let recipient = Curve25519.KeyAgreement.PrivateKey()
        var sealed = try InboxSeal.seal(payload: Data(repeating: 1, count: 64), header: header(),
                                        recipientPublicKey: recipient.publicKey.rawRepresentation)
        sealed[sealed.endIndex - 1] ^= 0x80
        XCTAssertThrowsError(try InboxSeal.open(sealed, privateKey: recipient)) { error in
            XCTAssertEqual(error as? InboxSealError, .authenticationFailed)
        }
    }

    func testTamperedEphemeralKeyIsRejected() throws {
        let recipient = Curve25519.KeyAgreement.PrivateKey()
        var sealed = try InboxSeal.seal(payload: Data(repeating: 2, count: 64), header: header(),
                                        recipientPublicKey: recipient.publicKey.rawRepresentation)
        sealed[sealed.startIndex + 10] ^= 0x04   // inside the ephemeral public key (also the AAD)
        XCTAssertThrowsError(try InboxSeal.open(sealed, privateKey: recipient)) { error in
            XCTAssertEqual(error as? InboxSealError, .authenticationFailed)
        }
    }

    func testWrongKeyIsRejected() throws {
        let recipient = Curve25519.KeyAgreement.PrivateKey()
        let stranger = Curve25519.KeyAgreement.PrivateKey()
        let sealed = try InboxSeal.seal(payload: Data("secret".utf8), header: header(),
                                        recipientPublicKey: recipient.publicKey.rawRepresentation)
        XCTAssertThrowsError(try InboxSeal.open(sealed, privateKey: stranger)) { error in
            XCTAssertEqual(error as? InboxSealError, .authenticationFailed)
        }
    }

    func testBadMagicIsRejected() throws {
        let recipient = Curve25519.KeyAgreement.PrivateKey()
        var sealed = try InboxSeal.seal(payload: Data("x".utf8), header: header(),
                                        recipientPublicKey: recipient.publicKey.rawRepresentation)
        sealed[sealed.startIndex + 3] = UInt8(ascii: "2")
        XCTAssertThrowsError(try InboxSeal.open(sealed, privateKey: recipient)) { error in
            XCTAssertEqual(error as? InboxSealError, .badMagic)
        }
    }

    func testTruncatedContainerIsRejected() throws {
        let recipient = Curve25519.KeyAgreement.PrivateKey()
        let sealed = try InboxSeal.seal(payload: Data("x".utf8), header: header(),
                                        recipientPublicKey: recipient.publicKey.rawRepresentation)
        for length in [0, 2, 20, 36 + 12 + 15] {
            XCTAssertThrowsError(try InboxSeal.open(Data(sealed.prefix(length)), privateKey: recipient),
                                 "length \(length)") { error in
                XCTAssertEqual(error as? InboxSealError, .truncated)
            }
        }
        // Cutting the tail keeps the minimum length but breaks authentication.
        XCTAssertThrowsError(try InboxSeal.open(Data(sealed.dropLast(3)), privateKey: recipient)) { error in
            XCTAssertEqual(error as? InboxSealError, .authenticationFailed)
        }
    }

    func testSlicedInputOpens() throws {
        // Data slices keep their parent's indices; open must not assume startIndex == 0.
        let recipient = Curve25519.KeyAgreement.PrivateKey()
        let sealed = try InboxSeal.seal(payload: Data("slice".utf8), header: header(),
                                        recipientPublicKey: recipient.publicKey.rawRepresentation)
        let padded = Data([0xAA, 0xBB, 0xCC]) + sealed
        let slice = padded[padded.startIndex + 3 ..< padded.endIndex]
        XCTAssertNotEqual(slice.startIndex, 0)
        let opened = try InboxSeal.open(slice, privateKey: recipient)
        XCTAssertEqual(opened.payload, Data("slice".utf8))
    }

    func testInvalidRecipientKeyThrows() {
        XCTAssertThrowsError(try InboxSeal.seal(payload: Data(), header: header(), recipientPublicKey: Data(count: 31)))
    }

    func testEachSealUsesAFreshEphemeralKey() throws {
        let recipient = Curve25519.KeyAgreement.PrivateKey()
        let a = try InboxSeal.seal(payload: Data("same".utf8), header: header(),
                                   recipientPublicKey: recipient.publicKey.rawRepresentation)
        let b = try InboxSeal.seal(payload: Data("same".utf8), header: header(),
                                   recipientPublicKey: recipient.publicKey.rawRepresentation)
        XCTAssertNotEqual(Data(a[4 ..< 36]), Data(b[4 ..< 36]))
        XCTAssertNotEqual(a, b)
    }
}

// MARK: - Header JSON

final class InboxHeaderTests: XCTestCase {
    func testGenerationIsEmbeddedAsAJSONObject() throws {
        let generation = Data(#"{"providerID":"drawthings-nightshift","model":"sdxl","prompt":"film","parameters":{"steps":28,"strength":0.45}}"#.utf8)
        let header = InboxHeader(kind: "photo", uti: "public.jpeg", source: "studio",
                                 createdAt: Date(timeIntervalSince1970: 1_700_000_000),
                                 generationJSON: generation)
        let encoded = try InboxWire.encodeHeader(header)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        let embedded = try XCTUnwrap(json["generation"] as? [String: Any], "generation must be an object, not a string")
        XCTAssertEqual(embedded["model"] as? String, "sdxl")

        let decoded = try InboxWire.decodeHeader(encoded)
        let roundTripped = try XCTUnwrap(decoded.generationJSON)
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: roundTripped) as? [String: Any])
        XCTAssertEqual(object["providerID"] as? String, "drawthings-nightshift")
        let parameters = try XCTUnwrap(object["parameters"] as? [String: Any])
        XCTAssertEqual((parameters["steps"] as? NSNumber)?.intValue, 28)
    }

    func testEncodingIsCanonical() throws {
        let header = InboxHeader(kind: "photo", uti: "public.jpeg", source: "files",
                                 createdAt: Date(timeIntervalSince1970: 1_700_000_000))
        let first = try InboxWire.encodeHeader(header)
        let second = try InboxWire.encodeHeader(header)
        XCTAssertEqual(first, second)
        let text = try XCTUnwrap(String(data: first, encoding: .utf8))
        XCTAssertTrue(text.contains(#""createdAt":"2023-11-14T22:13:20Z""#), text)
    }

    /// The Mac writes headers with Python/JS: fractional seconds, no filename, a generation without createdAt.
    func testMacStyleHeaderDecodes() throws {
        let json = #"""
        {"kind":"photo","uti":"public.jpeg","source":"studio","createdAt":"2026-12-21T03:14:15.926Z",
         "parentItemID":"6F9619FF-8B86-D011-B42D-00C04FC964FF",
         "generation":{"providerID":"drawthings-nightshift","model":"sdxl_base","prompt":"oil painting",
                       "parameters":{"steps":30,"guidance":6.5,"strength":0.5,"seed":1234}}}
        """#
        let header = try InboxWire.decodeHeader(Data(json.utf8))
        XCTAssertEqual(header.kind, "photo")
        XCTAssertNil(header.filename)
        XCTAssertEqual(header.parentItemID, UUID(uuidString: "6F9619FF-8B86-D011-B42D-00C04FC964FF"))
        XCTAssertEqual(header.createdAt.timeIntervalSince1970, 1_797_822_855.926, accuracy: 0.01)
        XCTAssertNotNil(header.generationJSON)

        let meta = InboxMetadataMapper.metadata(for: header, now: Date(timeIntervalSince1970: 1_900_000_000))
        XCTAssertEqual(meta.kind, .photo)
        XCTAssertEqual(meta.source, .studio)
        let generation = try XCTUnwrap(meta.generation)
        XCTAssertEqual(generation.providerID, "drawthings-nightshift")
        XCTAssertEqual(generation.model, "sdxl_base")
        XCTAssertEqual(generation.prompt, "oil painting")
        XCTAssertEqual(generation.parameters["steps"], "30")
        XCTAssertEqual(generation.parameters["guidance"], "6.5")
        XCTAssertEqual(generation.parentItemID, header.parentItemID)
    }

    func testDateWithoutFractionDecodes() throws {
        let json = #"{"kind":"video","uti":"public.mpeg-4","source":"files","createdAt":"2026-01-02T03:04:05Z"}"#
        let header = try InboxWire.decodeHeader(Data(json.utf8))
        XCTAssertEqual(InboxWire.iso8601String(from: header.createdAt), "2026-01-02T03:04:05Z")
    }

    func testInvalidParentIDIsDropped() throws {
        let json = #"{"kind":"photo","uti":"public.jpeg","source":"files","createdAt":"2026-01-02T03:04:05Z","parentItemID":"not-a-uuid"}"#
        let header = try InboxWire.decodeHeader(Data(json.utf8))
        XCTAssertNil(header.parentItemID)
    }

    func testMissingDateIsRejected() {
        let json = #"{"kind":"photo","uti":"public.jpeg","source":"files"}"#
        XCTAssertThrowsError(try InboxWire.decodeHeader(Data(json.utf8)))
    }

    func testBadDateIsRejected() {
        let json = #"{"kind":"photo","uti":"public.jpeg","source":"files","createdAt":"yesterday"}"#
        XCTAssertThrowsError(try InboxWire.decodeHeader(Data(json.utf8)))
    }
}

// MARK: - Header → ImportMetadata

final class InboxMetadataMapperTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func header(kind: String = "photo", uti: String = "public.jpeg", source: String = "files",
                        createdAt: Date? = nil, filename: String? = nil) -> InboxHeader {
        InboxHeader(kind: kind, uti: uti, source: source,
                    createdAt: createdAt ?? Date(timeIntervalSince1970: 1_700_000_000), filename: filename)
    }

    func testDropCannotClaimIntruderOrDemoSource() {
        XCTAssertEqual(InboxMetadataMapper.metadata(for: header(source: "intruder"), now: now).source, .files)
        XCTAssertEqual(InboxMetadataMapper.metadata(for: header(source: "demo"), now: now).source, .files)
        XCTAssertEqual(InboxMetadataMapper.metadata(for: header(source: "nonsense"), now: now).source, .files)
        XCTAssertEqual(InboxMetadataMapper.metadata(for: header(source: "camera"), now: now).source, .camera)
    }

    func testLivePhotoLandsAsStill() {
        XCTAssertEqual(InboxMetadataMapper.metadata(for: header(kind: "livePhoto", uti: "public.heic"), now: now).kind, .photo)
    }

    func testUnknownKindFallsBackByType() {
        XCTAssertEqual(InboxMetadataMapper.metadata(for: header(kind: "?", uti: "com.compuserve.gif"), now: now).kind, .gif)
        XCTAssertEqual(InboxMetadataMapper.metadata(for: header(kind: "?", uti: "public.mpeg-4"), now: now).kind, .video)
    }

    func testUnknownUTIBecomesData() {
        XCTAssertEqual(InboxMetadataMapper.metadata(for: header(uti: ""), now: now).uti, "public.data")
    }

    func testFutureDatesAreClamped() {
        let future = now.addingTimeInterval(86_400 * 365)
        XCTAssertEqual(InboxMetadataMapper.metadata(for: header(createdAt: future), now: now).createdAt, now)
    }

    func testFilenamesAreSanitised() {
        XCTAssertEqual(InboxMetadataMapper.sanitizedFilename("../../etc/passwd"), "passwd")
        XCTAssertEqual(InboxMetadataMapper.sanitizedFilename("  .hidden.jpg "), "hidden.jpg")
        XCTAssertEqual(InboxMetadataMapper.sanitizedFilename("a:b.png"), "a-b.png")
        XCTAssertNil(InboxMetadataMapper.sanitizedFilename("..."))
        XCTAssertNil(InboxMetadataMapper.sanitizedFilename(nil))
    }

    func testGarbageGenerationIsIgnored() {
        XCTAssertNil(InboxMetadataMapper.generationMeta(from: Data("[1,2,3]".utf8)))
        XCTAssertNil(InboxMetadataMapper.generationMeta(from: Data("not json".utf8)))
        XCTAssertNil(InboxMetadataMapper.generationMeta(from: nil))
    }
}

// MARK: - Pairing links and paths

final class HarborPairingTests: XCTestCase {
    private let token = "q8Jz1v0kT3m9Lw2xYb7cRd4eFg6hNs5u"

    func testParsesFullLink() throws {
        let link = "sanctum-harbor://pair?host=100.101.102.103:7979&token=\(token)&name=Studio%20Mac"
        let pairing = try XCTUnwrap(HarborPairing.parse(link))
        XCTAssertEqual(pairing.host, "100.101.102.103")
        XCTAssertEqual(pairing.port, 7979)
        XCTAssertEqual(pairing.token, token)
        XCTAssertEqual(pairing.name, "Studio Mac")
        XCTAssertNil(pairing.vaultHint)
        XCTAssertEqual(pairing.hostAndPort, "100.101.102.103:7979")
        XCTAssertEqual(pairing.baseURL?.absoluteString, "http://100.101.102.103:7979")
    }

    func testDefaultPortAndMagicDNS() throws {
        let pairing = try XCTUnwrap(HarborPairing.parse("sanctum-harbor://pair?host=Mac.Tail1234.ts.net&token=\(token)"))
        XCTAssertEqual(pairing.host, "mac.tail1234.ts.net")
        XCTAssertEqual(pairing.port, HarborPairing.defaultPort)
        XCTAssertNil(pairing.name)
    }

    func testIPv6Host() throws {
        let pairing = try XCTUnwrap(HarborPairing.parse("sanctum-harbor://pair?host=%5Bfd7a:115c:a1e0::1%5D:7878&token=\(token)"))
        XCTAssertEqual(pairing.host, "fd7a:115c:a1e0::1")
        XCTAssertEqual(pairing.hostAndPort, "[fd7a:115c:a1e0::1]:7878")
    }

    func testFindsLinkInsidePastedText() throws {
        let text = "Pair your iPhone:\n  sanctum-harbor://pair?host=100.64.0.5&token=\(token)  (expires in 10 min)"
        let pairing = try XCTUnwrap(HarborPairing.parse(text))
        XCTAssertEqual(pairing.host, "100.64.0.5")
        XCTAssertEqual(pairing.token, token)
    }

    func testVaultHint() throws {
        let link = "sanctum-harbor://pair?host=100.64.0.5&token=\(token)&vault=6F9619FF-8B86-D011-B42D-00C04FC964FF"
        let pairing = try XCTUnwrap(HarborPairing.parse(link))
        XCTAssertEqual(pairing.vaultHint, "6f9619ff-8b86-d011-b42d-00c04fc964ff")
    }

    func testRejectsBadLinks() {
        XCTAssertNil(HarborPairing.parse("https://pair?host=100.64.0.5&token=\(token)"))
        XCTAssertNil(HarborPairing.parse("sanctum-harbor://unpair?host=100.64.0.5&token=\(token)"))
        XCTAssertNil(HarborPairing.parse("sanctum-harbor://pair?token=\(token)"))
        XCTAssertNil(HarborPairing.parse("sanctum-harbor://pair?host=100.64.0.5"))
        XCTAssertNil(HarborPairing.parse("sanctum-harbor://pair?host=100.64.0.5&token=short"))
        XCTAssertNil(HarborPairing.parse("sanctum-harbor://pair?host=100.64.0.5&token=has+plus/slash0000000000000"))
        XCTAssertNil(HarborPairing.parse("sanctum-harbor://pair?host=100.64.0.5:99999&token=\(token)"))
        XCTAssertNil(HarborPairing.parse("sanctum-harbor://pair?host=evil.com/path&token=\(token)"))
        XCTAssertNil(HarborPairing.parse("sanctum-harbor://pair?host=a:b:c&token=\(token)"))
        XCTAssertNil(HarborPairing.parse("no link here"))
    }

    private func link(_ host: String, lan: Bool = false) -> String {
        let field = host.replacingOccurrences(of: "[", with: "%5B").replacingOccurrences(of: "]", with: "%5D")
        return "sanctum-harbor://pair?host=\(field)&token=\(token)" + (lan ? "&lan=1" : "")
    }

    private static let tailnetHosts = ["100.64.0.5", "100.127.255.255", "[fd7a:115c:a1e0::1]", "[fd7a:115c:a1e0:ab12::9]",
                                       "mac.tail1234.ts.net", "studio-mac.tail-abc.ts.net"]
    // fd7a:115c:a1e1::1 is just outside Tailscale's /48 but inside fc00::/7, so it counts as LAN, not tailnet.
    private static let lanHosts = ["10.1.2.3", "172.16.0.1", "172.31.255.254", "192.168.1.20", "169.254.3.4", "127.0.0.1",
                                   "[fc00::5]", "[fe80::1]", "[::1]", "[fd7a:115c:a1e1::1]"]
    private static let neverHosts = ["evil.example.com", "8.8.8.8", "100.128.0.1", "100.63.255.255", "172.32.0.1",
                                     "11.0.0.1", "192.169.0.1", "[2001:4860::8888]", "[::ffff:8.8.8.8]", "[fe00::1]",
                                     "1.2.3", "010.0.0.1", "256.1.1.1", "ts.net", "tail1234.ts.net",
                                     "mac.ts.net.evil.com", "mac.tail1234.ts.net.", "a..b.local", "studio-mac.local",
                                     "localhost", "studio-mac"]

    func testAcceptsTailnetHostsOnlyByDefault() throws {
        for host in Self.tailnetHosts {
            let pairing = try XCTUnwrap(HarborPairing.parse(link(host)), host)
            XCTAssertFalse(pairing.allowsLAN, host)
            XCTAssertNotNil(HarborPairing.parseEndpoint(host), host)
        }
        for host in Self.lanHosts + Self.neverHosts {
            XCTAssertNil(HarborPairing.parse(link(host)), host)
            XCTAssertNil(HarborPairing.parseEndpoint(host), host)
        }
    }

    func testLANHostsNeedTheLANFlag() throws {
        for host in Self.lanHosts {
            let pairing = try XCTUnwrap(HarborPairing.parse(link(host, lan: true)), host)
            XCTAssertTrue(pairing.allowsLAN, host)
            XCTAssertNotNil(HarborPairing.parseEndpoint(host, allowLAN: true), host)
        }
        for host in Self.tailnetHosts {
            // lan=1 on a tailnet link changes nothing, so no warning is shown.
            let pairing = try XCTUnwrap(HarborPairing.parse(link(host, lan: true)), host)
            XCTAssertFalse(pairing.allowsLAN, host)
        }
        for host in Self.neverHosts {
            XCTAssertNil(HarborPairing.parse(link(host, lan: true)), host)
        }
        XCTAssertNil(HarborPairing.parse(link("192.168.1.20") + "&lan=yes"))
    }

    func testClientRefusesPublicHostEvenWhenBuiltDirectly() {
        let pairing = HarborPairing(host: "evil.example.com", port: 7878, token: token, name: nil, vaultHint: nil)
        XCTAssertThrowsError(try HarborClient(pairing: pairing)) { error in
            XCTAssertEqual(error as? HarborError, .invalidLink)
        }
        let tailnet = HarborPairing(host: "100.64.0.5", port: 7878, token: token, name: nil, vaultHint: nil)
        XCTAssertNoThrow(try HarborClient(pairing: tailnet))
    }

    func testClientTalksToLANOnlyWithTheFlag() {
        let lan = HarborPairing(host: "192.168.1.20", port: 7878, token: token, name: nil, vaultHint: nil)
        XCTAssertThrowsError(try HarborClient(pairing: lan)) { error in
            XCTAssertEqual(error as? HarborError, .invalidLink)
        }
        var flagged = lan
        flagged.allowsLAN = true
        XCTAssertNoThrow(try HarborClient(pairing: flagged))
        var local = flagged
        local.host = "studio-mac.local"
        XCTAssertThrowsError(try HarborClient(pairing: local))
    }

    func testPathRules() {
        XCTAssertTrue(HarborPath.isValid("keys.json"))
        XCTAssertTrue(HarborPath.isValid("blobs/ab/6f9619ff-8b86-d011-b42d-00c04fc964ff.original.snc"))
        XCTAssertFalse(HarborPath.isValid(""))
        XCTAssertFalse(HarborPath.isValid("../keys.json"))
        XCTAssertFalse(HarborPath.isValid("blobs//x.snc"))
        XCTAssertFalse(HarborPath.isValid("/abs"))
        XCTAssertFalse(HarborPath.isValid("blobs/./x"))
        XCTAssertFalse(HarborPath.isValid("space name"))
        XCTAssertFalse(HarborPath.isValid(String(repeating: "a", count: 201)))
    }

    func testVaultIDNormalisation() {
        XCTAssertEqual(HarborVaultID.normalized(" 6F9619FF-8B86-D011-B42D-00C04FC964FF\n"),
                       "6f9619ff-8b86-d011-b42d-00c04fc964ff")
        XCTAssertNil(HarborVaultID.normalized("not-a-uuid"))
    }
}

// MARK: - Mirror planning

final class MirrorPlanTests: XCTestCase {
    private func local(_ path: String, sha: String?, size: Int64 = 10) -> MirrorLocalFile {
        MirrorLocalFile(path: path, url: URL(fileURLWithPath: "/tmp/\(path)"), size: size, modified: Date(), sha256: sha)
    }

    func testUploadsChangedFilesInSafeOrder() {
        let localFiles = [
            local("keys.json", sha: "k"),
            local("index.snc", sha: "i2"),
            local("blobs/aa/b.original.snc", sha: "b"),
            local("blobs/aa/a.original.snc", sha: "a"),
        ]
        let remote = [
            HarborFileEntry(path: "blobs/aa/a.original.snc", size: 10, sha256: "a"),
            HarborFileEntry(path: "index.snc", size: 10, sha256: "i1"),
        ]
        let plan = MirrorPlan.make(local: localFiles, remote: remote)
        XCTAssertEqual(plan.uploads.map(\.path), ["blobs/aa/b.original.snc", "index.snc", "keys.json"])
        XCTAssertTrue(plan.deletions.isEmpty)
        XCTAssertEqual(plan.unreadable, 0)
    }

    func testDeletesOnlyRemovedBlobs() {
        let localFiles = [local("keys.json", sha: "k"), local("index.snc", sha: "i"), local("blobs/aa/a.original.snc", sha: "a")]
        let remote = [
            HarborFileEntry(path: "keys.json", size: 10, sha256: "k"),
            HarborFileEntry(path: "blobs/aa/a.original.snc", size: 10, sha256: "a"),
            HarborFileEntry(path: "blobs/bb/gone.original.snc", size: 10, sha256: "g"),
            HarborFileEntry(path: "notes.txt", size: 1, sha256: "n"),
        ]
        let plan = MirrorPlan.make(local: localFiles, remote: remote)
        XCTAssertEqual(plan.deletions, ["blobs/bb/gone.original.snc"])
        XCTAssertEqual(plan.uploads.map(\.path), ["index.snc"])
    }

    func testEmptyLocalBlobListNeverWipesTheMac() {
        let plan = MirrorPlan.make(local: [local("keys.json", sha: "k"), local("index.snc", sha: "i")],
                                   remote: [HarborFileEntry(path: "blobs/aa/a.original.snc", size: 10, sha256: "a")])
        XCTAssertTrue(plan.deletions.isEmpty)
    }

    func testLockedFilesAreCountedAndNotDeleted() {
        let plan = MirrorPlan.make(local: [local("keys.json", sha: "k"), local("blobs/aa/a.original.snc", sha: nil)],
                                   remote: [HarborFileEntry(path: "blobs/aa/a.original.snc", size: 10, sha256: "a")])
        XCTAssertEqual(plan.unreadable, 1)
        XCTAssertTrue(plan.deletions.isEmpty)
        XCTAssertEqual(plan.uploads.map(\.path), ["keys.json"])
    }

    func testSizeChangeForcesUpload() {
        let plan = MirrorPlan.make(local: [local("blobs/aa/a.original.snc", sha: "a", size: 11)],
                                   remote: [HarborFileEntry(path: "blobs/aa/a.original.snc", size: 10, sha256: "a")])
        XCTAssertEqual(plan.uploads.count, 1)
    }

    func testNextNightIsOneAMAndNeverTooSoon() throws {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = try XCTUnwrap(TimeZone(identifier: "UTC"))
        let evening = try XCTUnwrap(calendar.date(from: DateComponents(year: 2026, month: 12, day: 21, hour: 22)))
        let next = MirrorBackground.nextNight(after: evening, calendar: calendar)
        XCTAssertEqual(calendar.dateComponents([.day, .hour, .minute], from: next),
                       DateComponents(day: 22, hour: 1, minute: 0))

        let justBefore = try XCTUnwrap(calendar.date(from: DateComponents(year: 2026, month: 12, day: 22, hour: 0, minute: 30)))
        let skipped = MirrorBackground.nextNight(after: justBefore, calendar: calendar)
        XCTAssertEqual(calendar.dateComponents([.day, .hour], from: skipped), DateComponents(day: 23, hour: 1))
    }
}

// MARK: - Shared vector (cross-implementation)

/// The same bytes are in Harbor's tests (Harbor/Tests/HarborCoreTests/SNX1Tests.swift, `testOpensTheSharedVector`).
/// They were sealed by a third implementation, Python `cryptography` (X25519, HKDF-SHA256, AES-GCM), from fixed
/// inputs: recipient private key 01...20, ephemeral private key 21...40, nonce 41...4c (hex, consecutive bytes), and a
/// header shaped exactly like a Harbor Night shift result. If the phone and Harbor both open them, the two sides agree
/// on SNX1 byte for byte.
final class InboxSharedVectorTests: XCTestCase {
    static let recipientPrivateKey = Data((1...32).map { UInt8($0) })
    static let recipientPublicKeyHex = "07a37cbc142093c8b755dc1b10e86cb426374ad16aa853ed0bdfc0b2b86d1c7c"
    static let payload = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) + Data("night shift vector".utf8)
    static let sealedBase64 = """
    U05YMVhpr/RQVJcyy6rtXl35swptoxyw5XQrrVrUoado8aZ7QUJDREVGR0hJSktMIQTTI3yDLvezm4TUylI5MYIe7df22V3TZO1pMGCxrk9Q\
    oXteMk87+TSvtfAXstwVJnxzNbi1e/ryAeaaJLSwyr1TrPbM9PmnHp2FF/Dpe3g8H24RyS5MiYXhRTQs7H8QMpP0KUvqp3fuFG/PnmEnqitZ\
    zfSs7pBBJ0bDOgbDgcHtiI5xLUNWoXpLa24JhX38ZyBlPPtyqfh9xvLOLoNIuW0RUWvujRJ6v5NGXTOs2xnE3z6cr3CJEXQjGu64fVqHt+yl\
    hCH31WRGd5ARuc05pl2jB+B1PYYVqr2CmwhSlQSIHVyhTPD7j8ECUApdlEpEhS+zca+klLLk/ZAhgy/voNux1/owxkl11/zDoOEAAIo/WrZV\
    090VKO2+yjgzu6sE78kkxQllhI0p3LmXtWRACREPCsaVKy+0uuoddDfmFS3O/kjEgL9cagZLYe+55wMYRw1QqFc7kdLesjc4nfANN3RTx63g\
    NxctFGuN1btg2WBIKMYRkx+Z853uJslnZwZvGGgzywxYG/Na53iZoM/x9rCrjPOOJc4aKyfv/W8S+zKGgq3TY/nvqFqOMqXTW4sr7S0QMMUV\
    6AN9nZZAvBhD/0leScaDijcjfMG1Q6XeRP3EA00r1NESXiHj9qVTawCbSDpe6hL1QikxA3RvS6cM3C+nB2phytY1lKErF2Dr/OCFUAGh6qKV\
    C0A=
    """

    func testOpensTheSharedVector() throws {
        let key = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: Self.recipientPrivateKey)
        let publicHex = key.publicKey.rawRepresentation.map { String(format: "%02x", $0) }.joined()
        XCTAssertEqual(publicHex, Self.recipientPublicKeyHex)
        let sealed = try XCTUnwrap(Data(base64Encoded: Self.sealedBase64))
        XCTAssertEqual(sealed.count, 569)

        let opened = try InboxSeal.open(sealed, privateKey: key)
        XCTAssertEqual(opened.payload, Self.payload)
        let parent = UUID(uuidString: "0f0e0d0c-0b0a-4908-8706-050403020100")
        XCTAssertEqual(opened.header.kind, "photo")
        XCTAssertEqual(opened.header.uti, "public.png")
        XCTAssertEqual(opened.header.source, "studio")
        XCTAssertEqual(opened.header.filename, "Night shift 0f0e0d0c.png")
        XCTAssertEqual(opened.header.createdAt, Date(timeIntervalSince1970: 1_800_000_000))
        XCTAssertEqual(opened.header.parentItemID, parent)
        XCTAssertNotNil(opened.header.generationJSON)

        let meta = InboxMetadataMapper.metadata(for: opened.header, now: Date(timeIntervalSince1970: 1_900_000_000))
        XCTAssertEqual(meta.kind, .photo)
        XCTAssertEqual(meta.source, .studio)
        let generation = try XCTUnwrap(meta.generation)
        XCTAssertEqual(generation.providerID, "drawthings-nightshift")
        XCTAssertEqual(generation.model, "flux")
        XCTAssertEqual(generation.prompt, "35mm film")
        XCTAssertEqual(generation.seed, 42)
        XCTAssertEqual(generation.parameters["shift"], "night")
        XCTAssertEqual(generation.parameters["strength"], "0.45")
        XCTAssertEqual(generation.parentItemID, parent)
        XCTAssertEqual(generation.createdAt, Date(timeIntervalSince1970: 1_800_000_000))

        // One flipped bit anywhere fails authentication.
        var tampered = sealed
        tampered[100] ^= 0x01
        XCTAssertThrowsError(try InboxSeal.open(tampered, privateKey: key))
    }

    /// The phone writes headers with the same keys, date form and lowercase UUIDs as the vector's header.
    func testPhoneHeaderMatchesTheVectorShape() throws {
        let parent = try XCTUnwrap(UUID(uuidString: "0F0E0D0C-0B0A-4908-8706-050403020100"))
        let header = InboxHeader(kind: "photo", uti: "public.png", source: "studio",
                                 createdAt: Date(timeIntervalSince1970: 1_800_000_000),
                                 filename: "Night shift 0f0e0d0c.png", parentItemID: parent)
        let text = try XCTUnwrap(String(data: try InboxWire.encodeHeader(header), encoding: .utf8))
        XCTAssertEqual(text, #"{"createdAt":"2027-01-15T08:00:00Z","filename":"Night shift 0f0e0d0c.png","kind":"photo","parentItemID":"0f0e0d0c-0b0a-4908-8706-050403020100","source":"studio","uti":"public.png"}"#)
    }
}

// MARK: - Request signatures

final class HarborSignerTests: XCTestCase {
    private let token = "q8Jz1v0kT3m9Lw2xYb7cRd4eFg6hNs5u"
    private let helloSHA = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"

    /// The same vectors as Harbor's AuthTests.testSignatureKnownAnswers: both sides must agree byte for byte.
    func testKnownAnswers() {
        XCTAssertEqual(HarborSigner.emptyBodySHA256, HarborHash.sha256Hex(of: Data()))
        XCTAssertEqual(HarborSigner.canonicalString(method: "get", path: "/v1/hello", date: "1700000000",
                                                    bodySHA256: HarborSigner.emptyBodySHA256),
                       "GET\n/v1/hello\n1700000000\n" + HarborSigner.emptyBodySHA256)
        XCTAssertEqual(HarborSigner.signature(token: token, method: "GET", path: "/v1/hello", date: "1700000000",
                                              bodySHA256: HarborSigner.emptyBodySHA256),
                       "100f90b60065123a5e2bb821ea76bf62f27506b605263f5b4efbf5fbd4ad733b")
        XCTAssertEqual(HarborSigner.signature(token: token, method: "PUT",
                                              path: "/v1/vaults/3f2504e0-4f89-41d3-9a0c-0305e82c3301/files/blobs%2Fab%2Fx.snc",
                                              date: "1700000000", bodySHA256: helloSHA.uppercased()),
                       "304b9bed2f810e939ab44e175b080b8f9b87d2aab5e6a24bd636f7d936d7d93e")
    }

    func testSignedRequestCarriesHeadersAndNoToken() throws {
        var request = URLRequest(url: try XCTUnwrap(URL(string: "http://100.64.0.5:7878/v1/hello")))
        request.httpMethod = "GET"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let signed = HarborSigner.signed(request, token: token, now: Date(timeIntervalSince1970: 1_700_000_000.9),
                                         ledger: HarborSignatureLedger())
        XCTAssertEqual(signed.value(forHTTPHeaderField: HarborSigner.dateHeader), "1700000000")
        XCTAssertEqual(signed.value(forHTTPHeaderField: HarborSigner.contentHashHeader), HarborSigner.emptyBodySHA256)
        XCTAssertEqual(signed.value(forHTTPHeaderField: HarborSigner.signatureHeader),
                       "100f90b60065123a5e2bb821ea76bf62f27506b605263f5b4efbf5fbd4ad733b")
        XCTAssertNil(signed.value(forHTTPHeaderField: "Authorization"))
        for (_, value) in signed.allHTTPHeaderFields ?? [:] {
            XCTAssertFalse(value.contains(token))
        }
    }

    func testRepeatsMoveToTheNextSecondAndKeepTheBodyHash() throws {
        var request = URLRequest(url: try XCTUnwrap(URL(string: "http://100.64.0.5:7878/v1/jobs")))
        request.httpMethod = "POST"
        let ledger = HarborSignatureLedger()
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let first = HarborSigner.signed(request, token: token, bodySHA256: helloSHA, now: now, ledger: ledger)
        let second = HarborSigner.signed(first, token: token, now: now, ledger: ledger)
        XCTAssertEqual(first.value(forHTTPHeaderField: HarborSigner.dateHeader), "1700000000")
        XCTAssertEqual(second.value(forHTTPHeaderField: HarborSigner.dateHeader), "1700000001")
        XCTAssertEqual(second.value(forHTTPHeaderField: HarborSigner.contentHashHeader), helloSHA)
        XCTAssertNotEqual(first.value(forHTTPHeaderField: HarborSigner.signatureHeader),
                          second.value(forHTTPHeaderField: HarborSigner.signatureHeader))
    }

    func testLedgerForgetsAfterTheReplayWindow() {
        let ledger = HarborSignatureLedger()
        XCTAssertTrue(ledger.claim(date: 100, signature: "a", now: 100))
        XCTAssertFalse(ledger.claim(date: 100, signature: "a", now: 100))
        XCTAssertTrue(ledger.claim(date: 100, signature: "b", now: 100))
        XCTAssertTrue(ledger.claim(date: 101, signature: "a", now: 100))
    }
}

// MARK: - Night-shift photos leave without metadata

final class NightShiftMetadataTests: XCTestCase {
    private func jpegWithLocation() throws -> Data {
        let context = try XCTUnwrap(CGContext(data: nil, width: 64, height: 48, bitsPerComponent: 8, bytesPerRow: 0,
                                              space: CGColorSpaceCreateDeviceRGB(),
                                              bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
        context.setFillColor(CGColor(red: 0.2, green: 0.5, blue: 0.8, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: 64, height: 48))
        let image = try XCTUnwrap(context.makeImage())
        let output = NSMutableData()
        let destination = try XCTUnwrap(CGImageDestinationCreateWithData(output as CFMutableData,
                                                                         UTType.jpeg.identifier as CFString, 1, nil))
        let properties: [CFString: Any] = [
            kCGImagePropertyGPSDictionary: [
                kCGImagePropertyGPSLatitude: 48.8584, kCGImagePropertyGPSLatitudeRef: "N",
                kCGImagePropertyGPSLongitude: 2.2945, kCGImagePropertyGPSLongitudeRef: "E",
            ] as [CFString: Any],
            kCGImagePropertyTIFFDictionary: [kCGImagePropertyTIFFMake: "TestCam", kCGImagePropertyTIFFModel: "One"] as [CFString: Any],
            kCGImagePropertyExifDictionary: [kCGImagePropertyExifDateTimeOriginal: "2026:01:02 03:04:05",
                                             kCGImagePropertyExifUserComment: "private note"] as [CFString: Any],
        ]
        CGImageDestinationAddImage(destination, image, properties as CFDictionary)
        XCTAssertTrue(CGImageDestinationFinalize(destination))
        return output as Data
    }

    private func properties(_ data: Data) throws -> [String: Any] {
        let source = try XCTUnwrap(CGImageSourceCreateWithData(data as CFData, nil))
        return try XCTUnwrap(CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [String: Any])
    }

    func testReencodeStripsLocationAndCameraMetadata() throws {
        let original = try jpegWithLocation()
        let before = try properties(original)
        XCTAssertNotNil(before[kCGImagePropertyGPSDictionary as String], "the fixture should carry GPS")

        let reencoded = try XCTUnwrap(NightShiftClient.reencodeJPEG(original, maxLongEdge: 32))
        let after = try properties(reencoded)
        XCTAssertNil(after[kCGImagePropertyGPSDictionary as String])
        let tiff = after[kCGImagePropertyTIFFDictionary as String] as? [String: Any]
        XCTAssertNil(tiff?[kCGImagePropertyTIFFMake as String])
        XCTAssertNil(tiff?[kCGImagePropertyTIFFModel as String])
        let exif = after[kCGImagePropertyExifDictionary as String] as? [String: Any]
        XCTAssertNil(exif?[kCGImagePropertyExifDateTimeOriginal as String])
        XCTAssertNil(exif?[kCGImagePropertyExifUserComment as String])
        XCTAssertNil(after[kCGImagePropertyIPTCDictionary as String])
        let width = after[kCGImagePropertyPixelWidth as String] as? Int ?? 0
        let height = after[kCGImagePropertyPixelHeight as String] as? Int ?? 0
        XCTAssertGreaterThan(width, 0)
        XCTAssertLessThanOrEqual(max(width, height), 32)
    }
}
