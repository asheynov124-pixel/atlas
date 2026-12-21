import SwiftUI

/// Text button in a glass capsule ("Select", "Done"). Prominent uses the champagne fill.
struct LibraryCapsuleButton: View {
    let title: String
    var isProminent: Bool = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            if isProminent {
                label
                    .foregroundStyle(Theme.background)
                    .background(Capsule().fill(Theme.accent))
            } else {
                label
                    .foregroundStyle(Theme.textPrimary)
                    .sanctumGlass(cornerRadius: 22, interactive: true)
            }
        }
        .buttonStyle(.plain)
        .contentShape(Capsule())
    }

    private var label: some View {
        Text(title)
            .font(SanctumFont.body(15, weight: .semibold))
            .lineLimit(1)
            .padding(.horizontal, 16)
            .frame(minHeight: 44)
    }
}

/// Round glass icon used as a `Menu` label so menus match `GlassIconButton`.
struct LibraryGlassMenuIcon: View {
    let systemName: String

    var body: some View {
        Image(systemName: systemName)
            .font(.system(size: 17, weight: .semibold))
            .foregroundStyle(Theme.textPrimary)
            .frame(width: 44, height: 44)
            .sanctumGlass(cornerRadius: 22, interactive: true)
            .contentShape(Circle())
    }
}

/// Large serif title block at the top of the library grid.
struct LibraryHeader: View {
    let total: Int
    let filter: LibraryFilter
    let shown: Int
    let onClearFilter: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Library")
                .font(SanctumFont.display(40))
                .foregroundStyle(Theme.textPrimary)
                .accessibilityAddTraits(.isHeader)
            HStack(spacing: 6) {
                Image(systemName: "lock.fill")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(Theme.accent)
                Text("\(MediaDescriptions.itemCount(total)) · Encrypted")
            }
            .font(SanctumFont.body(14, weight: .medium))
            .foregroundStyle(Theme.textSecondary)
            .accessibilityElement(children: .combine)

            if filter != .all {
                Button(action: onClearFilter) {
                    HStack(spacing: 6) {
                        Image(systemName: filter.symbol)
                        Text("\(filter.title) · \(shown.formatted())")
                        Image(systemName: "xmark")
                            .font(.system(size: 10, weight: .bold))
                            .foregroundStyle(Theme.textTertiary)
                    }
                    .font(SanctumFont.body(13, weight: .semibold))
                    .foregroundStyle(Theme.accent)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 7)
                    .background(Capsule().fill(Theme.accent.opacity(0.14)))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Showing \(filter.title). Clear filter")
                .padding(.top, 4)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Theme.gutter)
        // The floating bar above is a safe-area inset, so the title only needs a little air under it.
        .padding(.top, 6)
        .padding(.bottom, 4)
    }
}

/// First-run state: an illustration and the import call to action.
struct LibraryEmptyState: View {
    let onImport: () -> Void
    let onCamera: () -> Void

    var body: some View {
        VStack(spacing: 30) {
            Spacer(minLength: 40)
            illustration
            VStack(spacing: 12) {
                Text("Your private library")
                    .font(SanctumFont.display(30))
                    .foregroundStyle(Theme.textPrimary)
                Text("Photos and videos you bring in are encrypted on this iPhone. Only you can open them.")
                    .font(SanctumFont.body(16))
                    .foregroundStyle(Theme.textSecondary)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, 12)
            VStack(spacing: 12) {
                Button(action: onImport) {
                    Text("Bring your first photos in").frame(maxWidth: .infinity)
                }
                .buttonStyle(SanctumButtonStyle(kind: .primary))
                Button(action: onCamera) {
                    Text("Take a private photo").frame(maxWidth: .infinity)
                }
                .buttonStyle(SanctumButtonStyle(kind: .secondary))
            }
            .frame(maxWidth: 360)
            Spacer(minLength: 60)
        }
        .padding(.horizontal, Theme.gutter)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    /// Three fanned "photos" in champagne and graphite, sealed by a glass lock.
    private var illustration: some View {
        ZStack {
            card(colors: [Theme.surfaceRaised, Theme.surface])
                .rotationEffect(.degrees(-14))
                .offset(x: -46, y: 8)
            card(colors: [Theme.accentDeep.opacity(0.55), Theme.surfaceRaised])
                .rotationEffect(.degrees(11))
                .offset(x: 46, y: 4)
            card(colors: [Theme.accent.opacity(0.9), Theme.accentDeep])
                .overlay(alignment: .bottomLeading) {
                    Image(systemName: "mountain.2.fill")
                        .font(.system(size: 34))
                        .foregroundStyle(Theme.background.opacity(0.35))
                        .padding(14)
                }
            Image(systemName: "lock.fill")
                .font(.system(size: 22, weight: .semibold))
                .foregroundStyle(Theme.accent)
                .frame(width: 58, height: 58)
                .sanctumGlass(cornerRadius: 29)
                .offset(y: 70)
        }
        .frame(height: 210)
        .accessibilityHidden(true)
    }

    private func card(colors: [Color]) -> some View {
        RoundedRectangle(cornerRadius: 18, style: .continuous)
            .fill(LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing))
            .frame(width: 120, height: 150)
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(Theme.hairline, lineWidth: 1))
            .shadow(color: .black.opacity(0.45), radius: 18, y: 10)
    }
}
