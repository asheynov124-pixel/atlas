import SwiftUI

/// "214 items secured · 3.2 GB", then the delete-originals step (per `settings.deleteOriginals`),
/// the "empty Recently Deleted" tip, and any failures.
struct ImportSummaryView: View {
    let importer: ImportCoordinator
    let store: VaultStore
    let onDone: () -> Void
    let onImportMore: () -> Void

    @Environment(\.openURL) private var openURL
    @State private var deletion: DeletionState = .notStarted
    @State private var alwaysDoThis = false
    @State private var showsFailures = false
    @State private var showsKeptInPhotos = false

    private enum DeletionState: Equatable {
        case notStarted
        case notNeeded
        case asking
        case deleting
        case deleted(Int)
        case kept
        case failed(String)
    }

    private var report: ImportReport { importer.report }
    private var importedCount: Int { report.imported.count }

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                headerCard
                deletionSection
                keptInPhotosSection
                failuresSection
            }
            .padding(Theme.gutter)
            .animation(Theme.spring, value: deletion)
        }
        .scrollIndicators(.hidden)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            actions
        }
        .sanctumBackground()
        .task { await startDeletionStep() }
    }

    // MARK: Header

    private var headerCard: some View {
        VStack(spacing: 10) {
            Image(systemName: importedCount > 0 ? "lock.fill" : "exclamationmark.lock")
                .font(.system(size: 32, weight: .light))
                .foregroundStyle(importedCount > 0 ? Theme.accent : Theme.danger)
                .padding(.bottom, 4)
            if importedCount > 0 {
                Text("\(importedCount)")
                    .font(SanctumFont.display(64).monospacedDigit())
                    .foregroundStyle(Theme.textPrimary)
                Text("\(importedCount == 1 ? "item" : "items") secured · \(Format.bytes(report.bytes))")
                    .font(SanctumFont.body(17, weight: .medium))
                    .foregroundStyle(Theme.textSecondary)
            } else {
                Text(failureHeadline)
                    .font(SanctumFont.display(28))
                    .foregroundStyle(Theme.textPrimary)
                    .multilineTextAlignment(.center)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 32)
        .padding(.horizontal, Theme.gutter)
        .sanctumCard()
        .accessibilityElement(children: .combine)
    }

    private var failureHeadline: String {
        if case .failed(let message) = importer.phase { return message }
        return "Nothing was imported"
    }

    // MARK: Delete originals

    @ViewBuilder
    private var deletionSection: some View {
        switch deletion {
        case .notStarted, .notNeeded:
            EmptyView()
        case .asking:
            DeleteOriginalsPromptCard(
                count: report.deletableAssetIdentifiers.count,
                alwaysDoThis: $alwaysDoThis,
                onDelete: confirmDelete,
                onKeep: keepOriginals
            )
            .transition(.opacity.combined(with: .move(edge: .bottom)))
        case .deleting:
            HStack(spacing: 12) {
                ProgressView().tint(Theme.accent)
                Text("Waiting for Photos…")
                    .font(SanctumFont.body(15))
                    .foregroundStyle(Theme.textSecondary)
                Spacer()
            }
            .padding(Theme.gutter)
            .sanctumCard()
        case .deleted(let count):
            recentlyDeletedTip(count: count)
                .transition(.opacity.combined(with: .move(edge: .bottom)))
        case .kept:
            Label("Originals kept in Photos", systemImage: "photo.on.rectangle")
                .font(SanctumFont.body(15))
                .foregroundStyle(Theme.textSecondary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(Theme.gutter)
                .sanctumCard()
        case .failed(let message):
            VStack(alignment: .leading, spacing: 12) {
                Text(message)
                    .font(SanctumFont.body(15))
                    .foregroundStyle(Theme.danger)
                Button("Try Again") {
                    Task { await deleteOriginals() }
                }
                .buttonStyle(SanctumButtonStyle(kind: .secondary))
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(Theme.gutter)
            .sanctumCard()
        }
    }

    private func recentlyDeletedTip(count: Int) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Label("\(count) \(count == 1 ? "original" : "originals") moved to Recently Deleted", systemImage: "checkmark.circle.fill")
                .font(SanctumFont.body(15, weight: .medium))
                .foregroundStyle(Theme.success)
            Text("Empty Recently Deleted in Photos to finish")
                .font(SanctumFont.title(20))
                .foregroundStyle(Theme.textPrimary)
            Text("Until then, Photos keeps them for 30 days. Open Photos › Albums › Recently Deleted and tap Delete All.")
                .font(SanctumFont.body(15))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
            Button {
                Haptics.tap()
                if let url = URL(string: "photos-redirect://") { openURL(url) }
            } label: {
                Label("Open Photos", systemImage: "arrow.up.forward.app")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(SanctumButtonStyle(kind: .secondary))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Theme.gutter)
        .sanctumCard()
    }

    private func startDeletionStep() async {
        guard deletion == .notStarted else { return }
        guard importer.phase == .finished, !report.deletableAssetIdentifiers.isEmpty else {
            deletion = .notNeeded
            return
        }
        switch store.settings.deleteOriginals {
        case .ask: deletion = .asking
        case .always: await deleteOriginals()
        case .never: deletion = .notNeeded
        }
    }

    private func confirmDelete() {
        Haptics.tap()
        if alwaysDoThis { store.settings.deleteOriginals = .always }
        Task { await deleteOriginals() }
    }

    private func keepOriginals() {
        Haptics.tap()
        if alwaysDoThis { store.settings.deleteOriginals = .never }
        deletion = .kept
    }

    private func deleteOriginals() async {
        deletion = .deleting
        do {
            let count = try await importer.deleteOriginalsFromPhotos()
            if count > 0 {
                Haptics.success()
                deletion = .deleted(count)
            } else {
                deletion = .kept
            }
        } catch {
            Haptics.error()
            deletion = .failed(error.localizedDescription)
        }
    }

    // MARK: Kept in Photos

    /// Items that are safe in the vault but whose Photos original is never offered for deletion: edited photos
    /// (Sanctum stores one version), RAW+JPEG pairs, Live Photos without their motion, bursts (Sanctum stores one
    /// shot), and anything Photos couldn't hand over in full. Deleting those originals would lose data, so they stay in Photos.
    @ViewBuilder
    private var keptInPhotosSection: some View {
        if !report.keptInPhotos.isEmpty {
            DisclosureGroup(isExpanded: $showsKeptInPhotos) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("These are secured in Sanctum, but Sanctum didn't get every part of them, so their originals are never offered for deletion. Nothing is lost.")
                        .font(SanctumFont.body(14))
                        .foregroundStyle(Theme.textSecondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)
                    ForEach(Array(report.keptInPhotos.enumerated()), id: \.offset) { entry in
                        Text(entry.element)
                            .font(SanctumFont.body(14))
                            .foregroundStyle(Theme.textSecondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(.top, 10)
            } label: {
                Label(
                    "\(report.keptInPhotos.count) \(report.keptInPhotos.count == 1 ? "original stays" : "originals stay") in Photos",
                    systemImage: "photo.on.rectangle"
                )
                .font(SanctumFont.body(15, weight: .medium))
                .foregroundStyle(Theme.textPrimary)
            }
            .tint(Theme.textSecondary)
            .padding(Theme.gutter)
            .sanctumCard()
        }
    }

    // MARK: Failures

    @ViewBuilder
    private var failuresSection: some View {
        if !report.failures.isEmpty {
            DisclosureGroup(isExpanded: $showsFailures) {
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(Array(report.failures.enumerated()), id: \.offset) { entry in
                        Text(entry.element)
                            .font(SanctumFont.body(14))
                            .foregroundStyle(Theme.textSecondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(.top, 10)
            } label: {
                Label(
                    "\(report.failures.count) \(report.failures.count == 1 ? "issue" : "issues")",
                    systemImage: "exclamationmark.triangle"
                )
                .font(SanctumFont.body(15, weight: .medium))
                .foregroundStyle(Theme.textPrimary)
            }
            .tint(Theme.textSecondary)
            .padding(Theme.gutter)
            .sanctumCard()
        }
    }

    // MARK: Actions

    private var actions: some View {
        VStack(spacing: 10) {
            Button {
                Haptics.tap()
                onDone()
            } label: {
                Text("Done").frame(maxWidth: .infinity)
            }
            .buttonStyle(SanctumButtonStyle(kind: .primary))
            .disabled(deletion == .deleting)

            Button {
                Haptics.tap()
                onImportMore()
            } label: {
                Text("Import More").frame(maxWidth: .infinity)
            }
            .buttonStyle(SanctumButtonStyle(kind: .plain))
            .disabled(deletion == .deleting)
        }
        .padding(.horizontal, Theme.gutter)
        .padding(.top, 12)
        .padding(.bottom, 8)
        .background(Theme.background.opacity(0.92))
    }
}

/// "Remove 214 originals from Photos?" with Delete / Keep and "Always do this".
private struct DeleteOriginalsPromptCard: View {
    let count: Int
    @Binding var alwaysDoThis: Bool
    let onDelete: () -> Void
    let onKeep: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Remove \(count) \(count == 1 ? "original" : "originals") from Photos?")
                .font(SanctumFont.title(22))
                .foregroundStyle(Theme.textPrimary)
                .fixedSize(horizontal: false, vertical: true)
            Text("They go to Recently Deleted in Photos, where they stay for 30 days. Sanctum keeps the encrypted copy.")
                .font(SanctumFont.body(15))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
            Toggle("Always do this", isOn: $alwaysDoThis)
                .font(SanctumFont.body(15))
                .foregroundStyle(Theme.textPrimary)
                .tint(Theme.accent)
            Button(role: .destructive, action: onDelete) {
                Text("Delete from Photos").frame(maxWidth: .infinity)
            }
            .buttonStyle(SanctumButtonStyle(kind: .destructive))
            Button(action: onKeep) {
                Text("Keep in Photos").frame(maxWidth: .infinity)
            }
            .buttonStyle(SanctumButtonStyle(kind: .secondary))
        }
        .padding(Theme.gutter)
        .sanctumCard()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(AXID.deleteOriginalsPrompt)
    }
}
