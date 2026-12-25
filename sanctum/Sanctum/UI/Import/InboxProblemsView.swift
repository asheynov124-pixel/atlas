import SwiftUI

/// Shown above the picker while shared items or Mac results are waiting that this vault couldn't open. Stays until
/// each one opens or the owner removes it. Takes no space when there are none.
struct InboxProblemsBanner: View {
    let store: VaultStore

    @State private var problems: [InboxProblem] = []
    @State private var showsList = false

    var body: some View {
        VStack(spacing: 0) {
            if !problems.isEmpty {
                Button {
                    Haptics.tap()
                    showsList = true
                } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "exclamationmark.triangle")
                            .foregroundStyle(Theme.danger)
                            .accessibilityHidden(true)
                        Text(problems.count == 1
                            ? "1 item that arrived couldn't be opened"
                            : "\(problems.count) items that arrived couldn't be opened")
                            .font(SanctumFont.body(15, weight: .medium))
                            .foregroundStyle(Theme.textPrimary)
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 8)
                        Image(systemName: "chevron.right")
                            .foregroundStyle(Theme.textTertiary)
                            .accessibilityHidden(true)
                    }
                    .padding(.horizontal, Theme.gutter)
                    .frame(maxWidth: .infinity, minHeight: 52)
                    .background(Theme.surface)
                }
                .buttonStyle(.plain)
            }
        }
        .task { await load() }
        .sheet(isPresented: $showsList) {
            InboxProblemsView(store: store, problems: $problems)
        }
    }

    /// The import that runs after an unlock may still be going.
    private func load() async {
        while InboxImporter.isRunning {
            do {
                try await Task.sleep(nanoseconds: 500_000_000)
            } catch {
                return
            }
        }
        problems = InboxImporter.report(for: store).problems
    }
}

/// The items one by one: why each couldn't be opened, a copy to save elsewhere, and a way to remove it.
private struct InboxProblemsView: View {
    let store: VaultStore
    @Binding var problems: [InboxProblem]

    @Environment(\.dismiss) private var dismiss
    @State private var removing: InboxProblem? = nil
    @State private var confirmsRemoval = false
    @State private var isPreparing = false
    @State private var errorText: String? = nil

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Not in your vault")
                    .font(SanctumFont.title(22))
                    .foregroundStyle(Theme.textPrimary)
                if let errorText {
                    Text(errorText)
                        .font(SanctumFont.body(15))
                        .foregroundStyle(Theme.danger)
                        .fixedSize(horizontal: false, vertical: true)
                }
                ForEach(problems) { problem in
                    card(for: problem)
                }
                Button {
                    dismiss()
                } label: {
                    Text("Done").frame(maxWidth: .infinity)
                }
                .buttonStyle(SanctumButtonStyle(kind: .primary))
            }
            .padding(Theme.gutter)
        }
        .sanctumBackground()
        .preferredColorScheme(.dark)
        .confirmationDialog("Remove this item?", isPresented: $confirmsRemoval, titleVisibility: .visible) {
            Button("Remove", role: .destructive) { Task { await remove() } }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Its encrypted copy is deleted. This can't be undone.")
        }
    }

    private func card(for problem: InboxProblem) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(problem.title)
                .font(SanctumFont.body(16, weight: .semibold))
                .foregroundStyle(Theme.textPrimary)
            Text(problem.explanation)
                .font(SanctumFont.body(15))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
            if problem.canSaveCopy {
                Button {
                    Haptics.tap()
                    Task { await saveCopy(of: problem) }
                } label: {
                    Text("Save a Copy").frame(maxWidth: .infinity)
                }
                .buttonStyle(SanctumButtonStyle(kind: .secondary))
                .disabled(isPreparing)
            }
            Button {
                Haptics.tap()
                removing = problem
                confirmsRemoval = true
            } label: {
                Text("Remove").frame(maxWidth: .infinity)
            }
            .buttonStyle(SanctumButtonStyle(kind: .plain))
            .disabled(isPreparing)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Theme.gutter)
        .sanctumCard()
    }

    private func saveCopy(of problem: InboxProblem) async {
        isPreparing = true
        defer { isPreparing = false }
        errorText = nil
        do {
            let copy = try await InboxImporter.plaintextCopy(of: problem, store: store)
            LibrarySharePresenter.present([copy], from: store)
        } catch {
            Haptics.error()
            errorText = "That copy couldn't be prepared. Try again."
        }
    }

    private func remove() async {
        guard let problem = removing else { return }
        removing = nil
        isPreparing = true
        defer { isPreparing = false }
        errorText = nil
        do {
            try await InboxImporter.discard(problem, store: store)
            problems = InboxImporter.report(for: store).problems
            if problems.isEmpty { dismiss() }
        } catch {
            Haptics.error()
            errorText = "That item couldn't be removed. Try again."
        }
    }
}
