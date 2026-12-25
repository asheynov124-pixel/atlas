// Apple Image Playground (iOS 18.1+, Apple Intelligence devices). Generates on device; results go straight
// into the vault as Studio creations.

import SwiftUI
import ImagePlayground
import UniformTypeIdentifiers

@available(iOS 18.1, *)
struct ImagePlaygroundCard: View {
    @Environment(AppModel.self) private var app
    @Environment(\.supportsImagePlayground) private var supportsImagePlayground

    @State private var isPresented = false
    @State private var isSaving = false

    var body: some View {
        if supportsImagePlayground {
            Button {
                Haptics.tap()
                isPresented = true
            } label: {
                HStack(spacing: 14) {
                    ZStack {
                        Circle()
                            .fill(AngularGradient(colors: [.pink, .orange, .yellow, .mint, .cyan, .purple, .pink],
                                                  center: .center))
                            .opacity(0.85)
                        Image(systemName: isSaving ? "hourglass" : "sparkles")
                            .font(.system(size: 20, weight: .semibold))
                            .foregroundStyle(.white)
                    }
                    .frame(width: 52, height: 52)
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Image Playground")
                            .font(SanctumFont.body(17, weight: .semibold))
                            .foregroundStyle(Theme.textPrimary)
                        Text("Apple's on-device image maker")
                            .font(SanctumFont.body(13))
                            .foregroundStyle(Theme.textSecondary)
                        LocalityBadge(locality: .onDevice)
                    }
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right").foregroundStyle(Theme.textTertiary)
                }
                .padding(16)
                .sanctumCard()
            }
            .buttonStyle(.plain)
            .disabled(isSaving)
            .accessibilityLabel("Image Playground, on device")
            .imagePlaygroundSheet(isPresented: $isPresented, concept: "", onCompletion: { url in save(url) })
        }
    }

    private func save(_ url: URL) {
        guard let store = app.store else { return }
        isSaving = true
        Task {
            defer { isSaving = false }
            let uti = UTType(filenameExtension: url.pathExtension)?.identifier ?? UTType.heic.identifier
            let generation = GenerationMeta(providerID: "apple-image-playground",
                                            model: "image-playground",
                                            prompt: "Image Playground",
                                            parameters: ["locality": Locality.onDevice.rawValue])
            let metadata = ImportMetadata(kind: .photo, uti: uti, source: .studio, generation: generation)
            // Image Playground hands back a plaintext temp file; drop it once the vault has its copy.
            defer { try? FileManager.default.removeItem(at: url) }
            do {
                try await store.add(fileAt: url, metadata: metadata)
                guard app.isShowing(store) else { return }
                Haptics.success()
                app.showToast("Saved to Library · encrypted")
            } catch {
                guard app.isShowing(store) else { return }
                Haptics.error()
                app.showToast("Couldn't save the image")
            }
        }
    }
}
