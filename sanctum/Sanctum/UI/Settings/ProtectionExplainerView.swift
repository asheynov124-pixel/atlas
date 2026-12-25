import SwiftUI
import LocalAuthentication

/// Settings → About → How Sanctum protects you. Plain language, with the unlock ladder.
struct ProtectionExplainerView: View {
    let store: VaultStore

    @Environment(AppModel.self) private var app

    private struct Point: Identifiable {
        let id = UUID()
        let symbol: String
        let title: String
        let detail: String
    }

    private let points: [Point] = [
        Point(symbol: "lock.square.stack",
              title: "Encrypted, file by file",
              detail: "Every photo, video, thumbnail and the catalogue itself is sealed with AES-256-GCM. Each file has its own key, derived from your vault's master key, which never touches the disk unwrapped."),
        Point(symbol: "icloud.slash",
              title: "No account, no server",
              detail: "Sanctum has nothing to sign in to and nowhere to upload to. Your vault is excluded from iCloud and iTunes backups; make encrypted backups yourself when you want them."),
        Point(symbol: "cpu",
              title: "Studio tells you where pixels go",
              detail: "Every Studio tool carries a badge. On-device tools never leave this iPhone; your Mac stays on your network; cloud tools send only what you choose, with your own keys."),
        Point(symbol: "theatermasks",
              title: "Room for a second vault",
              detail: "A second PIN can open a separate vault with its own photos and its own key."),
        Point(symbol: "camera.metering.unknown",
              title: "Break-in photos",
              detail: "After wrong PINs, Sanctum silently takes a front-camera photo and stores it encrypted."),
        Point(symbol: "rectangle.on.rectangle.slash",
              title: "Hidden when you look away",
              detail: "Sanctum covers itself in the app switcher, locks when you leave, and can lock when your screen is recorded or mirrored."),
    ]

    private var controls: VaultControls { VaultControls(lock: app.lock, store: store) }

    @ViewBuilder
    private var badges: some View {
        LocalityBadge(locality: .onDevice)
        LocalityBadge(locality: .yourComputer)
        LocalityBadge(locality: .cloud)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                VStack(alignment: .leading, spacing: 12) {
                    Eyebrow("Security model", color: Theme.accent)
                    Text("How Sanctum protects you")
                        .font(SanctumFont.display(34))
                        .foregroundStyle(Theme.textPrimary)
                        .fixedSize(horizontal: false, vertical: true)
                    Text("Your photos are only ever readable on this iPhone, while Sanctum is open, after you unlock it. Here's what stands in the way of everyone else.")
                        .font(SanctumFont.body(16))
                        .foregroundStyle(Theme.textSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }

                // The same switches the Security section of this vault shows.
                UnlockLadderView(
                    includesBiometry: controls.isBiometricUnlockOn && app.lock.biometryType != LABiometryType.none,
                    includesPasscode: controls.isPasscodeBackupOn,
                    biometryName: BiometryInfo.name(for: app.lock.biometryType),
                    biometrySymbol: BiometryInfo.symbol(for: app.lock.biometryType) ?? "faceid"
                )
                .padding(20)
                .frame(maxWidth: .infinity, alignment: .leading)
                .sanctumCard()

                VStack(alignment: .leading, spacing: 10) {
                    Eyebrow("Where things happen")
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 8) { badges }
                        VStack(alignment: .leading, spacing: 8) { badges }
                    }
                }

                VStack(alignment: .leading, spacing: 22) {
                    ForEach(points) { point in
                        HStack(alignment: .top, spacing: 14) {
                            Image(systemName: point.symbol)
                                .font(.system(size: 18, weight: .medium))
                                .foregroundStyle(Theme.accent)
                                .frame(width: 30, height: 30)
                            VStack(alignment: .leading, spacing: 4) {
                                Text(point.title)
                                    .font(SanctumFont.body(16, weight: .semibold))
                                    .foregroundStyle(Theme.textPrimary)
                                Text(point.detail)
                                    .font(SanctumFont.body(14))
                                    .foregroundStyle(Theme.textSecondary)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                        .accessibilityElement(children: .combine)
                    }
                }

                Text("If you forget your PIN and lose your Recovery Key, nobody can open your vault — not even us. That's the point.")
                    .font(SanctumFont.title(18))
                    .foregroundStyle(Theme.textPrimary)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 4)
            }
            .padding(.horizontal, Theme.gutter)
            .padding(.vertical, 24)
        }
        .sanctumBackground()
        .navigationBarTitleDisplayMode(.inline)
    }
}
