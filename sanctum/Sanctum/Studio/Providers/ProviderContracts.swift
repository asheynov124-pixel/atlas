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

/// API keys live in the Keychain (this device only, never synced, never logged).
enum APIKeyStore {
    static func key(for providerID: String) -> String? {
        guard let stored = StudioKeychain.read(account: providerID) else { return nil }
        let trimmed = stored.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }
    static func setKey(_ key: String?, for providerID: String) {
        let trimmed = key?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if trimmed.isEmpty {
            StudioKeychain.delete(account: providerID)
        } else {
            StudioKeychain.write(trimmed, account: providerID)
        }
    }
}

/// Non-secret local backend settings (UserDefaults).
enum LocalBackendSettings {
    /// e.g. "http://100.101.102.103:7860" or "http://my-mac.local:7860"
    static var drawThingsBaseURL: String {
        get { UserDefaults.standard.string(forKey: "studio.drawthings.url") ?? "" }
        set { UserDefaults.standard.set(newValue, forKey: "studio.drawthings.url") }
    }
    static var comfyBaseURL: String {
        get { UserDefaults.standard.string(forKey: "studio.comfy.url") ?? "" }
        set { UserDefaults.standard.set(newValue, forKey: "studio.comfy.url") }
    }
}

/// Registry used by the Studio UI.
enum StudioProviders {
    /// All providers, on-device first, then your computer, then cloud.
    static var all: [any StudioProvider] { registry }
    private static let registry: [any StudioProvider] = [
        // On-device: none here (Apple Image Playground is a sheet in the Studio UI, not a provider).
        DrawThingsProvider(),
        ComfyUIProvider(),
        XAIProvider(),
        OpenAIProvider(),
        GeminiProvider(),
        ElevenLabsProvider(),
    ]
    static func provider(id: String) -> (any StudioProvider)? { all.first { $0.id == id } }
}
