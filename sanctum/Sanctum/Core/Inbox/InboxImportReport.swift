import Foundation

/// A sealed item that arrived but isn't in the vault. Its sealed copy stays where it was.
struct InboxProblem: Identifiable, Equatable, Sendable {
    enum Reason: Equatable, Sendable {
        /// Opened, but it isn't in a format this iPhone can show. The file itself is intact.
        case unsupported
        /// Opened, and there was no file inside.
        case empty
        /// Sealed for a vault that was on this iPhone before this one.
        case otherVault
        /// The sealed copy couldn't be read.
        case unreadable
    }

    /// Where the sealed copy is waiting.
    enum Origin: Equatable, Sendable {
        case shareSheet, mac
    }

    /// The sealed copy's file name.
    var id: String
    var origin: Origin
    /// The item's own name, when it could be opened.
    var filename: String? = nil
    var reason: Reason

    /// Only a file that opened can be handed back to the owner.
    var canSaveCopy: Bool { origin == .shareSheet && reason == .unsupported }

    var title: String { filename ?? (origin == .mac ? "A result from your Mac" : "A shared item") }

    var explanation: String {
        switch reason {
        case .unsupported: return "Sanctum can't open this kind of file. Keep the original, or save a copy somewhere else."
        case .empty: return "The file that arrived was empty. Keep the original."
        case .otherVault: return "It was sealed for an earlier vault and can't be opened here. Keep the original."
        case .unreadable: return "It couldn't be read. Keep the original."
        }
    }
}

/// What one walk through the inbox did.
struct InboxImportReport: Equatable, Sendable {
    /// Items that are in the saved vault index, and whose sealed copies are gone.
    var imported = 0
    var problems: [InboxProblem] = []
    /// Items that couldn't be written this time (a full disk, for example). They stay sealed and are tried again at
    /// the next unlock.
    var notSaved = 0

    /// One line for the owner after an unlock, or nil when nothing happened.
    var message: String? {
        var parts: [String] = []
        if imported > 0 {
            parts.append(imported == 1 ? "1 item arrived in your vault" : "\(imported) items arrived in your vault")
        }
        if !problems.isEmpty {
            parts.append(problems.count == 1
                ? "1 item couldn't be opened. Keep its original and see Import"
                : "\(problems.count) items couldn't be opened. Keep their originals and see Import")
        }
        if notSaved > 0 {
            parts.append("Some new items couldn't be saved yet. Sanctum tries again at your next unlock")
        }
        return parts.isEmpty ? nil : parts.joined(separator: ". ")
    }
}
