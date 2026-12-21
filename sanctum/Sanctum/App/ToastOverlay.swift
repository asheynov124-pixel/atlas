import SwiftUI

/// Glass capsule that slides down from the top. `AppModel.showToast` clears it after 2.4 s.
struct ToastOverlay: View {
    let text: String?

    var body: some View {
        VStack {
            if let text {
                Text(text)
                    .font(SanctumFont.body(15, weight: .semibold))
                    .foregroundStyle(Theme.textPrimary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 20)
                    .padding(.vertical, 12)
                    .sanctumGlass(cornerRadius: 24)
                    .shadow(color: .black.opacity(0.35), radius: 18, y: 8)
                    .padding(.horizontal, Theme.gutter)
                    .padding(.top, 8)
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .id(text)
            }
            Spacer(minLength: 0)
        }
        .animation(Theme.spring, value: text)
        .allowsHitTesting(false)
    }
}
