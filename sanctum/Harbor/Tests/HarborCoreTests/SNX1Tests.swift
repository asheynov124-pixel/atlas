import XCTest
import CryptoKit
@testable import HarborCore

final class SNX1Tests: XCTestCase {
    let recipient = Curve25519.KeyAgreement.PrivateKey()

    func header() -> SNX1Header {
        SNX1Header(kind: "photo", uti: "public.png", source: "studio",
                   createdAt: Date(timeIntervalSince1970: 1_800_000_000), filename: "Night shift 1.png",
                   parentItemID: UUID(),
                   generation: SNX1Generation(providerID: "drawthings-nightshift", model: "flux", prompt: "35mm film",
                                              seed: 42, parameters: ["strength": "0.45"],
                                              createdAt: Date(timeIntervalSince1970: 1_800_000_000)))
    }

    func testSealOpenRoundTrip() throws {
        let payload = Data((0..<10_000).map { UInt8(truncatingIfNeeded: $0 &* 31) })
        let h = header()
        let sealed = try SNX1.seal(payload: payload, header: h, recipientPublicKey: recipient.publicKey.rawRepresentation)
        let opened = try SNX1.open(sealed, privateKey: recipient)
        XCTAssertEqual(opened.payload, payload)
        XCTAssertEqual(opened.header, h)
    }

    func testEmptyPayload() throws {
        let sealed = try SNX1.seal(payload: Data(), header: header(), recipientPublicKey: recipient.publicKey.rawRepresentation)
        XCTAssertEqual(try SNX1.open(sealed, privateKey: recipient).payload, Data())
    }

    func testLayout() throws {
        let payload = Data("hello".utf8)
        let headerJSON = Data(#"{"kind":"photo"}"#.utf8)
        let sealed = try SNX1.seal(payload: payload, headerJSON: headerJSON,
                                   recipientPublicKey: recipient.publicKey.rawRepresentation)
        XCTAssertEqual(Data(sealed.prefix(4)), Data("SNX1".utf8))
        // magic + ephemeral key + nonce + (length prefix + header + payload) + tag
        XCTAssertEqual(sealed.count, 4 + 32 + 12 + (4 + headerJSON.count + payload.count) + 16)
        // A fresh ephemeral key every time.
        let again = try SNX1.seal(payload: payload, headerJSON: headerJSON,
                                  recipientPublicKey: recipient.publicKey.rawRepresentation)
        XCTAssertNotEqual(Data(sealed[4..<36]), Data(again[4..<36]))
    }

    /// Decrypts by hand, straight from the spec, without SNX1.open.
    func testMatchesTheSpecByHand() throws {
        let payload = Data("payload bytes".utf8)
        let headerJSON = Data(#"{"kind":"photo","uti":"public.png","source":"files","createdAt":"2027-01-01T00:00:00Z"}"#.utf8)
        let sealed = [UInt8](try SNX1.seal(payload: payload, headerJSON: headerJSON,
                                           recipientPublicKey: recipient.publicKey.rawRepresentation))

        let ephemeralRaw = Data(sealed[4..<36])
        let ephemeral = try Curve25519.KeyAgreement.PublicKey(rawRepresentation: ephemeralRaw)
        let shared = try recipient.sharedSecretFromKeyAgreement(with: ephemeral)
        let key = shared.hkdfDerivedSymmetricKey(using: SHA256.self,
                                                 salt: ephemeralRaw + recipient.publicKey.rawRepresentation,
                                                 sharedInfo: Data("sanctum.inbox.v1".utf8), outputByteCount: 32)
        let nonce = try AES.GCM.Nonce(data: Data(sealed[36..<48]))
        let body = Data(sealed[48..<(sealed.count - 16)])
        let tag = Data(sealed[(sealed.count - 16)...])
        let box = try AES.GCM.SealedBox(nonce: nonce, ciphertext: body, tag: tag)
        let plain = [UInt8](try AES.GCM.open(box, using: key, authenticating: Data("SNX1".utf8) + ephemeralRaw))

        let length = Int(plain[0]) << 24 | Int(plain[1]) << 16 | Int(plain[2]) << 8 | Int(plain[3])
        XCTAssertEqual(length, headerJSON.count)
        XCTAssertEqual(Data(plain[4..<(4 + length)]), headerJSON)
        XCTAssertEqual(Data(plain[(4 + length)...]), payload)
    }

    func testWrongKeyFails() throws {
        let sealed = try SNX1.seal(payload: Data("x".utf8), header: header(),
                                   recipientPublicKey: recipient.publicKey.rawRepresentation)
        XCTAssertThrowsError(try SNX1.open(sealed, privateKey: Curve25519.KeyAgreement.PrivateKey())) {
            XCTAssertEqual($0 as? SNX1Error, .authenticationFailed)
        }
    }

    func testTamperingFails() throws {
        let sealed = try SNX1.seal(payload: Data("secret".utf8), header: header(),
                                   recipientPublicKey: recipient.publicKey.rawRepresentation)
        // Flipping any byte after the magic breaks authentication (the key, the nonce, the body or the tag).
        for index in [4, 20, 36, 47, 48, sealed.count / 2, sealed.count - 1] {
            var bad = sealed
            bad[bad.startIndex + index] ^= 0x01
            XCTAssertThrowsError(try SNX1.open(bad, privateKey: recipient), "byte \(index)")
        }
    }

    func testBadMagicAndTruncation() throws {
        let sealed = try SNX1.seal(payload: Data("x".utf8), header: header(),
                                   recipientPublicKey: recipient.publicKey.rawRepresentation)
        var wrongMagic = sealed
        wrongMagic[wrongMagic.startIndex] = UInt8(ascii: "X")
        XCTAssertThrowsError(try SNX1.open(wrongMagic, privateKey: recipient)) { XCTAssertEqual($0 as? SNX1Error, .badMagic) }
        XCTAssertThrowsError(try SNX1.open(Data("SN".utf8), privateKey: recipient)) { XCTAssertEqual($0 as? SNX1Error, .truncated) }
        XCTAssertThrowsError(try SNX1.open(Data(sealed.prefix(50)), privateKey: recipient)) {
            XCTAssertEqual($0 as? SNX1Error, .truncated)
        }
        XCTAssertThrowsError(try SNX1.open(Data(sealed.dropLast()), privateKey: recipient))
    }

    func testRejectsBadRecipientKeys() {
        XCTAssertThrowsError(try SNX1.seal(payload: Data(), header: header(), recipientPublicKey: Data(count: 31))) {
            XCTAssertEqual($0 as? SNX1Error, .badRecipientKey)
        }
    }

    func testHeaderJSONShape() throws {
        let h = header()
        let sealed = try SNX1.seal(payload: Data(), header: h, recipientPublicKey: recipient.publicKey.rawRepresentation)
        let raw = try SNX1.openRaw(sealed, privateKey: recipient)
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: raw.headerJSON) as? [String: Any])
        XCTAssertEqual(object["kind"] as? String, "photo")
        XCTAssertEqual(object["uti"] as? String, "public.png")
        XCTAssertEqual(object["source"] as? String, "studio")
        XCTAssertEqual(object["createdAt"] as? String, "2027-01-15T08:00:00Z")
        let generation = try XCTUnwrap(object["generation"] as? [String: Any])
        XCTAssertEqual(generation["providerID"] as? String, "drawthings-nightshift")
        XCTAssertNotNil(generation["parameters"] as? [String: String])
        XCTAssertNotNil(generation["createdAt"] as? String)
        // UUIDs go out lowercase, like every other id in the protocol (the phone accepts either case).
        XCTAssertEqual(object["parentItemID"] as? String, h.parentItemID?.uuidString.lowercased())
        XCTAssertNil(generation["negativePrompt"], "absent optionals are left out, not null")
        XCTAssertEqual(generation["seed"] as? Int, 42)
    }

    // MARK: - Shared vector

    /// The same bytes are in the phone's tests (SanctumTests/InboxTests.swift, `InboxSharedVectorTests`).
    /// They were sealed by a third implementation, Python `cryptography` (X25519, HKDF-SHA256, AES-GCM), from fixed
    /// inputs: recipient private key 01...20, ephemeral private key 21...40, nonce 41...4c (hex, consecutive bytes).
    /// If Harbor and the phone both open them, the two sides agree on SNX1 byte for byte.
    static let vectorRecipientPrivateKey = Data((1...32).map { UInt8($0) })
    static let vectorRecipientPublicKeyHex = "07a37cbc142093c8b755dc1b10e86cb426374ad16aa853ed0bdfc0b2b86d1c7c"
    static let vectorPayload = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) + Data("night shift vector".utf8)
    static let vectorSealedBase64 = """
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
        let key = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: Self.vectorRecipientPrivateKey)
        let publicHex = key.publicKey.rawRepresentation.map { String(format: "%02x", $0) }.joined()
        XCTAssertEqual(publicHex, Self.vectorRecipientPublicKeyHex)
        let sealed = try XCTUnwrap(Data(base64Encoded: Self.vectorSealedBase64))
        XCTAssertEqual(sealed.count, 569)

        let raw = try SNX1.openRaw(sealed, privateKey: key)
        XCTAssertEqual(raw.headerJSON.count, 475)
        XCTAssertEqual(raw.payload, Self.vectorPayload)

        let opened = try SNX1.open(sealed, privateKey: key)
        let parent = UUID(uuidString: "0f0e0d0c-0b0a-4908-8706-050403020100")
        XCTAssertEqual(opened.header.kind, "photo")
        XCTAssertEqual(opened.header.uti, "public.png")
        XCTAssertEqual(opened.header.source, "studio")
        XCTAssertEqual(opened.header.filename, "Night shift 0f0e0d0c.png")
        XCTAssertEqual(opened.header.createdAt, Date(timeIntervalSince1970: 1_800_000_000))
        XCTAssertEqual(opened.header.parentItemID, parent)
        let generation = try XCTUnwrap(opened.header.generation)
        XCTAssertEqual(generation.providerID, "drawthings-nightshift")
        XCTAssertEqual(generation.model, "flux")
        XCTAssertEqual(generation.prompt, "35mm film")
        XCTAssertEqual(generation.seed, 42)
        XCTAssertEqual(generation.parameters["shift"], "night")
        XCTAssertEqual(generation.parameters["steps"], "24")
        XCTAssertEqual(generation.parentItemID, parent)
        XCTAssertEqual(generation.createdAt, Date(timeIntervalSince1970: 1_800_000_000))

        // One flipped bit anywhere fails authentication.
        var tampered = sealed
        tampered[100] ^= 0x01
        XCTAssertThrowsError(try SNX1.open(tampered, privateKey: key))
    }
}
