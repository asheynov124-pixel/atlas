import SwiftUI

/// Text field for a Recovery Key that formats as you type: "K7QM-2XRA-9T4D-…".
/// Carries `AXID.recoveryField`.
struct RecoveryKeyField: View {
    @Binding var text: String
    var prompt: String = "XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
    var onSubmit: () -> Void = {}

    @FocusState private var isFocused: Bool

    // Explicit, because a private @FocusState would make the memberwise initialiser private.
    init(text: Binding<String>, prompt: String = "XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX", onSubmit: @escaping () -> Void = {}) {
        self._text = text
        self.prompt = prompt
        self.onSubmit = onSubmit
    }

    var body: some View {
        TextField("", text: $text, prompt: Text(prompt).foregroundStyle(Theme.textTertiary))
            .font(SanctumFont.mono(15))
            .foregroundStyle(Theme.textPrimary)
            .textInputAutocapitalization(.characters)
            .autocorrectionDisabled()
            .keyboardType(.asciiCapable)
            .submitLabel(.go)
            .focused($isFocused)
            .padding(16)
            .sanctumCard(cornerRadius: Theme.cornerSmall)
            .onChange(of: text) { _, newValue in
                let formatted = RecoveryKeyFormatting.format(newValue)
                if formatted != newValue { text = formatted }
            }
            .onSubmit(onSubmit)
            .accessibilityLabel(Text("Recovery Key"))
            .accessibilityIdentifier(AXID.recoveryField)
            .onAppear { isFocused = true }
    }
}

enum RecoveryKeyFormatting {
    /// 7 groups × 4 characters.
    static let characterCount = 28

    /// Uppercases, drops anything but letters and digits, and inserts a dash every four characters.
    static func format(_ raw: String) -> String {
        let cleaned = raw.uppercased().unicodeScalars
            .filter { ($0.value >= 48 && $0.value <= 57) || ($0.value >= 65 && $0.value <= 90) }
            .prefix(characterCount)
        var result = ""
        for (index, scalar) in cleaned.enumerated() {
            if index > 0 && index % 4 == 0 { result.append("-") }
            result.unicodeScalars.append(scalar)
        }
        return result
    }

    /// Normalises look-alike characters the way Crockford base32 does (O→0, I/L→1).
    static func normalized(_ group: String) -> String {
        String(group.uppercased().map { character -> Character in
            switch character {
            case "O": return "0"
            case "I", "L": return "1"
            default: return character
            }
        })
    }
}
