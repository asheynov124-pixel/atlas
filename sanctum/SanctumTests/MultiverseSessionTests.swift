// Unit tests for the Multiverse engine (Studio/Multiverse/MultiverseSession.swift). Fake providers only:
// nothing touches the network, the Keychain or the vault.

import XCTest
import UIKit
import UniformTypeIdentifiers
@testable import Sanctum

/// A provider that answers with a small PNG after a short delay, or fails.
private struct FakeMultiverseProvider: StudioProvider {
    let id: String
    let displayName: String
    var symbol: String = "sparkles"
    let locality: Locality
    var models: [StudioModel]
    var requiresAPIKey: Bool = false
    var ready: Bool = true
    var fails: Bool = false
    var delayNanoseconds: UInt64 = 20_000_000
    let png: Data

    init(id: String,
         locality: Locality,
         capabilities: Set<StudioCapability> = [.textToImage, .editImage],
         ready: Bool = true,
         fails: Bool = false) {
        self.id = id
        self.displayName = id.capitalized
        self.locality = locality
        self.models = [StudioModel(id: "\(id)-model", displayName: "\(id) model", capabilities: capabilities)]
        self.ready = ready
        self.fails = fails
        self.png = FakeMultiverseProvider.makePNG()
    }

    func isReady() -> Bool { ready }

    func run(_ request: StudioRequest, progress: @escaping StudioProgress) async throws -> [StudioOutput] {
        progress(0.5, "Halfway")
        try await Task.sleep(nanoseconds: delayNanoseconds)
        if fails { throw StudioError.notConfigured("Fake failure.") }
        return [StudioOutput(data: png, uti: .png, kind: .photo, revisedPrompt: nil, seed: 42)]
    }

    static func makePNG() -> Data {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: 8, height: 8), format: format)
        let image = renderer.image { context in
            UIColor.orange.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 8, height: 8))
        }
        return image.pngData() ?? Data()
    }
}

@MainActor
final class MultiverseSessionTests: XCTestCase {

    private func makeSession(_ providers: [any StudioProvider]) -> MultiverseSession {
        let session = MultiverseSession(seedItemID: nil, providers: providers)
        session.configure()
        return session
    }

    /// Polls until no universe is running (the session finishes on the main actor).
    private func waitUntilIdle(_ session: MultiverseSession, file: StaticString = #filePath, line: UInt = #line) async {
        for _ in 0..<300 {
            if !session.isRunning { return }
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
        XCTFail("Multiverse did not finish in time", file: file, line: line)
    }

    func testDefaultSelectionPutsLocalProvidersFirst() {
        let session = makeSession([
            FakeMultiverseProvider(id: "cloudA", locality: .cloud),
            FakeMultiverseProvider(id: "mac", locality: .yourComputer),
            FakeMultiverseProvider(id: "phone", locality: .onDevice),
        ])
        XCTAssertEqual(session.selectedProviderIDs, ["phone", "mac", "cloudA"])
    }

    func testNotReadyProvidersAreNotSelected() {
        let session = makeSession([
            FakeMultiverseProvider(id: "ready", locality: .cloud),
            FakeMultiverseProvider(id: "unready", locality: .onDevice, ready: false),
        ])
        XCTAssertEqual(session.selectedProviderIDs, ["ready"])
        session.toggle("unready")
        XCTAssertEqual(session.selectedProviderIDs, ["ready"])
    }

    func testSelectionIsCappedAtFour() {
        let providers: [any StudioProvider] = (1...5).map { FakeMultiverseProvider(id: "p\($0)", locality: .cloud) }
        let session = makeSession(providers)
        XCTAssertEqual(session.selectedProviderIDs.count, MultiverseSession.maxUniverses)
        session.toggle("p5")
        XCTAssertEqual(session.selectedProviderIDs.count, MultiverseSession.maxUniverses)
        XCTAssertFalse(session.isSelected("p5"))
        session.toggle("p1")
        session.toggle("p5")
        XCTAssertTrue(session.isSelected("p5"))
        XCTAssertEqual(session.selectedProviderIDs.count, MultiverseSession.maxUniverses)
    }

    func testPromptCandidatesIncludeTextOnlyProviders() {
        let session = makeSession([
            FakeMultiverseProvider(id: "both", locality: .yourComputer),
            FakeMultiverseProvider(id: "textOnly", locality: .yourComputer, capabilities: [.textToImage]),
        ])
        XCTAssertEqual(session.capability, .textToImage)
        XCTAssertEqual(session.candidateProviders.map { $0.id }.sorted(), ["both", "textOnly"])
    }

    func testGenerateNeedsAPrompt() {
        let session = makeSession([FakeMultiverseProvider(id: "phone", locality: .onDevice)])
        session.prompt = "   "
        XCTAssertFalse(session.canGenerate)
        XCTAssertFalse(session.generate())
        XCTAssertTrue(session.generations.isEmpty)
    }

    func testGenerateFansOutAndFinishes() async {
        let session = makeSession([
            FakeMultiverseProvider(id: "phone", locality: .onDevice),
            FakeMultiverseProvider(id: "broken", locality: .yourComputer, fails: true),
        ])
        session.prompt = "a lighthouse at dusk"
        XCTAssertTrue(session.generate())
        XCTAssertEqual(session.generations.count, 1)
        XCTAssertEqual(session.launchCount, 1)
        XCTAssertEqual(session.currentGeneration?.universes.count, 2)

        await waitUntilIdle(session)

        guard let generation = session.currentGeneration else { return XCTFail("No generation") }
        let phone = generation.universes.first { $0.providerID == "phone" }
        let broken = generation.universes.first { $0.providerID == "broken" }
        XCTAssertEqual(phone?.state.isDone, true)
        XCTAssertEqual(phone?.state.outputs.count, 1)
        XCTAssertNotNil(phone?.firstImage)
        XCTAssertEqual(broken?.state.isFailed, true)
        XCTAssertEqual(broken?.state.failureMessage, "Fake failure.")
    }

    func testForkWithLocalProvidersStartsNextGeneration() async {
        let session = makeSession([FakeMultiverseProvider(id: "phone", locality: .onDevice)])
        session.prompt = "a fox"
        session.generate()
        await waitUntilIdle(session)
        guard let first = session.currentGeneration, let universe = first.universes.first else { return XCTFail("No universe") }

        XCTAssertTrue(session.fork(universe: universe.id, in: first.id))
        XCTAssertEqual(session.generations.count, 2)
        let second = session.generations[1]
        XCTAssertEqual(second.number, 2)
        XCTAssertEqual(second.capability, .editImage)
        XCTAssertEqual(second.origin, .fork(generationNumber: 1, providerName: universe.providerName))
        XCTAssertEqual(second.source?.isUserPhoto, false)
        await waitUntilIdle(session)
    }

    func testForkToCloudNeedsConsentThenKeepsForkOrigin() async {
        let session = makeSession([FakeMultiverseProvider(id: "cloudA", locality: .cloud)])
        session.prompt = "a fox"
        session.generate()
        await waitUntilIdle(session)
        guard let first = session.currentGeneration, let universe = first.universes.first else { return XCTFail("No universe") }

        XCTAssertFalse(session.fork(universe: universe.id, in: first.id))
        XCTAssertTrue(session.needsConsent)
        XCTAssertFalse(session.canGenerate)
        XCTAssertEqual(session.generations.count, 1)
        XCTAssertEqual(session.cloudPhotoRecipients.map { $0.id }, ["cloudA"])

        session.toggleConsent()
        XCTAssertFalse(session.needsConsent)
        XCTAssertTrue(session.generate())
        XCTAssertEqual(session.generations.last?.origin, .fork(generationNumber: 1, providerName: universe.providerName))
        await waitUntilIdle(session)

        session.clearSource()
        XCTAssertFalse(session.needsConsent)
        XCTAssertTrue(session.consentedCloudProviderIDs.isEmpty)
    }

    func testCancelAllStopsRunningUniverses() async {
        var slow = FakeMultiverseProvider(id: "slow", locality: .onDevice)
        slow.delayNanoseconds = 5_000_000_000
        let session = makeSession([slow])
        session.prompt = "a slow cat"
        session.generate()
        XCTAssertTrue(session.isRunning)
        session.cancelAll()
        XCTAssertFalse(session.isRunning)
        XCTAssertEqual(session.currentGeneration?.universes.first?.state.isFailed, true)
        try? await Task.sleep(nanoseconds: 50_000_000)
        XCTAssertEqual(session.currentGeneration?.universes.first?.state.isFailed, true)
    }

    func testGenerationMetaRecordsProvenance() {
        let parent = UUID()
        let source = MultiverseSource(image: UIImage(), data: Data([0x01]), parentItemID: parent, isUserPhoto: false)
        let universe = Universe(id: UUID(), slot: 0, providerID: "drawthings", providerName: "Draw Things",
                                providerSymbol: "paintbrush", locality: .yourComputer,
                                modelID: "current", modelName: "Current model")
        let generation = MultiverseGeneration(id: UUID(), number: 3, prompt: "neon koi", capability: .editImage,
                                              aspect: .portrait, source: source,
                                              origin: .fork(generationNumber: 2, providerName: "OpenAI"),
                                              universes: [universe, universe])
        let output = StudioOutput(data: Data(), uti: .png, kind: .photo, revisedPrompt: "neon koi, rain", seed: 7)

        let meta = MultiverseSession.generationMeta(generation: generation, universe: universe, output: output)
        XCTAssertEqual(meta.providerID, "drawthings")
        XCTAssertEqual(meta.model, "current")
        XCTAssertEqual(meta.prompt, "neon koi")
        XCTAssertEqual(meta.seed, 7)
        XCTAssertEqual(meta.parentItemID, parent)
        XCTAssertEqual(meta.parameters["multiverse"], "true")
        XCTAssertEqual(meta.parameters["generation"], "3")
        XCTAssertEqual(meta.parameters["capability"], "editImage")
        XCTAssertEqual(meta.parameters["locality"], "yourComputer")
        XCTAssertEqual(meta.parameters["aspect"], "3:4")
        XCTAssertEqual(meta.parameters["universes"], "2")
        XCTAssertEqual(meta.parameters["forkedFrom"], "2")
        XCTAssertEqual(meta.parameters["revisedPrompt"], "neon koi, rain")
    }

    func testElapsedFormatting() {
        XCTAssertEqual(MultiverseFormat.elapsed(3.42), "3.4s")
        XCTAssertEqual(MultiverseFormat.elapsed(-1), "0.0s")
    }
}
