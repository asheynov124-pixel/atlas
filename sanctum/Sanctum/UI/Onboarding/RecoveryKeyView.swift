import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// Shows a Recovery Key exactly once. On first setup, and before a replacement key is saved (DL-6), the user must
/// prove they kept it: hold "I've saved it" for three seconds, then type the key's last group.
struct RecoveryKeyView: View {
    let key: RecoveryKey
    let isFirstTime: Bool
    /// The hold-and-type check is shown (always on first setup).
    let requiresConfirmation: Bool
    /// Called when the user is done. Without it the view dismisses itself.
    var onFinished: (() -> Void)? = nil
    /// Shown as "Keep my current key" when set: the candidate key is thrown away and nothing changes.
    var onCancel: (() -> Void)? = nil

    @Environment(\.dismiss) private var dismiss
    @State private var copied = false
    @State private var holdProgress: CGFloat = 0
    @State private var hasConfirmedSaved = false
    @State private var checkText = ""
    @State private var checkFailed = false
    @State private var shakes: CGFloat = 0
    @FocusState private var checkFocused: Bool

    // Explicit, because a private @FocusState would make the memberwise initialiser private.
    init(key: RecoveryKey, isFirstTime: Bool, onFinished: (() -> Void)? = nil) {
        self.key = key
        self.isFirstTime = isFirstTime
        self.requiresConfirmation = isFirstTime
        self.onFinished = onFinished
        self.onCancel = nil
    }

    /// A replacement key that is not saved yet: `onFinished` runs only after the check succeeds, so the caller
    /// writes the new envelope after the user has proven they kept the key.
    init(key: RecoveryKey, isFirstTime: Bool, confirmationRequired: Bool,
         onCancel: @escaping () -> Void, onFinished: @escaping () -> Void) {
        self.key = key
        self.isFirstTime = isFirstTime
        self.requiresConfirmation = isFirstTime || confirmationRequired
        self.onFinished = onFinished
        self.onCancel = onCancel
    }

    private var groups: [String] {
        key.displayString.split(separator: "-").map(String.init)
    }

    private var lastGroup: String { groups.last ?? "" }

    static func showsKey(requiresConfirmation: Bool, isChecking: Bool) -> Bool {
        !(requiresConfirmation && isChecking)
    }

    private var headerText: String {
        if !Self.showsKey(requiresConfirmation: requiresConfirmation, isChecking: hasConfirmedSaved) {
            return String(localized: "Look at the copy you saved. If you can't find it, show the key again and save it first.")
        }
        if isFirstTime {
            return String(localized: "If you ever forget your PIN, this is the only way back in. It also restores your encrypted backups on a new iPhone. Sanctum can't show it again, and nobody — including us — can recover it for you.")
        }
        if onCancel != nil {
            return String(localized: "Save this key, then finish the check below. Nothing changes until you do. After that, the new key replaces your current one for unlocking this iPhone. Your vault's encryption key stays the same, so backups you've already made still open with your current key: delete them, or keep them as safe as that key.")
        }
        return String(localized: "Save this key now — Sanctum can't show it again. Your vault's encryption key hasn't changed, so backups made earlier still open with your previous Recovery Key.")
    }

    private var shareText: String {
        """
        Sanctum Recovery Key
        \(key.displayString)

        This key opens your Sanctum vault if you forget your PIN, and restores encrypted backups on a new iPhone.
        Keep it somewhere safe and offline. Anyone with this key and your backup can open your vault.
        """
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 26) {
                header
                // During the check the key is off the screen, not just faded: typing it back has to come from the
                // copy the owner saved.
                if Self.showsKey(requiresConfirmation: requiresConfirmation, isChecking: hasConfirmedSaved) {
                    keyCard
                    actions
                }
                if requiresConfirmation {
                    confirmation
                } else {
                    Button("Done") { finish() }
                        .buttonStyle(SanctumButtonStyle(kind: .primary))
                        .accessibilityIdentifier(AXID.onboardingContinue)
                }
                if let onCancel {
                    Button(isFirstTime ? "Not now" : "Keep my current key") { onCancel() }
                        .buttonStyle(SanctumButtonStyle(kind: .plain))
                        .frame(maxWidth: .infinity)
                        .accessibilityIdentifier("recoverykey.cancel")
                }
            }
            .padding(.horizontal, Theme.gutter)
            .padding(.vertical, 28)
        }
        .scrollDismissesKeyboard(.interactively)
        .sanctumBackground()
        .accessibilityIdentifier(AXID.recoveryKeyView)
    }

    // MARK: Sections

    private var header: some View {
        VStack(alignment: .leading, spacing: 12) {
            Eyebrow(isFirstTime && onCancel == nil ? "Step 4 of 4" : "New Recovery Key", color: Theme.accent)
            Text("Your Recovery Key")
                .font(SanctumFont.display(34))
                .foregroundStyle(Theme.textPrimary)
            Text(headerText)
                .font(SanctumFont.body(16))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var keyCard: some View {
        let columns = [GridItem(.flexible()), GridItem(.flexible())]
        return VStack(spacing: 14) {
            LazyVGrid(columns: columns, alignment: .leading, spacing: 12) {
                ForEach(Array(groups.enumerated()), id: \.offset) { index, group in
                    HStack(spacing: 10) {
                        Text("\(index + 1)")
                            .font(SanctumFont.eyebrow(11))
                            .foregroundStyle(Theme.textTertiary)
                            .frame(width: 16, alignment: .trailing)
                        Text(group)
                            .font(SanctumFont.mono(22))
                            .foregroundStyle(Theme.textPrimary)
                            .tracking(2)
                    }
                }
            }
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .sanctumCard()
        .overlay(
            RoundedRectangle(cornerRadius: Theme.corner, style: .continuous)
                .strokeBorder(Theme.accent.opacity(0.25), lineWidth: 1)
        )
        .textSelection(.enabled)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Recovery Key"))
        .accessibilityValue(Text(groups.joined(separator: ", ")))
    }

    private var actions: some View {
        HStack(spacing: 12) {
            Button {
                copyKey()
            } label: {
                Label(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc")
            }
            .buttonStyle(SanctumButtonStyle(kind: .secondary))

            ShareLink(
                item: shareText,
                subject: Text("Sanctum Recovery Key"),
                preview: SharePreview("Sanctum Recovery Key")
            ) {
                Label("Save", systemImage: "square.and.arrow.down")
            }
            .buttonStyle(SanctumButtonStyle(kind: .secondary))
        }
    }

    @ViewBuilder
    private var confirmation: some View {
        if !hasConfirmedSaved {
            VStack(spacing: 10) {
                holdButton
                Text("Hold for three seconds once you've written it down or saved it.")
                    .font(SanctumFont.body(13))
                    .foregroundStyle(Theme.textTertiary)
                    .frame(maxWidth: .infinity)
                    .multilineTextAlignment(.center)
            }
        } else {
            VStack(alignment: .leading, spacing: 12) {
                Eyebrow("Quick check")
                Text("Type group 7 — the last four characters.")
                    .font(SanctumFont.body(16))
                    .foregroundStyle(Theme.textSecondary)
                TextField("", text: $checkText, prompt: Text("XXXX").foregroundStyle(Theme.textTertiary))
                    .font(SanctumFont.mono(24))
                    .tracking(4)
                    .multilineTextAlignment(.center)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .keyboardType(.asciiCapable)
                    .focused($checkFocused)
                    .padding(16)
                    .sanctumCard(cornerRadius: Theme.cornerSmall)
                    .modifier(ShakeEffect(shakes: shakes))
                    .onChange(of: checkText) { _, newValue in checkChanged(newValue) }
                    .accessibilityLabel(Text("Last group of your Recovery Key"))
                if checkFailed {
                    Text("That doesn't match. Look at group 7 of your saved key.")
                        .font(SanctumFont.body(14))
                        .foregroundStyle(Theme.danger)
                }
                Button("Show the key again") {
                    withAnimation(Theme.spring) {
                        hasConfirmedSaved = false
                        holdProgress = 0
                        checkText = ""
                        checkFailed = false
                    }
                }
                .buttonStyle(SanctumButtonStyle(kind: .plain))
            }
            .transition(.opacity.combined(with: .move(edge: .bottom)))
            .onAppear { checkFocused = true }
        }
    }

    private var holdButton: some View {
        ZStack(alignment: .leading) {
            Capsule().fill(Theme.surfaceRaised)
            GeometryReader { proxy in
                Capsule()
                    .fill(Theme.accent)
                    .frame(width: max(0, proxy.size.width * holdProgress))
            }
            Text("Hold — I've saved it")
                .font(SanctumFont.body(17, weight: .semibold))
                .foregroundStyle(holdProgress > 0.5 ? Color.black : Theme.textPrimary)
                .frame(maxWidth: .infinity)
        }
        .frame(height: 54)
        .clipShape(Capsule())
        .overlay(Capsule().strokeBorder(Theme.accent.opacity(0.4), lineWidth: 1))
        .contentShape(Capsule())
        .onLongPressGesture(minimumDuration: 3, maximumDistance: 60, perform: {
            confirmSaved()
        }, onPressingChanged: { pressing in
            if pressing {
                Haptics.tap()
                withAnimation(.linear(duration: 3)) { holdProgress = 1 }
            } else if !hasConfirmedSaved {
                withAnimation(.easeOut(duration: 0.25)) { holdProgress = 0 }
            }
        })
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("I've saved it"))
        .accessibilityHint(Text("Confirms you saved your Recovery Key"))
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { confirmSaved() }
        .accessibilityIdentifier("recoverykey.hold")
    }

    // MARK: Actions

    private func copyKey() {
        UIPasteboard.general.setItems(
            [[UTType.plainText.identifier: key.displayString]],
            options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(180)]
        )
        Haptics.success()
        withAnimation(Theme.snappy) { copied = true }
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(2))
            withAnimation(Theme.snappy) { copied = false }
        }
    }

    private func confirmSaved() {
        guard !hasConfirmedSaved else { return }
        Haptics.success()
        withAnimation(Theme.spring) {
            holdProgress = 1
            hasConfirmedSaved = true
        }
    }

    private func checkChanged(_ value: String) {
        let cleaned = String(value.uppercased().filter { $0.isLetter || $0.isNumber }.prefix(4))
        if cleaned != value {
            checkText = cleaned
            return
        }
        checkFailed = false
        guard cleaned.count == 4 else { return }
        if RecoveryKeyFormatting.normalized(cleaned) == RecoveryKeyFormatting.normalized(lastGroup) {
            checkFocused = false
            finish()
        } else {
            Haptics.error()
            checkFailed = true
            withAnimation(.linear(duration: 0.4)) { shakes += 1 }
        }
    }

    private func finish() {
        Haptics.success()
        if let onFinished {
            onFinished()
        } else {
            dismiss()
        }
    }
}
