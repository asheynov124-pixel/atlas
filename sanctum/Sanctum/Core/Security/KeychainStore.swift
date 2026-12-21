import Foundation
import Security
import LocalAuthentication

/// Generic-password items under service "app.sanctum.vault".
enum KeychainStore {
    static let service = "app.sanctum.vault"

    static func set(_ data: Data, account: String, access: KeychainAccess) throws {
        delete(account: account)
        var query = baseQuery(account: account)
        query[kSecValueData as String] = data
        switch access {
        case .deviceOnly:
            // Readable only while the phone is unlocked (CK-4): an after-first-unlock extraction of a locked
            // phone can't take the pepper.
            query[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        case .biometry:
            // Invalidated when a face or finger is added or removed (CK-2), so a newly enrolled face can't open it.
            query[kSecAttrAccessControl as String] = try accessControl(.biometryCurrentSet)
        case .devicePasscode:
            query[kSecAttrAccessControl as String] = try accessControl(.devicePasscode)
        }
        let status = SecItemAdd(query as CFDictionary, nil)
        guard status == errSecSuccess else { throw error(for: status) }
    }

    /// For protected items, shows the system prompt with `prompt` as the reason.
    /// Blocks while the prompt is up: call it off the main actor.
    static func get(account: String, prompt: String? = nil, context: LAContext? = nil) throws -> Data {
        var query = baseQuery(account: account)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        let authContext = context ?? (prompt == nil ? nil : LAContext())
        if let authContext {
            if let prompt { authContext.localizedReason = prompt }
            query[kSecUseAuthenticationContext as String] = authContext
        }
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess else { throw error(for: status) }
        guard let data = result as? Data else { throw KeychainError.unexpected(errSecDecode) }
        return data
    }

    static func delete(account: String) {
        SecItemDelete(baseQuery(account: account) as CFDictionary)
    }

    /// Moves an unprompted item to kSecAttrAccessibleWhenUnlockedThisDeviceOnly in place (no delete-and-add, so
    /// the secret is never briefly missing). True when the item now has that class or doesn't exist.
    @discardableResult
    static func makeAccessibleOnlyWhenUnlocked(account: String) -> Bool {
        let attributes: [String: Any] = [
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
        ]
        let status = SecItemUpdate(baseQuery(account: account) as CFDictionary, attributes as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }

    /// Never prompts: protected items report as existing without being read.
    static func exists(account: String) -> Bool {
        var query = baseQuery(account: account)
        query[kSecReturnAttributes as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        let context = LAContext()
        context.interactionNotAllowed = true
        query[kSecUseAuthenticationContext as String] = context
        let status = SecItemCopyMatching(query as CFDictionary, nil)
        return status == errSecSuccess || status == errSecInteractionNotAllowed
    }

    // MARK: - Private

    private static func baseQuery(account: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
    }

    private static func accessControl(_ flags: SecAccessControlCreateFlags) throws -> SecAccessControl {
        var error: Unmanaged<CFError>?
        guard let control = SecAccessControlCreateWithFlags(
            kCFAllocatorDefault,
            kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly,
            flags,
            &error
        ) else {
            error?.release()
            throw KeychainError.unexpected(errSecParam)
        }
        return control
    }

    private static func error(for status: OSStatus) -> KeychainError {
        switch status {
        case errSecItemNotFound: return .notFound
        case errSecUserCanceled: return .userCancelled
        case errSecAuthFailed: return .authFailed
        default: return .unexpected(status)
        }
    }
}

/// Unprompted secret storage used for the PIN pepper. Injectable so unit tests can run hermetically.
protocol SecretStore: Sendable {
    func set(_ data: Data, account: String) throws
    /// Throws `KeychainError.notFound` when there is no item; other errors mean "couldn't read right now".
    func get(account: String) throws -> Data
    func delete(account: String)
    /// Upgrades an existing item to the strictest unprompted protection class. True when done (or nothing to do).
    func tightenAccess(account: String) -> Bool
}

extension SecretStore {
    func tightenAccess(account: String) -> Bool { true }
}

/// The production store: device-only Keychain items (WhenUnlockedThisDeviceOnly).
struct KeychainSecretStore: SecretStore {
    func tightenAccess(account: String) -> Bool {
        KeychainStore.makeAccessibleOnlyWhenUnlocked(account: account)
    }

    func set(_ data: Data, account: String) throws {
        try KeychainStore.set(data, account: account, access: .deviceOnly)
    }

    func get(account: String) throws -> Data {
        try KeychainStore.get(account: account)
    }

    func delete(account: String) {
        KeychainStore.delete(account: account)
    }
}
