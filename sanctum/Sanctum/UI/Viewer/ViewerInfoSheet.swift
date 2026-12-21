import SwiftUI

/// Info sheet: caption, dimensions, size, dates, source, generation prompt with "Re-run in Studio",
/// on-device Vision tags, albums and location.
struct ViewerInfoSheet: View {
    let itemID: UUID
    let onRerunInStudio: () -> Void
    let onSearchTag: (String) -> Void

    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var caption = ""
    @State private var loadedCaptionFor: UUID?
    @FocusState private var isCaptionFocused: Bool

    var body: some View {
        NavigationStack {
            Group {
                if let store = app.store, let item = store.item(id: itemID) {
                    content(item: item, store: store)
                } else {
                    ContentUnavailableView("Item unavailable", systemImage: "photo")
                }
            }
            .navigationTitle("Info")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") {
                        saveCaption()
                        dismiss()
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(Theme.surface)
        .onDisappear { saveCaption() }
    }

    // MARK: Content

    private func content(item: MediaItem, store: VaultStore) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(item.createdAt.formatted(date: .complete, time: .omitted))
                        .font(SanctumFont.title(20))
                        .foregroundStyle(Theme.textPrimary)
                    Text("\(item.createdAt.formatted(date: .omitted, time: .shortened)) · \(MediaDescriptions.kindName(item.kind))")
                        .font(SanctumFont.body(14))
                        .foregroundStyle(Theme.textSecondary)
                }

                TextField("Add a caption", text: $caption, axis: .vertical)
                    .font(SanctumFont.body(16))
                    .foregroundStyle(Theme.textPrimary)
                    .lineLimit(1...5)
                    .focused($isCaptionFocused)
                    .submitLabel(.done)
                    .onSubmit { saveCaption() }
                    .padding(14)
                    .sanctumCard(cornerRadius: Theme.cornerSmall)

                detailsCard(item: item, store: store)

                if let generation = item.generation {
                    studioCard(generation)
                }

                tagsSection(item)

                // Look-alikes found on this iPhone; tapping one opens it in the library viewer.
                SimilarStrip(itemID: item.id) { id in
                    dismiss()
                    CleanupNavigation.open(id, app: app)
                }
            }
            .padding(Theme.gutter)
        }
        .scrollDismissesKeyboard(.interactively)
        .onAppear {
            if loadedCaptionFor != item.id {
                caption = item.caption ?? ""
                loadedCaptionFor = item.id
            }
        }
    }

    private func detailsCard(item: MediaItem, store: VaultStore) -> some View {
        VStack(spacing: 0) {
            infoRow("Dimensions", dimensions(item))
            infoRow("Size", Format.bytes(item.byteSize))
            if let duration = item.duration, item.kind != .photo {
                infoRow("Duration", Format.duration(duration))
            }
            infoRow("Source", MediaDescriptions.sourceName(item.source))
            if let filename = item.originalFilename, !filename.isEmpty {
                infoRow("File", filename)
            }
            infoRow("Added", item.importedAt.formatted(date: .abbreviated, time: .shortened))
            let albumNames = store.albums.filter { item.albumIDs.contains($0.id) }.map(\.name)
            if !albumNames.isEmpty {
                infoRow("Albums", albumNames.joined(separator: ", "))
            }
            if let location = item.location {
                infoRow("Location", coordinates(location))
            }
            infoRow("Protection", "Encrypted on this iPhone", isLast: true)
        }
        .sanctumCard(cornerRadius: Theme.cornerSmall)
    }

    private func studioCard(_ generation: GenerationMeta) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Label("Made in Studio", systemImage: "sparkles")
                .font(SanctumFont.eyebrow())
                .textCase(.uppercase)
                .foregroundStyle(Theme.accent)
            Text(generation.prompt)
                .font(SanctumFont.body(16))
                .foregroundStyle(Theme.textPrimary)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
            if let negative = generation.negativePrompt, !negative.isEmpty {
                Text("Avoid: \(negative)")
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.textSecondary)
            }
            Text(generationDetails(generation))
                .font(SanctumFont.mono(12))
                .foregroundStyle(Theme.textTertiary)
            Button {
                saveCaption()
                onRerunInStudio()
            } label: {
                Label("Re-run in Studio", systemImage: "arrow.triangle.2.circlepath").frame(maxWidth: .infinity)
            }
            .buttonStyle(SanctumButtonStyle(kind: .primary))
        }
        .padding(16)
        .sanctumCard(cornerRadius: Theme.cornerSmall)
    }

    @ViewBuilder
    private func tagsSection(_ item: MediaItem) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("On-device tags")
                .font(SanctumFont.eyebrow())
                .textCase(.uppercase)
                .foregroundStyle(Theme.textTertiary)
            let tags = displayTags(item)
            if tags.isEmpty {
                Text(item.isSearchIndexed ? "Nothing recognised in this item." : "Not indexed yet. Sanctum analyses items on this iPhone in the background.")
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.textSecondary)
            } else {
                TagChipFlowLayout {
                    ForEach(tags, id: \.self) { tag in
                        TagChip(title: tag) {
                            saveCaption()
                            onSearchTag(tag)
                        }
                    }
                }
            }
        }
    }

    private func infoRow(_ title: String, _ value: String, isLast: Bool = false) -> some View {
        VStack(spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(title)
                    .font(SanctumFont.body(15))
                    .foregroundStyle(Theme.textSecondary)
                Spacer(minLength: 12)
                Text(value)
                    .font(SanctumFont.body(15, weight: .medium))
                    .foregroundStyle(Theme.textPrimary)
                    .multilineTextAlignment(.trailing)
                    .textSelection(.enabled)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            if !isLast {
                Rectangle().fill(Theme.hairline).frame(height: 1).padding(.leading, 16)
            }
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: Formatting

    private func dimensions(_ item: MediaItem) -> String {
        guard item.pixelWidth > 0, item.pixelHeight > 0 else { return "—" }
        let megapixels = Double(item.pixelWidth * item.pixelHeight) / 1_000_000
        let mp = megapixels.formatted(.number.precision(.fractionLength(1)))
        return "\(item.pixelWidth) × \(item.pixelHeight) · \(mp) MP"
    }

    private func coordinates(_ point: GeoPoint) -> String {
        let latitude = abs(point.latitude).formatted(.number.precision(.fractionLength(4)))
        let longitude = abs(point.longitude).formatted(.number.precision(.fractionLength(4)))
        return "\(latitude)° \(point.latitude >= 0 ? "N" : "S"), \(longitude)° \(point.longitude >= 0 ? "E" : "W")"
    }

    private func generationDetails(_ generation: GenerationMeta) -> String {
        var parts = [generation.model, generation.providerID]
        if let seed = generation.seed { parts.append("seed \(seed)") }
        return parts.filter { !$0.isEmpty }.joined(separator: " · ")
    }

    private func displayTags(_ item: MediaItem) -> [String] {
        var seen = Set<String>()
        return item.searchTokens.filter { token in
            token.count > 1 && seen.insert(token).inserted
        }
        .prefix(40)
        .map { $0 }
    }

    private func saveCaption() {
        guard let store = app.store, var item = store.item(id: itemID) else { return }
        let trimmed = caption.trimmingCharacters(in: .whitespacesAndNewlines)
        let newValue: String? = trimmed.isEmpty ? nil : trimmed
        guard loadedCaptionFor == itemID, item.caption != newValue else { return }
        item.caption = newValue
        store.update(item)
    }
}
