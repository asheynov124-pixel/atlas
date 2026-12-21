import SwiftUI

/// The unlock ladder: each rung opens the vault; Sanctum tries them top to bottom.
struct UnlockLadderView: View {
    var includesBiometry: Bool = true
    var includesPasscode: Bool = true
    var biometryName: String = "Face ID"
    var biometrySymbol: String = "faceid"

    private struct Rung: Identifiable {
        let id: Int
        let symbol: String
        let title: String
        let detail: String
        let isActive: Bool
    }

    private var rungs: [Rung] {
        [
            Rung(id: 0, symbol: biometrySymbol, title: biometryName, detail: "Everyday unlock, in a glance.", isActive: includesBiometry),
            Rung(id: 1, symbol: "circle.grid.3x3.fill", title: "Your PIN", detail: "Always works. Pauses after repeated wrong tries.", isActive: true),
            Rung(id: 2, symbol: "iphone", title: "iPhone passcode", detail: "Optional backup if you forget your PIN.", isActive: includesPasscode),
            Rung(id: 3, symbol: "key.horizontal.fill", title: "Recovery Key", detail: "The last resort. Also restores backups on a new iPhone.", isActive: true),
        ]
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Eyebrow("Unlock ladder")
                .padding(.bottom, 14)
            ForEach(rungs) { rung in
                HStack(alignment: .top, spacing: 14) {
                    VStack(spacing: 0) {
                        ZStack {
                            Circle()
                                .fill(rung.isActive ? Theme.accent.opacity(0.16) : Theme.surfaceRaised)
                            Image(systemName: rung.symbol)
                                .font(.system(size: 15, weight: .semibold))
                                .foregroundStyle(rung.isActive ? Theme.accent : Theme.textTertiary)
                        }
                        .frame(width: 36, height: 36)
                        if rung.id < rungs.count - 1 {
                            Rectangle()
                                .fill(Theme.hairline)
                                .frame(width: 1.5, height: 26)
                        }
                    }
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 8) {
                            Text(rung.title)
                                .font(SanctumFont.body(16, weight: .semibold))
                                .foregroundStyle(rung.isActive ? Theme.textPrimary : Theme.textTertiary)
                            if !rung.isActive {
                                Text("Off")
                                    .font(SanctumFont.eyebrow(10))
                                    .foregroundStyle(Theme.textTertiary)
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(Capsule().fill(Theme.surfaceRaised))
                            }
                        }
                        Text(rung.detail)
                            .font(SanctumFont.body(13))
                            .foregroundStyle(Theme.textSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.top, 7)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}
