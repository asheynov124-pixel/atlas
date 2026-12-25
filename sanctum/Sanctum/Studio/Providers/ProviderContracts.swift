// SHARED CONTRACT — Studio provider interface. Implementations owned by the studio-providers agent.

import Foundation
import UniformTypeIdentifiers

/// Where the pixels are computed. Shown on every tool as a privacy badge.
enum Locality: String, Codable, Sendable {
    case onDevice       // "Stays on device"
    case yourComputer   // "Your Mac" (Draw Things / ComfyUI over Wi-Fi or Tailscale)
    case cloud          // "Leaves device"
}

enum StudioCapability: String, Codable, CaseIterable, Sendable {
    case textToImage
    case editImage          // image(s) + instruction → image
    case textToVideo
    case imageToVideo
    case speech             // text → voice
    case soundEffect        // text → sound
    case music              // text → music
}

enum StudioAspect: String, Codable, CaseIterable, Sendable {
    case square = "1:1", portrait = "3:4", landscape = "4:3", tall = "9:16", wide = "16:9"
    var size: (width: Int, height: Int) {
        switch self {
        case .square: return (1024, 1024)
        case .portrait: return (896, 1152)
        case .landscape: return (1152, 896)
        case .tall: return (768, 1344)
        case .wide: return (1344, 768)
        }
    }
}

struct StudioModel: Identifiable, Hashable, Sendable {
    var id: String
    var displayName: String
    var capabilities: Set<StudioCapability>
}

struct StudioRequest: Sendable {
    var capability: StudioCapability
    var modelID: String
    var prompt: String
    var negativePrompt: String? = nil
    /// JPEG or PNG bytes. For editImage / imageToVideo.
    var inputImages: [Data] = []
    var aspect: StudioAspect = .square
    var count: Int = 1
    var seed: Int? = nil
    /// 0...1, how far img2img may move away from the input.
    var strength: Double? = nil
    var durationSeconds: Double? = nil
    var voiceID: String? = nil
}

struct StudioOutput: Sendable {
    var data: Data
    var uti: UTType
    var kind: MediaKind
    var revisedPrompt: String? = nil
    var seed: Int? = nil
}

struct StudioVoice: Identifiable, Hashable, Sendable {
    var id: String
    var name: String
    var detail: String
}

enum StudioError: LocalizedError {
    case missingAPIKey(String)
    case notConfigured(String)
    case http(status: Int, message: String)
    case unsupported(String)
    case invalidResponse(String)
    case timedOut
    case cancelled

    var errorDescription: String? {
        switch self {
        case .missingAPIKey(let p): return "Add your \(p) API key in Studio settings."
        case .notConfigured(let m): return m
        case .http(let s, let m): return "The service answered \(s): \(m)"
        case .unsupported(let m): return m
        case .invalidResponse(let m): return "Unexpected response: \(m)"
        case .timedOut: return "The service took too long. Try again."
        case .cancelled: return "Cancelled."
        }
    }
}

/// Progress callback: fraction (0...1, or -1 when unknown) and a short status line.
typealias StudioProgress = @Sendable (Double, String) -> Void

protocol StudioProvider: Sendable {
    var id: String { get }
    var displayName: String { get }
    /// SF Symbol name.
    var symbol: String { get }
    var locality: Locality { get }
    var models: [StudioModel] { get }
    var requiresAPIKey: Bool { get }
    /// True when keys / host are configured so the provider can run now.
    func isReady() -> Bool
    func run(_ request: StudioRequest, progress: @escaping StudioProgress) async throws -> [StudioOutput]
    /// Only speech providers return voices.
    func voices() async throws -> [StudioVoice]
}

extension StudioProvider {
    var capabilities: Set<StudioCapability> { models.reduce(into: []) { $0.formUnion($1.capabilities) } }
    func voices() async throws -> [StudioVoice] { [] }
}

/// API keys live in the Keychain (this device only, never synced, never logged), kept per vault slot. A cloud
/// key decides whose account a vault's photos and prompts are processed under (and so whose request history and
/// generation records hold them), so a key saved in one vault never changes another vault's. The primary vault
/// keeps the original Keychain accounts (account = provider id, e.g. `openai`), so existing keys carry over
/// unchanged; another slot adds `.<slot>` (`openai.decoy`), like `HarborSettings` and `LocalBackendSettings`.
enum APIKeyStore {
    static func account(for providerID: String, slot: VaultSlot) -> String {
        slot == .primary ? providerID : "\(providerID).\(slot.rawValue)"
    }

    static func key(for providerID: String, slot: VaultSlot,
                    secrets: any StudioKeySecretStore = StudioKeychainStore()) -> String? {
        guard let stored = secrets.readKey(account: account(for: providerID, slot: slot)) else { return nil }
        let trimmed = stored.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    static func setKey(_ key: String?, for providerID: String, slot: VaultSlot,
                       secrets: any StudioKeySecretStore = StudioKeychainStore()) {
        let keychainAccount = account(for: providerID, slot: slot)
        let trimmed = key?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if trimmed.isEmpty {
            secrets.deleteKey(account: keychainAccount)
        } else {
            secrets.writeKey(trimmed, account: keychainAccount)
        }
    }

    /// The cloud providers that take a key (`StudioProviders.all(for:)` entries with `requiresAPIKey`).
    static let providerIDs = ["xai", "openai", "gemini", "elevenlabs"]

    /// Forgets one slot's keys. Other slots keep theirs.
    /// Jobs still waiting to be collected with those keys go too.
    static func clear(slot: VaultSlot, secrets: any StudioKeySecretStore = StudioKeychainStore()) {
        StudioJobMemory.shared.clear(slot: slot)
        for id in providerIDs { secrets.deleteKey(account: account(for: id, slot: slot)) }
    }

    /// Erase everything: forgets every slot's keys.
    static func clearAll(secrets: any StudioKeySecretStore = StudioKeychainStore()) {
        for slot in VaultSlot.allCases { clear(slot: slot, secrets: secrets) }
    }
}

/// Where Studio API keys are kept. The app uses the Keychain (`StudioKeychainStore`); tests inject their own.
protocol StudioKeySecretStore {
    func readKey(account: String) -> String?
    func writeKey(_ key: String, account: String)
    func deleteKey(account: String)
}

struct StudioKeychainStore: StudioKeySecretStore {
    func readKey(account: String) -> String? { StudioKeychain.read(account: account) }
    func writeKey(_ key: String, account: String) { _ = StudioKeychain.write(key, account: account) }
    func deleteKey(account: String) { StudioKeychain.delete(account: account) }
}

/// Non-secret local backend settings (UserDefaults), kept per vault slot: an address saved in one vault never
/// changes where another vault's photos are sent. The primary vault keeps the original keys
/// (`studio.drawthings.url`, `studio.comfy.url`, `studio.comfy.checkpoint`); another slot adds `.<slot>`, like
/// `HarborSettings`.
enum LocalBackendSettings {
    private static let drawThingsBaseKey = "studio.drawthings.url"
    private static let comfyBaseKey = "studio.comfy.url"

    private static func scoped(_ key: String, _ slot: VaultSlot) -> String {
        slot == .primary ? key : "\(key).\(slot.rawValue)"
    }

    static func drawThingsKey(for slot: VaultSlot) -> String { scoped(drawThingsBaseKey, slot) }
    static func comfyKey(for slot: VaultSlot) -> String { scoped(comfyBaseKey, slot) }
    static func comfyCheckpointKey(for slot: VaultSlot) -> String { scoped(ComfyUIProvider.checkpointKey, slot) }

    /// e.g. "http://100.101.102.103:7860" or "http://192.168.1.20:7860" (see `StudioLocalURL.parse`).
    static func drawThingsBaseURL(for slot: VaultSlot, defaults: UserDefaults = .standard) -> String {
        defaults.string(forKey: drawThingsKey(for: slot)) ?? ""
    }

    static func setDrawThingsBaseURL(_ value: String, for slot: VaultSlot, defaults: UserDefaults = .standard) {
        defaults.set(value, forKey: drawThingsKey(for: slot))
    }

    static func comfyBaseURL(for slot: VaultSlot, defaults: UserDefaults = .standard) -> String {
        defaults.string(forKey: comfyKey(for: slot)) ?? ""
    }

    static func setComfyBaseURL(_ value: String, for slot: VaultSlot, defaults: UserDefaults = .standard) {
        defaults.set(value, forKey: comfyKey(for: slot))
    }

    /// The ComfyUI checkpoint file name chosen for this slot, or "" for "first one installed".
    static func comfyCheckpoint(for slot: VaultSlot, defaults: UserDefaults = .standard) -> String {
        defaults.string(forKey: comfyCheckpointKey(for: slot)) ?? ""
    }

    /// Forgets one slot's addresses. Other slots keep theirs.
    static func clear(slot: VaultSlot, defaults: UserDefaults = .standard) {
        defaults.removeObject(forKey: drawThingsKey(for: slot))
        defaults.removeObject(forKey: comfyKey(for: slot))
        defaults.removeObject(forKey: comfyCheckpointKey(for: slot))
    }

    /// Erase everything: forgets every slot's addresses.
    static func clearAll(defaults: UserDefaults = .standard) {
        for slot in VaultSlot.allCases { clear(slot: slot, defaults: defaults) }
    }
}

/// Registry used by the Studio UI. Every provider reads that vault slot's own settings (computer addresses for
/// the local ones, API keys for the cloud ones), so the list is built per slot.
enum StudioProviders {
    /// All providers for `slot`, on-device first, then your computer, then cloud.
    static func all(for slot: VaultSlot) -> [any StudioProvider] {
        [
            // On-device: none here (Apple Image Playground is a sheet in the Studio UI, not a provider).
            DrawThingsProvider(slot: slot),
            ComfyUIProvider(slot: slot),
            XAIProvider(slot: slot),
            OpenAIProvider(slot: slot),
            GeminiProvider(slot: slot),
            ElevenLabsProvider(slot: slot),
        ]
    }

    static func provider(id: String, slot: VaultSlot) -> (any StudioProvider)? {
        all(for: slot).first { $0.id == id }
    }
}
