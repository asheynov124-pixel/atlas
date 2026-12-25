import SwiftUI
import UIKit

/// Settings → Mac Mirror. Pushed inside Settings' NavigationStack (no stack of its own).
struct MacMirrorView: View {
    @Environment(AppModel.self) private var app

    /// The open vault. Each vault has its own pairing (`HarborSettings`); this screen shows and changes only it.
    let slot: VaultSlot

    @State private var pairing: HarborPairing?
    @State private var hello: HarborHello? = nil
    @State private var helloError: String? = nil
    @State private var confirmsUnpair = false
    @State private var copiedID = false

    init(slot: VaultSlot) {
        self.slot = slot
        _pairing = State(initialValue: HarborSettings.load(slot: slot))
    }

    private var engine: MirrorEngine { MirrorEngine.shared }
    private var controls: VaultControls? {
        guard let store = app.store, store.session.slot == slot else { return nil }
        return VaultControls(lock: app.lock, store: store)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                header
                if pairing == nil {
                    HarborPairingPanel(slot: slot) { _, newHello in
                        withAnimation(Theme.spring) {
                            pairing = HarborSettings.load(slot: slot)
                            hello = newHello
                            helloError = nil
                        }
                        engine.refreshState(for: slot)
                    }
                } else {
                    statusCard
                    // Automatic mirroring mirrors only the primary vault. The decoy's switch is its own
                    // (`VaultControls`): it neither shows nor changes the real one.
                    automaticCard
                    macCard
                    unpairButton
                }
                honestyNote
            }
            .padding(Theme.gutter)
        }
        .sanctumBackground()
        .navigationTitle("Mac Mirror")
        .navigationBarTitleDisplayMode(.inline)
        .accessibilityIdentifier(AXID.macMirrorView)
        .task {
            engine.refreshState(for: slot)
            await loadHello()
        }
        .confirmationDialog("Unpair this Mac?", isPresented: $confirmsUnpair, titleVisibility: .visible) {
            Button("Unpair", role: .destructive) { unpair() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Sanctum stops mirroring. The encrypted copy stays on your Mac until you delete it there.")
        }
    }

    // MARK: Sections

    private var header: some View {
        VStack(alignment: .leading, spacing: 10) {
            LocalityBadge(locality: .yourComputer)
            Text("Mac Mirror")
                .font(SanctumFont.display(32))
                .foregroundStyle(Theme.textPrimary)
            Text("An exact, encrypted copy of your vault on your own Mac, over Tailscale. If you lose this iPhone, you can restore everything from it.")
                .font(SanctumFont.body(16))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var statusCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline) {
                Eyebrow("Status")
                Spacer()
                if isRunningHere {
                    ProgressView()
                        .controlSize(.small)
                        .tint(Theme.accent)
                }
            }
            Label {
                Text(statusText)
                    .font(SanctumFont.body(17, weight: .semibold))
                    .foregroundStyle(statusColor)
                    .fixedSize(horizontal: false, vertical: true)
            } icon: {
                Image(systemName: statusSymbol)
                    .foregroundStyle(statusColor)
            }
            .accessibilityIdentifier("harbor.mirror.status")

            if case .uploading(let done, let total, _) = slotState, total > 0 {
                ProgressView(value: Double(done), total: Double(total))
                    .tint(Theme.accent)
            }

            VStack(alignment: .leading, spacing: 6) {
                detailRow("Last mirrored", value: lastMirroredText)
                let bytes = engine.mirroredBytes(for: slot)
                detailRow("On your Mac", value: bytes > 0 ? Format.bytes(bytes) : "—")
            }

            let skipped = engine.skippedLockedFiles(for: slot)
            if skipped > 0 {
                Text("\(skipped) \(skipped == 1 ? "file was" : "files were") locked by iOS and will go next time your iPhone is unlocked.")
                    .font(SanctumFont.body(13))
                    .foregroundStyle(Theme.textTertiary)
                    .fixedSize(horizontal: false, vertical: true)
            }

            if isRunningHere {
                Button("Stop") {
                    Haptics.tap()
                    engine.cancel()
                }
                .buttonStyle(SanctumButtonStyle(kind: .secondary))
            } else {
                Button {
                    Task { await mirrorNow() }
                } label: {
                    Label("Mirror now", systemImage: "arrow.triangle.2.circlepath")
                }
                .buttonStyle(SanctumButtonStyle(kind: .primary))
                .disabled(app.store == nil)
                .accessibilityIdentifier("harbor.mirror.now")
            }
        }
        .padding(18)
        .sanctumCard()
    }

    private var automaticCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            Toggle(isOn: Binding(
                get: { controls?.mirrorsAtNight ?? false },
                set: { newValue in
                    Haptics.tap()
                    controls?.setMirrorsAtNight(newValue)
                }
            )) {
                Text("Mirror automatically at night")
                    .font(SanctumFont.body(16, weight: .medium))
                    .foregroundStyle(Theme.textPrimary)
            }
            .tint(Theme.accent)
            .accessibilityIdentifier("harbor.mirror.automatic")
            Text("While your iPhone charges and is online. iOS picks the exact time, and files it keeps locked go the next time you open Sanctum.")
                .font(SanctumFont.body(13))
                .foregroundStyle(Theme.textTertiary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(18)
        .sanctumCard()
    }

    private var macCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Eyebrow("Your Mac")
            detailRow("Name", value: hello?.name ?? HarborSettings.displayName(slot: slot) ?? "Mac")
            detailRow("Address", value: pairing?.hostAndPort ?? "—")
            if pairing?.allowsLAN == true {
                lanWarningRow
            }
            if let free = hello?.freeBytes {
                detailRow("Free space", value: Format.bytes(free))
            }
            if let hello {
                detailRow("Draw Things", value: hello.drawThings ? "Ready" : "Not running")
            } else if let helloError {
                Text(helloError)
                    .font(SanctumFont.body(13))
                    .foregroundStyle(Theme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let id = HarborVaultID.existing(for: slot) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Mirror ID")
                        .font(SanctumFont.body(14))
                        .foregroundStyle(Theme.textSecondary)
                    HStack(spacing: 8) {
                        Text(id)
                            .font(SanctumFont.mono(12))
                            .foregroundStyle(Theme.textPrimary)
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                            .textSelection(.enabled)
                        Spacer(minLength: 0)
                        Button {
                            UIPasteboard.general.string = id
                            Haptics.success()
                            copiedID = true
                        } label: {
                            Image(systemName: copiedID ? "checkmark" : "doc.on.doc")
                                .frame(width: 44, height: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .foregroundStyle(Theme.accent)
                        .accessibilityLabel(Text("Copy mirror ID"))
                    }
                    Text("Keep a note of it: Restore from Mac asks for it on a new iPhone.")
                        .font(SanctumFont.body(12))
                        .foregroundStyle(Theme.textTertiary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.top, 4)
            }
        }
        .padding(18)
        .sanctumCard()
    }

    private var unpairButton: some View {
        Button("Unpair this Mac") {
            Haptics.warning()
            confirmsUnpair = true
        }
        .buttonStyle(SanctumButtonStyle(kind: .destructive))
        .disabled(isRunningHere)
        .accessibilityIdentifier("harbor.mirror.unpair")
    }

    private var honestyNote: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: "lock.shield")
                .font(.system(size: 20, weight: .semibold))
                .foregroundStyle(Theme.accent)
                .accessibilityHidden(true)
            Text("Your Mac stores only encrypted files. Without your Recovery Key, they're unreadable — even to you.")
                .font(SanctumFont.body(14))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(16)
        .sanctumGlass(cornerRadius: Theme.cornerSmall)
    }

    /// Shown when the pairing came from `harbor pair --allow-lan` with a LAN address.
    private var lanWarningRow: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: "exclamationmark.triangle.fill")
                .foregroundStyle(Theme.danger)
                .accessibilityHidden(true)
            Text("Paired over your local network, not Tailscale. Traffic isn't encrypted, so anyone on this Wi-Fi can read what goes to your Mac. Pair again with Tailscale on when you can.")
                .font(SanctumFont.body(13))
                .foregroundStyle(Theme.danger)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("harbor.mirror.lanWarning")
    }

    private func detailRow(_ label: String, value: String) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label)
                .font(SanctumFont.body(14))
                .foregroundStyle(Theme.textSecondary)
            Spacer(minLength: 12)
            Text(value)
                .font(SanctumFont.body(14, weight: .medium))
                .foregroundStyle(Theme.textPrimary)
                .multilineTextAlignment(.trailing)
                .lineLimit(2)
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: State text

    /// Only this vault's run and state: a background mirror of the primary vault is invisible from the decoy.
    private var slotState: MirrorEngine.State { engine.state(for: slot) }
    private var isRunningHere: Bool { engine.isRunning(for: slot) }

    private var statusText: String {
        switch slotState {
        case .idle: return "Not mirrored yet"
        case .checking: return "Checking your Mac…"
        case .uploading(let done, let total, let bytes):
            return total == 0 ? "Finishing…" : "Sending \(done) of \(total) · \(Format.bytes(bytes))"
        case .upToDate: return "Up to date"
        case .failed(let message): return message
        case .notPaired: return "Not paired"
        }
    }

    private var statusSymbol: String {
        switch slotState {
        case .idle: return "circle.dashed"
        case .checking, .uploading: return "arrow.up.circle"
        case .upToDate: return "checkmark.circle.fill"
        case .failed: return "exclamationmark.triangle.fill"
        case .notPaired: return "link.badge.plus"
        }
    }

    private var statusColor: Color {
        switch slotState {
        case .upToDate: return Theme.success
        case .failed: return Theme.danger
        default: return Theme.textPrimary
        }
    }

    private var lastMirroredText: String {
        guard let date = engine.lastSuccess(for: slot) else { return "Never" }
        return date.formatted(.relative(presentation: .named))
    }

    // MARK: Actions

    private func loadHello() async {
        guard let pairing, let client = try? HarborClient(pairing: pairing) else { return }
        do {
            hello = try await client.hello()
            helloError = nil
        } catch is CancellationError {
            return
        } catch {
            helloError = MirrorEngine.message(for: error)
        }
    }

    private func mirrorNow() async {
        guard let store = app.store else { return }
        // Only the ciphertext folder goes to the engine: the run holds no reference to the open vault, and a
        // lock cancels it (AppModel.lockNow → cancelForegroundRun).
        let directory = store.session.directory
        let runSlot = store.session.slot
        weak var openStore = store
        let previousSuccess = engine.lastSuccess(for: runSlot)
        Haptics.tap()
        await engine.mirror(slotDirectory: directory, slot: runSlot, startedInForeground: true)
        // Nothing is said once the vault has locked: the toast would show over the lock screen or the cover.
        guard app.isShowing(openStore) else { return }
        switch engine.state(for: runSlot) {
        case .upToDate(let date) where date != previousSuccess:
            Haptics.success()
            app.showToast("Mirrored to your Mac")
        case .failed:
            Haptics.error()
        default:
            break
        }
    }

    private func unpair() {
        // Only this vault's Mac. Another vault's pairing, its run and automatic mirroring (primary only) stay.
        if engine.isRunning(for: slot) { engine.cancel() }
        controls?.setMirrorsAtNight(false)
        if slot == .primary { MirrorBackground.cancel() }
        HarborSettings.clear(slot: slot)
        withAnimation(Theme.spring) {
            pairing = nil
            hello = nil
            helloError = nil
        }
        engine.refreshState(for: slot)
        Haptics.success()
        app.showToast("Mac unpaired")
    }
}
