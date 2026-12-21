import XCTest
@testable import Sanctum

// Each vault slot keeps its own Mac pairing and Studio computer addresses, so a session in one vault can't
// redirect where another vault's photos go. The primary slot keeps the keys and Keychain account it always had.

/// In-memory stand-in for the Keychain.
private final class MemoryTokenStore: HarborTokenStore {
    var tokens: [String: String] = [:]

    func readToken(account: String) -> String? { tokens[account] }
    func writeToken(_ token: String, account: String) throws { tokens[account] = token }
    func deleteToken(account: String) { tokens[account] = nil }
}

final class HarborSettingsSlotTests: XCTestCase {
    private let primaryToken = "q8Jz1v0kT3m9Lw2xYb7cRd4eFg6hNs5u"
    private let decoyToken = "Zr4Wq9Lm2Np7Ks1Xv8Bc3Dt6Fg0Hj5Ya"

    private func makeDefaults() throws -> (UserDefaults, String) {
        let suite = "HarborSettingsSlotTests-\(UUID().uuidString)"
        return (try XCTUnwrap(UserDefaults(suiteName: suite)), suite)
    }

    private func pairing(_ host: String, token: String, name: String? = nil) -> HarborPairing {
        HarborPairing(host: host, port: 7878, token: token, name: name, vaultHint: nil)
    }

    func testPrimaryKeepsTheOriginalKeysAndKeychainAccount() throws {
        let (defaults, suite) = try makeDefaults()
        defer { defaults.removePersistentDomain(forName: suite) }
        let tokens = MemoryTokenStore()

        try HarborSettings.save(pairing("100.101.102.103", token: primaryToken), displayName: "Studio Mac",
                                slot: .primary, defaults: defaults, tokens: tokens)

        XCTAssertEqual(defaults.string(forKey: "harbor.host"), "100.101.102.103:7878")
        XCTAssertEqual(defaults.string(forKey: "harbor.name"), "Studio Mac")
        XCTAssertEqual(tokens.tokens["token"], primaryToken)
        XCTAssertEqual(HarborKeychain.account(for: .primary), "token")
        XCTAssertEqual(HarborSettings.hostKey(for: .primary), "harbor.host")
        XCTAssertEqual(HarborSettings.nameKey(for: .primary), "harbor.name")
        XCTAssertEqual(HarborSettings.lanKey(for: .primary), "harbor.lan")

        let loaded = try XCTUnwrap(HarborSettings.load(slot: .primary, defaults: defaults, tokens: tokens))
        XCTAssertEqual(loaded.host, "100.101.102.103")
        XCTAssertEqual(loaded.token, primaryToken)
        XCTAssertEqual(HarborSettings.displayName(slot: .primary, defaults: defaults), "Studio Mac")
    }

    func testAnExistingPrimaryPairingStillLoads() throws {
        let (defaults, suite) = try makeDefaults()
        defer { defaults.removePersistentDomain(forName: suite) }
        let tokens = MemoryTokenStore()
        // Written by a build from before pairings were kept per slot.
        defaults.set("100.101.102.103:7878", forKey: "harbor.host")
        tokens.tokens["token"] = primaryToken

        XCTAssertNotNil(HarborSettings.load(slot: .primary, defaults: defaults, tokens: tokens))
        XCTAssertNil(HarborSettings.load(slot: .decoy, defaults: defaults, tokens: tokens))
        XCTAssertFalse(HarborSettings.isPaired(slot: .decoy, defaults: defaults, tokens: tokens))
    }

    func testDecoyPairingIsSeparateFromPrimary() throws {
        let (defaults, suite) = try makeDefaults()
        defer { defaults.removePersistentDomain(forName: suite) }
        let tokens = MemoryTokenStore()

        try HarborSettings.save(pairing("100.101.102.103", token: primaryToken, name: "Real"),
                                slot: .primary, defaults: defaults, tokens: tokens)
        // A pairing made inside the decoy vault must not replace the primary's Mac.
        try HarborSettings.save(pairing("100.90.1.2", token: decoyToken, name: "Other"),
                                slot: .decoy, defaults: defaults, tokens: tokens)

        let primary = try XCTUnwrap(HarborSettings.load(slot: .primary, defaults: defaults, tokens: tokens))
        let decoy = try XCTUnwrap(HarborSettings.load(slot: .decoy, defaults: defaults, tokens: tokens))
        XCTAssertEqual(primary.host, "100.101.102.103")
        XCTAssertEqual(primary.token, primaryToken)
        XCTAssertEqual(decoy.host, "100.90.1.2")
        XCTAssertEqual(decoy.token, decoyToken)
        XCTAssertEqual(defaults.string(forKey: "harbor.host"), "100.101.102.103:7878")
        XCTAssertEqual(defaults.string(forKey: "harbor.host.decoy"), "100.90.1.2:7878")
        XCTAssertEqual(tokens.tokens["token"], primaryToken)
        XCTAssertEqual(tokens.tokens["token.decoy"], decoyToken)
        XCTAssertEqual(HarborSettings.displayName(slot: .primary, defaults: defaults), "Real")
        XCTAssertEqual(HarborSettings.displayName(slot: .decoy, defaults: defaults), "Other")
    }

    func testLANFlagIsPerSlot() throws {
        let (defaults, suite) = try makeDefaults()
        defer { defaults.removePersistentDomain(forName: suite) }
        let tokens = MemoryTokenStore()
        var lan = pairing("192.168.1.20", token: decoyToken)
        lan.allowsLAN = true

        try HarborSettings.save(lan, slot: .decoy, defaults: defaults, tokens: tokens)

        XCTAssertTrue(defaults.bool(forKey: "harbor.lan.decoy"))
        XCTAssertFalse(defaults.bool(forKey: "harbor.lan"))
        XCTAssertEqual(HarborSettings.load(slot: .decoy, defaults: defaults, tokens: tokens)?.allowsLAN, true)
        // The primary slot never borrows the decoy's LAN flag (nor its host).
        defaults.set("192.168.1.20:7878", forKey: "harbor.host")
        tokens.tokens["token"] = primaryToken
        XCTAssertNil(HarborSettings.load(slot: .primary, defaults: defaults, tokens: tokens))
    }

    func testClearingOneSlotLeavesTheOther() throws {
        let (defaults, suite) = try makeDefaults()
        defer { defaults.removePersistentDomain(forName: suite) }
        let tokens = MemoryTokenStore()
        try HarborSettings.save(pairing("100.101.102.103", token: primaryToken, name: "Real"),
                                slot: .primary, defaults: defaults, tokens: tokens)
        try HarborSettings.save(pairing("100.90.1.2", token: decoyToken, name: "Other"),
                                slot: .decoy, defaults: defaults, tokens: tokens)

        // Unpair inside the decoy.
        HarborSettings.clear(slot: .decoy, defaults: defaults, tokens: tokens)

        XCTAssertNil(HarborSettings.load(slot: .decoy, defaults: defaults, tokens: tokens))
        XCTAssertNil(tokens.tokens["token.decoy"])
        XCTAssertNil(defaults.string(forKey: "harbor.name.decoy"))
        let primary = try XCTUnwrap(HarborSettings.load(slot: .primary, defaults: defaults, tokens: tokens))
        XCTAssertEqual(primary.token, primaryToken)
        XCTAssertEqual(HarborSettings.displayName(slot: .primary, defaults: defaults), "Real")
    }

    func testClearAllForgetsEverySlot() throws {
        let (defaults, suite) = try makeDefaults()
        defer { defaults.removePersistentDomain(forName: suite) }
        let tokens = MemoryTokenStore()
        try HarborSettings.save(pairing("100.101.102.103", token: primaryToken),
                                slot: .primary, defaults: defaults, tokens: tokens)
        try HarborSettings.save(pairing("100.90.1.2", token: decoyToken), slot: .decoy, defaults: defaults, tokens: tokens)

        HarborSettings.clearAll(defaults: defaults, tokens: tokens)

        for slot in VaultSlot.allCases {
            XCTAssertNil(HarborSettings.load(slot: slot, defaults: defaults, tokens: tokens), slot.rawValue)
            XCTAssertNil(defaults.string(forKey: HarborSettings.hostKey(for: slot)), slot.rawValue)
        }
        XCTAssertTrue(tokens.tokens.isEmpty)
    }
}

final class LocalBackendSettingsSlotTests: XCTestCase {
    func testAddressesArePerSlotAndPrimaryKeepsTheOriginalKeys() throws {
        let suite = "LocalBackendSettingsSlotTests-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }

        LocalBackendSettings.setDrawThingsBaseURL("http://100.101.102.103:7860", for: .primary, defaults: defaults)
        LocalBackendSettings.setComfyBaseURL("http://100.101.102.103:8188", for: .primary, defaults: defaults)
        // Set inside the decoy: must not move the primary's backends.
        LocalBackendSettings.setDrawThingsBaseURL("http://192.168.1.20:7860", for: .decoy, defaults: defaults)

        XCTAssertEqual(defaults.string(forKey: "studio.drawthings.url"), "http://100.101.102.103:7860")
        XCTAssertEqual(defaults.string(forKey: "studio.comfy.url"), "http://100.101.102.103:8188")
        XCTAssertEqual(defaults.string(forKey: "studio.drawthings.url.decoy"), "http://192.168.1.20:7860")
        XCTAssertEqual(LocalBackendSettings.drawThingsBaseURL(for: .primary, defaults: defaults), "http://100.101.102.103:7860")
        XCTAssertEqual(LocalBackendSettings.drawThingsBaseURL(for: .decoy, defaults: defaults), "http://192.168.1.20:7860")
        XCTAssertEqual(LocalBackendSettings.comfyBaseURL(for: .decoy, defaults: defaults), "")

        defaults.set("sdxl.safetensors", forKey: "studio.comfy.checkpoint")
        XCTAssertEqual(LocalBackendSettings.comfyCheckpoint(for: .primary, defaults: defaults), "sdxl.safetensors")
        XCTAssertEqual(LocalBackendSettings.comfyCheckpoint(for: .decoy, defaults: defaults), "")
    }

    func testClearingIsPerSlotAndClearAllForgetsEverySlot() throws {
        let suite = "LocalBackendSettingsSlotTests-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        for slot in VaultSlot.allCases {
            LocalBackendSettings.setDrawThingsBaseURL("http://100.101.102.103:7860", for: slot, defaults: defaults)
            LocalBackendSettings.setComfyBaseURL("http://100.101.102.103:8188", for: slot, defaults: defaults)
        }

        LocalBackendSettings.clear(slot: .decoy, defaults: defaults)
        XCTAssertEqual(LocalBackendSettings.drawThingsBaseURL(for: .decoy, defaults: defaults), "")
        XCTAssertEqual(LocalBackendSettings.drawThingsBaseURL(for: .primary, defaults: defaults), "http://100.101.102.103:7860")

        LocalBackendSettings.clearAll(defaults: defaults)
        for slot in VaultSlot.allCases {
            XCTAssertEqual(LocalBackendSettings.drawThingsBaseURL(for: slot, defaults: defaults), "", slot.rawValue)
            XCTAssertEqual(LocalBackendSettings.comfyBaseURL(for: slot, defaults: defaults), "", slot.rawValue)
        }
    }

    func testProvidersAreBoundToTheirSlot() {
        let primary = StudioProviders.all(for: .primary)
        let decoy = StudioProviders.all(for: .decoy)
        XCTAssertEqual(primary.map { $0.id }, decoy.map { $0.id })
        XCTAssertEqual((StudioProviders.provider(id: "drawthings", slot: .decoy) as? DrawThingsProvider)?.slot, .decoy)
        XCTAssertEqual((StudioProviders.provider(id: "comfyui", slot: .primary) as? ComfyUIProvider)?.slot, .primary)
        XCTAssertEqual((StudioProviders.provider(id: "openai", slot: .decoy) as? OpenAIProvider)?.slot, .decoy)
        XCTAssertEqual((StudioProviders.provider(id: "xai", slot: .decoy) as? XAIProvider)?.slot, .decoy)
        XCTAssertEqual((StudioProviders.provider(id: "gemini", slot: .primary) as? GeminiProvider)?.slot, .primary)
        XCTAssertEqual((StudioProviders.provider(id: "elevenlabs", slot: .decoy) as? ElevenLabsProvider)?.slot, .decoy)
    }
}

/// In-memory stand-in for the Studio Keychain.
private final class MemoryKeyStore: StudioKeySecretStore {
    var keys: [String: String] = [:]

    func readKey(account: String) -> String? { keys[account] }
    func writeKey(_ key: String, account: String) { keys[account] = key }
    func deleteKey(account: String) { keys[account] = nil }
}

final class APIKeyStoreSlotTests: XCTestCase {
    // Placeholders, not real keys.
    private let primaryKey = "primary-placeholder-key"
    private let decoyKey = "decoy-placeholder-key"

    func testPrimaryKeepsTheOriginalAccountsAndTheDecoyHasItsOwn() {
        let secrets = MemoryKeyStore()
        APIKeyStore.setKey(primaryKey, for: "openai", slot: .primary, secrets: secrets)
        // Saved inside the decoy: must not replace (or reveal) the primary's key.
        APIKeyStore.setKey(" \(decoyKey)\n", for: "openai", slot: .decoy, secrets: secrets)

        XCTAssertEqual(APIKeyStore.account(for: "openai", slot: .primary), "openai")
        XCTAssertEqual(APIKeyStore.account(for: "openai", slot: .decoy), "openai.decoy")
        XCTAssertEqual(secrets.keys["openai"], primaryKey)
        XCTAssertEqual(secrets.keys["openai.decoy"], decoyKey)
        XCTAssertEqual(APIKeyStore.key(for: "openai", slot: .primary, secrets: secrets), primaryKey)
        XCTAssertEqual(APIKeyStore.key(for: "openai", slot: .decoy, secrets: secrets), decoyKey)
        XCTAssertNil(APIKeyStore.key(for: "gemini", slot: .decoy, secrets: secrets))
    }

    func testAnExistingPrimaryKeyStillLoadsAndIsNotSeenByTheDecoy() {
        let secrets = MemoryKeyStore()
        // Written by a build from before keys were kept per slot.
        secrets.keys["elevenlabs"] = primaryKey

        XCTAssertEqual(APIKeyStore.key(for: "elevenlabs", slot: .primary, secrets: secrets), primaryKey)
        XCTAssertNil(APIKeyStore.key(for: "elevenlabs", slot: .decoy, secrets: secrets))
    }

    func testRemovingAKeyInOneSlotLeavesTheOther() {
        let secrets = MemoryKeyStore()
        APIKeyStore.setKey(primaryKey, for: "xai", slot: .primary, secrets: secrets)
        APIKeyStore.setKey(decoyKey, for: "xai", slot: .decoy, secrets: secrets)

        APIKeyStore.setKey(nil, for: "xai", slot: .decoy, secrets: secrets)

        XCTAssertNil(APIKeyStore.key(for: "xai", slot: .decoy, secrets: secrets))
        XCTAssertEqual(APIKeyStore.key(for: "xai", slot: .primary, secrets: secrets), primaryKey)
    }

    func testClearingIsPerSlotAndClearAllForgetsEverySlot() {
        let secrets = MemoryKeyStore()
        for id in APIKeyStore.providerIDs {
            APIKeyStore.setKey(primaryKey, for: id, slot: .primary, secrets: secrets)
            APIKeyStore.setKey(decoyKey, for: id, slot: .decoy, secrets: secrets)
        }

        APIKeyStore.clear(slot: .decoy, secrets: secrets)
        for id in APIKeyStore.providerIDs {
            XCTAssertNil(APIKeyStore.key(for: id, slot: .decoy, secrets: secrets), id)
            XCTAssertEqual(APIKeyStore.key(for: id, slot: .primary, secrets: secrets), primaryKey, id)
        }

        APIKeyStore.clearAll(secrets: secrets)
        XCTAssertTrue(secrets.keys.isEmpty)
    }

    func testEveryKeyedProviderIsCleared() {
        let keyed = StudioProviders.all(for: .primary).filter { $0.requiresAPIKey }.map { $0.id }
        XCTAssertEqual(Set(keyed), Set(APIKeyStore.providerIDs))
    }
}

final class HarborVaultIDSlotTests: XCTestCase {
    func testClearingOneSlotKeepsTheOthersMirrorID() throws {
        let suite = "HarborVaultIDSlotTests-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let primary = HarborVaultID.ensure(for: .primary, defaults: defaults)
        let decoy = HarborVaultID.ensure(for: .decoy, defaults: defaults)

        HarborVaultID.clear(slot: .decoy, defaults: defaults)

        XCTAssertNil(HarborVaultID.existing(for: .decoy, defaults: defaults))
        XCTAssertEqual(HarborVaultID.existing(for: .primary, defaults: defaults), primary)
        // A decoy created later gets a new mirror id, so it never overwrites the old decoy's copy on the Mac.
        XCTAssertNotEqual(HarborVaultID.ensure(for: .decoy, defaults: defaults), decoy)
    }
}

final class StudioLocalURLTests: XCTestCase {
    private func verdict(_ text: String) -> StudioLocalURL.Verdict {
        StudioLocalURL.check(text, defaultPort: 7860)
    }

    func testAcceptsTailnetAndPrivateAddresses() {
        XCTAssertEqual(StudioLocalURL.parse("100.101.102.103", defaultPort: 7860)?.absoluteString, "http://100.101.102.103:7860")
        XCTAssertEqual(StudioLocalURL.parse("192.168.1.20:8188", defaultPort: 7860)?.absoluteString, "http://192.168.1.20:8188")
        XCTAssertEqual(StudioLocalURL.parse("http://10.0.0.5:7860/", defaultPort: 7860)?.absoluteString, "http://10.0.0.5:7860")
        XCTAssertEqual(StudioLocalURL.parse("mac.tail1234.ts.net", defaultPort: 7860)?.absoluteString,
                       "http://mac.tail1234.ts.net:7860")
        XCTAssertNotNil(StudioLocalURL.parse("http://[fd7a:115c:a1e0::1]:8188", defaultPort: 7860))
        XCTAssertNotNil(StudioLocalURL.parse("https://100.101.102.103", defaultPort: 7860))
        XCTAssertNotNil(StudioLocalURL.parse("https://mac.tail1234.ts.net", defaultPort: 7860))
        XCTAssertNil(StudioLocalURL.problem("100.101.102.103", defaultPort: 7860))
    }

    func testHTTPSAcceptsAnInternetName() {
        XCTAssertEqual(StudioLocalURL.parse("https://comfy.example.com", defaultPort: 8188)?.absoluteString,
                       "https://comfy.example.com")
    }

    func testRefusesNamesAnyoneOnTheWiFiCanAnswer() {
        XCTAssertEqual(verdict("my-mac.local:7860"), .refused(.localName))
        XCTAssertEqual(verdict("http://my-mac.local:7860"), .refused(.localName))
        XCTAssertEqual(verdict("https://my-mac.local"), .refused(.localName))
        XCTAssertEqual(verdict("studio-mac"), .refused(.shortName))
        XCTAssertEqual(verdict("localhost:7860"), .refused(.shortName))
        XCTAssertEqual(verdict("mac.tail1234.ts.net."), .refused(.malformed))
        let message = StudioLocalURL.problem("my-mac.local:7860", defaultPort: 7860) ?? ""
        XCTAssertTrue(message.contains(".local"))
        XCTAssertTrue(message.contains("100.x.y.z"))
        XCTAssertNil(StudioLocalURL.parse("my-mac.local:7860", defaultPort: 7860))
    }

    func testRefusesPublicAddressesAndPlainHTTPToTheInternet() {
        XCTAssertEqual(verdict("8.8.8.8"), .refused(.publicAddress))
        XCTAssertEqual(verdict("https://8.8.8.8"), .refused(.publicAddress))
        XCTAssertEqual(verdict("http://[2001:4860:4860::8888]:7860"), .refused(.publicAddress))
        XCTAssertEqual(verdict("http://comfy.example.com"), .refused(.plainHTTPToInternet))
        XCTAssertEqual(verdict("comfy.example.com:8188"), .refused(.plainHTTPToInternet))
        XCTAssertEqual(verdict("192.168.1"), .refused(.malformed))
        XCTAssertEqual(verdict("ftp://100.101.102.103"), .refused(.malformed))
        XCTAssertEqual(verdict("   "), .empty)
        XCTAssertNil(StudioLocalURL.problem("", defaultPort: 7860))
    }
}

/// A clock the tests move by hand.
private final class TestClock: @unchecked Sendable {
    private let lock = NSLock()
    private var current = Date(timeIntervalSince1970: 1_766_000_000)

    var now: Date {
        lock.lock()
        defer { lock.unlock() }
        return current
    }

    func advance(_ seconds: TimeInterval) {
        lock.lock()
        defer { lock.unlock() }
        current = current.addingTimeInterval(seconds)
    }
}

/// Counts lookups and answers with fixed addresses.
private final class TestResolver: @unchecked Sendable {
    private let lock = NSLock()
    private var answer: [String]?
    private var lookups = 0

    init(_ answer: [String]?) { self.answer = answer }

    var count: Int {
        lock.lock()
        defer { lock.unlock() }
        return lookups
    }

    func set(_ answer: [String]?) {
        lock.lock()
        defer { lock.unlock() }
        self.answer = answer
    }

    func resolve(_ host: String) -> [String]? {
        lock.lock()
        defer { lock.unlock() }
        lookups += 1
        return answer
    }
}

final class TailnetNameCheckTests: XCTestCase {
    private func makeCheck(_ resolver: TestResolver, clock: TestClock = TestClock()) -> TailnetNameCheck {
        TailnetNameCheck(ttl: 60, now: { clock.now }, resolver: { resolver.resolve($0) })
    }

    func testAddressLiteralsAndOtherHostsAreNotLookedUp() async {
        let resolver = TestResolver(["203.0.113.5"])
        let check = makeCheck(resolver)
        let skipped = ["100.101.102.103", "fd7a:115c:a1e0::1", "192.168.1.20", "example.com"]
        for host in skipped {
            let outcome = await check.outcome(for: host)
            XCTAssertEqual(outcome, .notAName, host)
        }
        XCTAssertEqual(resolver.count, 0)
    }

    func testTailnetAnswerPassesAndIsRememberedForAMinute() async {
        let resolver = TestResolver(["100.101.102.103", "fd7a:115c:a1e0::1"])
        let clock = TestClock()
        let check = makeCheck(resolver, clock: clock)

        let first = await check.outcome(for: "Mac.Tail1234.ts.net")
        XCTAssertEqual(first, .onTailnet)
        let second = await check.outcome(for: "mac.tail1234.ts.net")
        XCTAssertEqual(second, .onTailnet)
        XCTAssertEqual(resolver.count, 1)

        clock.advance(61)
        resolver.set(["203.0.113.5"])
        let afterExpiry = await check.outcome(for: "mac.tail1234.ts.net")
        XCTAssertEqual(afterExpiry, .notOnTailnet)
        XCTAssertEqual(resolver.count, 2)
    }

    func testAnyAddressOutsideTheTailnetFailsAndIsNotRemembered() async {
        let resolver = TestResolver(["100.101.102.103", "203.0.113.5"])
        let check = makeCheck(resolver)
        let first = await check.outcome(for: "mac.tail1234.ts.net")
        XCTAssertEqual(first, .notOnTailnet)
        let second = await check.outcome(for: "mac.tail1234.ts.net")
        XCTAssertEqual(second, .notOnTailnet)
        XCTAssertEqual(resolver.count, 2)
    }

    func testUnresolvedNameFails() async {
        let check = makeCheck(TestResolver(nil))
        let outcome = await check.outcome(for: "mac.tail1234.ts.net")
        XCTAssertEqual(outcome, .notOnTailnet)
        XCTAssertEqual(TailnetNameCheck.classify([]), .notOnTailnet)
        XCTAssertEqual(TailnetNameCheck.classify(["fe80::1%en0"]), .notOnTailnet)
        XCTAssertEqual(TailnetNameCheck.classify(["100.63.255.255"]), .notOnTailnet)
        XCTAssertEqual(TailnetNameCheck.classify(["100.127.0.1"]), .onTailnet)
    }

    func testClientSendsNothingWhenTheNameLeavesTheTailnet() async throws {
        let pairing = HarborPairing(host: "mac.tail1234.ts.net", port: 7878, token: "q8Jz1v0kT3m9Lw2xYb7cRd4eFg6hNs5u",
                                    name: nil, vaultHint: nil)
        let client = try HarborClient(pairing: pairing, nameCheck: makeCheck(TestResolver(["203.0.113.5"])))
        do {
            _ = try await client.hello()
            XCTFail("hello() should have been refused before sending")
        } catch {
            XCTAssertEqual(error as? HarborError, .nameNotOnTailnet)
        }
        XCTAssertTrue(HarborError.nameNotOnTailnet.errorDescription?.contains("Tailscale") == true)
    }
}
