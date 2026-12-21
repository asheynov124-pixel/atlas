// Keychain storage for Studio API keys, used only by `APIKeyStore`.
// Generic passwords, service "app.sanctum.studio", account = provider id for the primary vault and
// "<provider id>.<slot>" for another vault (`APIKeyStore.account(for:slot:)`),
// readable only while the iPhone is unlocked, this device only, never synced to iCloud. Studio reads a key
// only while you use it, so the keys never need the looser after-first-unlock class (a locked phone that was
// unlocked once since restart could otherwise give them up to a Keychain dump). Older builds stored them
// after-first-unlock; `read` moves such an item to the stricter class the first time it is read.

import Foundation
import Security

enum StudioKeychain {
    private static let service = "app.sanctum.studio"
    /// Only while the iPhone is unlocked (Studio never runs on a locked phone).
    private static let accessibility = kSecAttrAccessibleWhenUnlockedThisDeviceOnly

    static func read(account: String) -> String? {
        var query = baseQuery(account: account)
        query[kSecReturnData as String] = true
        query[kSecReturnAttributes as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne

        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let item = result as? [String: Any],
              let data = item[kSecValueData as String] as? Data else { return nil }
        if let current = item[kSecAttrAccessible as String] as? String, current != (accessibility as String) {
            // Stored by an older build with a weaker class: move it to the current one.
            let change: [String: Any] = [kSecAttrAccessible as String: accessibility]
            SecItemUpdate(baseQuery(account: account) as CFDictionary, change as CFDictionary)
        }
        return String(data: data, encoding: .utf8)
    }

    /// Replaces any existing value. Delete-then-add also resets the accessibility class
    /// in case an older build stored the item with a different one.
    @discardableResult
    static func write(_ value: String, account: String) -> Bool {
        delete(account: account)
        var attributes = baseQuery(account: account)
        attributes[kSecValueData as String] = Data(value.utf8)
        attributes[kSecAttrAccessible as String] = accessibility
        return SecItemAdd(attributes as CFDictionary, nil) == errSecSuccess
    }

    static func delete(account: String) {
        SecItemDelete(baseQuery(account: account) as CFDictionary)
    }

    private static func baseQuery(account: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecAttrSynchronizable as String: false,
        ]
    }
}
