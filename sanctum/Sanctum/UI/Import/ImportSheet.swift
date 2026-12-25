import SwiftUI
import PhotosUI
import UniformTypeIdentifiers

/// Entry point for `AppSheet.importer`: picker → progress → summary (+ delete-originals step).
struct ImportSheet: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            if let importer = app.importer, let store = app.store {
                ImportFlowView(
                    importer: importer,
                    store: store,
                    onClose: close,
                    onOpenCamera: { app.sheet = .camera }
                )
            } else {
                ImportUnavailableView(onClose: close)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(AXID.importSheet)
        .preferredColorScheme(.dark)
        .onDisappear(perform: resetFinishedImport)
    }

    private func close() {
        resetFinishedImport()
        app.sheet = nil
    }

    /// A finished import's summary is only shown once; a running import keeps going in the background.
    private func resetFinishedImport() {
        guard let importer = app.importer else { return }
        switch importer.phase {
        case .finished, .failed: importer.reset()
        case .idle, .preparing, .importing: break
        }
    }
}

private struct ImportFlowView: View {
    let importer: ImportCoordinator
    let store: VaultStore
    let onClose: () -> Void
    let onOpenCamera: () -> Void

    @Environment(AppModel.self) private var app
    @State private var showsFileImporter = false

    private enum Stage {
        case picking, progress, summary
    }

    private var stage: Stage {
        switch importer.phase {
        case .idle: return .picking
        case .preparing, .importing: return .progress
        case .finished, .failed: return .summary
        }
    }

    var body: some View {
        content
            .animation(Theme.spring, value: stage)
            .fileImporter(
                isPresented: $showsFileImporter,
                allowedContentTypes: [.image, .movie, .audio],
                allowsMultipleSelection: true,
                onCompletion: handleFiles
            )
            .onChange(of: importer.phase) { _, phase in
                react(to: phase)
            }
    }

    @ViewBuilder
    private var content: some View {
        switch stage {
        case .picking:
            pickerStage
                .transition(.opacity)
        case .progress:
            ImportProgressView(importer: importer)
                .transition(.opacity.combined(with: .scale(scale: 0.98)))
        case .summary:
            ImportSummaryView(
                importer: importer,
                store: store,
                onDone: onClose,
                onImportMore: { importer.reset() }
            )
            .transition(.opacity.combined(with: .move(edge: .bottom)))
        }
    }

    private var pickerStage: some View {
        ImportLibraryPicker { results in
            if results.isEmpty {
                onClose()
            } else {
                Haptics.tap()
                Task { await importer.importFromPhotos(results) }
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            InboxProblemsBanner(store: store)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            sourceBar
        }
    }

    private var sourceBar: some View {
        VStack(spacing: 10) {
            HStack(spacing: 12) {
                Button {
                    Haptics.tap()
                    showsFileImporter = true
                } label: {
                    Label("From Files", systemImage: "folder")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(SanctumButtonStyle(kind: .secondary))

                Button {
                    Haptics.tap()
                    onOpenCamera()
                } label: {
                    Label("Private Camera", systemImage: "camera")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(SanctumButtonStyle(kind: .secondary))
            }
            Text("Encrypted on this iPhone. Nothing is uploaded.")
                .font(SanctumFont.body(13))
                .foregroundStyle(Theme.textTertiary)
        }
        .padding(.horizontal, Theme.gutter)
        .padding(.top, 12)
        .padding(.bottom, 8)
        .frame(maxWidth: .infinity)
        .background(Theme.background.ignoresSafeArea(edges: .bottom))
    }

    private func handleFiles(_ result: Result<[URL], Error>) {
        switch result {
        case .success(let urls):
            guard !urls.isEmpty else { return }
            Haptics.tap()
            Task { await importer.importFiles(urls) }
        case .failure:
            Haptics.error()
            app.showToast("Those files couldn't be opened")
        }
    }

    private func react(to phase: ImportPhase) {
        switch phase {
        case .finished:
            Haptics.success()
            let count = importer.report.imported.count
            app.showToast("\(count) \(count == 1 ? "item" : "items") secured")
        case .failed:
            Haptics.error()
        case .idle, .preparing, .importing:
            break
        }
    }
}

private struct ImportUnavailableView: View {
    let onClose: () -> Void

    var body: some View {
        VStack(spacing: 16) {
            Spacer()
            Image(systemName: "lock.fill")
                .font(.system(size: 36, weight: .light))
                .foregroundStyle(Theme.accent)
            Text("Unlock Sanctum to import")
                .font(SanctumFont.title(22))
                .foregroundStyle(Theme.textPrimary)
            Spacer()
            Button(action: onClose) {
                Text("Close").frame(maxWidth: .infinity)
            }
            .buttonStyle(SanctumButtonStyle(kind: .secondary))
        }
        .padding(Theme.gutter)
    }
}
