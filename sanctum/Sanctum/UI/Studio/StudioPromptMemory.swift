import Foundation

/// The last prompt typed in each Studio mode, kept in memory only and forgotten on every lock (PRIV-6).
/// Prompts describe private photos, so they must never reach UserDefaults (plaintext, readable while locked,
/// included in device backups, shared by the real and the decoy vault).
@MainActor
enum StudioPromptMemory {
    private static var prompts: [StudioMode: String] = [:]
    /// False while locked, so a composer that writes its prompt as it disappears (after the lock dismissed
    /// it) cannot carry that prompt into the next session. AppModel opens and closes it with the vault.
    private static var isOpen = false

    static func prompt(for mode: StudioMode) -> String? {
        prompts[mode]
    }

    static func remember(_ prompt: String, for mode: StudioMode) {
        guard isOpen else { return }
        if prompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            prompts[mode] = nil
        } else {
            prompts[mode] = prompt
        }
    }

    /// Called by AppModel once a vault session is open.
    static func open() {
        isOpen = true
    }

    /// Called by `AppModel.lockNow`, so the next session (possibly the decoy) starts with no prompts.
    static func clear() {
        isOpen = false
        prompts.removeAll()
    }

    /// Earlier builds saved prompts in plaintext under `studio.lastPrompt.<mode>`; delete them.
    static func purgeLegacyDefaults(_ defaults: UserDefaults = .standard) {
        for mode in StudioMode.allCases {
            defaults.removeObject(forKey: mode.lastPromptKey)
        }
    }
}
