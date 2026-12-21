import SwiftUI
import UIKit

/// Picks the home-screen icon: Sanctum's own, or a Calculator, Notes or Compass look.
/// Meant to sit inside a `List` / `Form` section (it is a single row holding a grid).
struct AppIconPicker: View {
    @State private var current: AlternateAppIcon = .classic
    @State private var isChanging = false
    @State private var errorText: String? = nil

    private let columns = [GridItem(.adaptive(minimum: 72, maximum: 96), spacing: 14)]

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            LazyVGrid(columns: columns, alignment: .leading, spacing: 16) {
                ForEach(AlternateAppIcon.allCases) { icon in
                    tile(icon)
                }
            }
            if let errorText {
                Text(errorText)
                    .font(SanctumFont.body(13))
                    .foregroundStyle(Theme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.vertical, 8)
        .onAppear {
            current = AlternateAppIcon.matching(iconName: UIApplication.shared.alternateIconName)
        }
    }

    private func tile(_ icon: AlternateAppIcon) -> some View {
        let isSelected = icon == current
        return Button {
            Task { await select(icon) }
        } label: {
            VStack(spacing: 8) {
                IconPreview(icon: icon)
                    .frame(width: 64, height: 64)
                    .overlay(
                        RoundedRectangle(cornerRadius: 15, style: .continuous)
                            .strokeBorder(isSelected ? Theme.accent : Theme.hairline, lineWidth: isSelected ? 2.5 : 1)
                            .padding(-4)
                    )
                    .padding(4)
                HStack(spacing: 4) {
                    if isSelected {
                        Image(systemName: "checkmark.circle.fill")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(Theme.accent)
                    }
                    Text(icon.title)
                        .font(SanctumFont.body(12, weight: isSelected ? .semibold : .regular))
                        .foregroundStyle(isSelected ? Theme.textPrimary : Theme.textSecondary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
            }
            .frame(maxWidth: .infinity)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(isChanging)
        .accessibilityLabel(Text("\(icon.title) icon"))
        .accessibilityAddTraits(isSelected ? .isSelected : [])
        .accessibilityIdentifier("disguise.icon.\(icon.rawValue)")
    }

    private func select(_ icon: AlternateAppIcon) async {
        guard icon != current, !isChanging else { return }
        errorText = nil
        guard UIApplication.shared.supportsAlternateIcons else {
            errorText = "This iPhone doesn't allow changing the app icon."
            Haptics.error()
            return
        }
        isChanging = true
        defer { isChanging = false }
        do {
            try await UIApplication.shared.setAlternateIconName(icon.iconName)
            current = icon
            Haptics.success()
        } catch {
            current = AlternateAppIcon.matching(iconName: UIApplication.shared.alternateIconName)
            errorText = "iOS didn't change the icon. Try again."
            Haptics.error()
        }
    }
}

/// The icon as drawn inside the app, from its preview image set (or an SF Symbol if that is missing).
private struct IconPreview: View {
    let icon: AlternateAppIcon

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 14, style: .continuous)
        Group {
            if let image = UIImage(named: icon.previewAssetName) {
                Image(uiImage: image)
                    .resizable()
                    .interpolation(.high)
                    .scaledToFill()
            } else {
                ZStack {
                    Theme.surfaceRaised
                    Image(systemName: icon.fallbackSymbol)
                        .font(.system(size: 26, weight: .medium))
                        .foregroundStyle(Theme.accent)
                }
            }
        }
        .clipShape(shape)
        .accessibilityHidden(true)
    }
}
