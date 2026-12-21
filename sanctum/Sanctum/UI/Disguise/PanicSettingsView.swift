import SwiftUI

/// Panic triggers (face down, shake) and what they do (lock, or swap to the decoy). Primary vault only.
struct PanicSettingsView: View {
    @Environment(AppModel.self) private var app
    @AppStorage(PanicSettings.faceDownKey) private var faceDown = false
    @AppStorage(PanicSettings.shakeKey) private var shake = false
    @AppStorage(PanicSettings.actionKey) private var actionRaw = PanicAction.lock.rawValue

    @State private var isDecoyKeyReady = false
    @State private var errorText: String? = nil

    private var action: PanicAction { PanicAction(rawValue: actionRaw) ?? .lock }
    private var handler: (any PanicLockHandling)? { PanicController.lockHandler(for: app) }
    private var canUseDecoy: Bool { app.lock.hasDecoy && handler != nil }

    var body: some View {
        List {
            Section {
                Toggle(isOn: $faceDown) {
                    SettingsLabel("Put the phone face down", symbol: "iphone.slash")
                }
                .accessibilityIdentifier("panic.faceDown")
                Toggle(isOn: $shake) {
                    SettingsLabel("Shake the phone", symbol: "iphone.radiowaves.left.and.right")
                }
                .accessibilityIdentifier("panic.shake")
            } header: {
                Eyebrow("When I")
            } footer: {
                Text("Works while Sanctum is open and in front. Sanctum reads the motion sensors only then, and nothing leaves your iPhone.")
            }
            .listRowBackground(Theme.surface)

            Section {
                ForEach(PanicAction.allCases) { option in
                    actionRow(option)
                }
            } header: {
                Eyebrow("Sanctum will")
            } footer: {
                Text(actionFooter)
            }
            .listRowBackground(Theme.surface)

            if let errorText {
                Section {
                    Label {
                        Text(errorText)
                            .font(SanctumFont.body(14))
                            .foregroundStyle(Theme.textSecondary)
                    } icon: {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .foregroundStyle(Theme.danger)
                    }
                }
                .listRowBackground(Theme.surface)
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .sanctumBackground()
        .navigationTitle("Panic")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear(perform: refresh)
        .onChange(of: faceDown) { _, _ in Haptics.tap() }
        .onChange(of: shake) { _, _ in Haptics.tap() }
    }

    private func actionRow(_ option: PanicAction) -> some View {
        let isSelected = option == action
        let isAvailable = option == .lock || canUseDecoy
        return Button {
            choose(option)
        } label: {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: option == .lock ? "lock.fill" : "theatermasks.fill")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(Theme.accent)
                    .frame(width: 26)
                VStack(alignment: .leading, spacing: 3) {
                    Text(option.title)
                        .font(SanctumFont.body(16))
                        .foregroundStyle(Theme.textPrimary)
                    Text(isAvailable ? option.detail : "Set up a decoy PIN in Security first.")
                        .font(SanctumFont.body(13))
                        .foregroundStyle(Theme.textSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 8)
                if isSelected {
                    Image(systemName: "checkmark")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(Theme.accent)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!isAvailable)
        .opacity(isAvailable ? 1 : 0.45)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
        .accessibilityIdentifier("panic.action.\(option.rawValue)")
    }

    private var actionFooter: String {
        switch action {
        case .lock:
            return "Locks at once with a gentle tap you can feel, and nothing flashes on screen."
        case .decoy:
            if isDecoyKeyReady {
                return "A copy of the decoy vault's key stays in this iPhone's Keychain so a panic can open the decoy without a PIN. It can't open your real vault."
            }
            return "The decoy key is missing, so a panic will only lock. Choose \u{201C}Switch to the decoy vault\u{201D} again to fix it."
        }
    }

    private func refresh() {
        isDecoyKeyReady = handler?.isPanicDecoyEnabled ?? false
        if action == .decoy && !canUseDecoy {
            errorText = "The decoy vault is gone, so a panic will only lock."
        }
    }

    private func choose(_ option: PanicAction) {
        errorText = nil
        switch option {
        case .lock:
            handler?.disablePanicDecoy()
            actionRaw = PanicAction.lock.rawValue
            isDecoyKeyReady = false
            Haptics.tap()
        case .decoy:
            guard let handler, app.lock.hasDecoy else {
                errorText = "Set up a decoy PIN in Security first."
                Haptics.error()
                return
            }
            do {
                try handler.enablePanicDecoy()
                actionRaw = PanicAction.decoy.rawValue
                isDecoyKeyReady = true
                Haptics.success()
            } catch {
                errorText = "Sanctum couldn't get the decoy ready for panic. Set the decoy PIN again, then try once more."
                Haptics.error()
            }
        }
    }
}
