import SwiftUI

/// "128 of 214" with a thin champagne ring and a padlock that clicks shut as each item is sealed.
struct ImportProgressView: View {
    let importer: ImportCoordinator

    @State private var isLocked = true

    private var done: Int {
        if case .importing(let done, _) = importer.phase { return done }
        return 0
    }

    private var total: Int {
        switch importer.phase {
        case .importing(_, let total): return total
        case .preparing(let count): return count
        case .idle, .finished, .failed: return 0
        }
    }

    private var isPreparing: Bool {
        if case .preparing = importer.phase { return true }
        return false
    }

    var body: some View {
        VStack(spacing: 32) {
            Spacer()
            ring
            VStack(spacing: 10) {
                Text("\(done) of \(total)")
                    .font(SanctumFont.display(46).monospacedDigit())
                    .foregroundStyle(Theme.textPrimary)
                    .contentTransition(.numericText())
                    .animation(Theme.snappy, value: done)
                Text(detailLine)
                    .font(SanctumFont.body(15))
                    .foregroundStyle(Theme.textSecondary)
                    .contentTransition(.numericText())
            }
            .accessibilityElement(children: .combine)
            .accessibilityLabel("Securing \(done) of \(total) items")
            Spacer()
            Text("Keep Sanctum open until this finishes.")
                .font(SanctumFont.body(13))
                .foregroundStyle(Theme.textTertiary)
            Button {
                Haptics.warning()
                importer.cancel()
            } label: {
                Text("Stop Import").frame(maxWidth: .infinity)
            }
            .buttonStyle(SanctumButtonStyle(kind: .plain))
        }
        .padding(Theme.gutter)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .sanctumBackground()
        .onChange(of: done) { _, _ in
            clickLock()
        }
    }

    private var detailLine: String {
        if isPreparing { return "Preparing…" }
        return "\(Format.bytes(importer.report.bytes)) encrypted"
    }

    private var ring: some View {
        ZStack {
            Circle()
                .stroke(Theme.hairline, lineWidth: 2)
            Circle()
                .trim(from: 0, to: max(0.004, importer.progress))
                .stroke(Theme.accent, style: StrokeStyle(lineWidth: 2, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .animation(Theme.spring, value: importer.progress)
            Image(systemName: isLocked ? "lock.fill" : "lock.open.fill")
                .font(.system(size: 46, weight: .light))
                .foregroundStyle(Theme.accent)
                .contentTransition(.symbolEffect(.replace))
                .symbolEffect(.pulse, options: .repeating, isActive: isPreparing)
        }
        .frame(width: 220, height: 220)
        .accessibilityHidden(true)
    }

    /// Opens the padlock for a beat, then snaps it shut: one "seal" per finished item.
    private func clickLock() {
        isLocked = false
        Task {
            try? await Task.sleep(for: .milliseconds(180))
            withAnimation(Theme.snappy) { isLocked = true }
        }
    }
}
