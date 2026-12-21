import SwiftUI
import LocalAuthentication

/// A row of dots that fill with champagne as digits are entered.
struct PINDots: View {
    let length: Int
    let filled: Int

    var body: some View {
        HStack(spacing: 18) {
            ForEach(0..<max(length, 1), id: \.self) { index in
                let isFilled = index < filled
                Circle()
                    .fill(isFilled ? Theme.accent : Color.clear)
                    .overlay(Circle().strokeBorder(isFilled ? Theme.accent : Theme.textTertiary, lineWidth: 1.5))
                    .frame(width: 14, height: 14)
                    .scaleEffect(isFilled ? 1.08 : 1)
                    .shadow(color: isFilled ? Theme.accent.opacity(0.45) : .clear, radius: 6)
            }
        }
        .animation(Theme.snappy, value: filled)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("\(filled) of \(length) digits entered"))
    }
}

/// Round glass number pad. Every key carries `AXID.pinKey + digit`; delete carries `AXID.pinDelete`.
struct PINKeypad: View {
    var isEnabled: Bool = true
    /// When set, a biometric key appears bottom-left (`AXID.faceIDButton`).
    var biometryType: LABiometryType? = nil
    var onBiometry: (() -> Void)? = nil
    let onDigit: (Int) -> Void
    let onDelete: () -> Void

    private let rows: [[Int]] = [[1, 2, 3], [4, 5, 6], [7, 8, 9]]
    private static let keySize: CGFloat = 76

    var body: some View {
        VStack(spacing: 16) {
            ForEach(rows, id: \.self) { row in
                HStack(spacing: 24) {
                    ForEach(row, id: \.self) { digit in
                        digitKey(digit)
                    }
                }
            }
            HStack(spacing: 24) {
                biometryKey
                digitKey(0)
                deleteKey
            }
        }
        .disabled(!isEnabled)
        .opacity(isEnabled ? 1 : 0.45)
    }

    private func digitKey(_ digit: Int) -> some View {
        Button {
            Haptics.tap()
            onDigit(digit)
        } label: {
            Text("\(digit)")
                .font(.system(size: 32, weight: .light, design: .rounded))
                .foregroundStyle(Theme.textPrimary)
                .frame(width: Self.keySize, height: Self.keySize)
                .contentShape(Circle())
        }
        .buttonStyle(KeypadKeyStyle(isGlass: true))
        .accessibilityLabel(Text("\(digit)"))
        .accessibilityIdentifier(AXID.pinKey + "\(digit)")
    }

    @ViewBuilder
    private var biometryKey: some View {
        if let type = biometryType, let symbol = BiometryInfo.symbol(for: type), let onBiometry {
            Button {
                Haptics.tap()
                onBiometry()
            } label: {
                Image(systemName: symbol)
                    .font(.system(size: 28, weight: .regular))
                    .foregroundStyle(Theme.accent)
                    .frame(width: Self.keySize, height: Self.keySize)
                    .contentShape(Circle())
            }
            .buttonStyle(KeypadKeyStyle(isGlass: false))
            .accessibilityLabel(Text("Unlock with \(BiometryInfo.name(for: type))"))
            .accessibilityIdentifier(AXID.faceIDButton)
        } else {
            Color.clear.frame(width: Self.keySize, height: Self.keySize)
        }
    }

    private var deleteKey: some View {
        Button {
            Haptics.tap()
            onDelete()
        } label: {
            Image(systemName: "delete.left")
                .font(.system(size: 24, weight: .regular))
                .foregroundStyle(Theme.textSecondary)
                .frame(width: Self.keySize, height: Self.keySize)
                .contentShape(Circle())
        }
        .buttonStyle(KeypadKeyStyle(isGlass: false))
        .accessibilityLabel(Text("Delete"))
        .accessibilityIdentifier(AXID.pinDelete)
    }
}

private struct KeypadKeyStyle: ButtonStyle {
    let isGlass: Bool

    func makeBody(configuration: Configuration) -> some View {
        KeypadKeyBody(label: configuration.label, isPressed: configuration.isPressed, isGlass: isGlass)
    }
}

private struct KeypadKeyBody: View {
    let label: ButtonStyleConfiguration.Label
    let isPressed: Bool
    let isGlass: Bool

    var body: some View {
        Group {
            if isGlass {
                label
                    .background(Circle().fill(Color.white.opacity(isPressed ? 0.16 : 0.0)))
                    .sanctumGlass(cornerRadius: 38, interactive: true)
            } else {
                label
                    .background(Circle().fill(Color.white.opacity(isPressed ? 0.10 : 0.0)))
            }
        }
        .scaleEffect(isPressed ? 0.94 : 1)
        .animation(Theme.snappy, value: isPressed)
    }
}

/// Horizontal shake for a wrong PIN. Increment `shakes` to play it once.
struct ShakeEffect: GeometryEffect {
    var shakes: CGFloat
    var distance: CGFloat = 10

    var animatableData: CGFloat {
        get { shakes }
        set { shakes = newValue }
    }

    func effectValue(size: CGSize) -> ProjectionTransform {
        let x = distance * sin(shakes * .pi * 4)
        return ProjectionTransform(CGAffineTransform(translationX: x, y: 0))
    }
}

/// Names and symbols for the device's biometric sensor.
enum BiometryInfo {
    static func name(for type: LABiometryType) -> String {
        switch type {
        case .faceID: return "Face ID"
        case .touchID: return "Touch ID"
        case .opticID: return "Optic ID"
        default: return "Face ID"
        }
    }

    static func symbol(for type: LABiometryType) -> String? {
        switch type {
        case .faceID: return "faceid"
        case .touchID: return "touchid"
        case .opticID: return "opticid"
        default: return nil
        }
    }
}
