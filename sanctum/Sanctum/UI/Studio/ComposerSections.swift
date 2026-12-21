// The composer's sections: source photo, mode switcher, provider & model, options, progress, errors.

import SwiftUI

// MARK: Source photo

struct ComposerSourceSection: View {
    @Bindable var model: StudioComposerModel
    let onChoose: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            StudioSectionHeader(title: "Source photo", trailing: model.sourceImage == nil ? nil : "Used for Edit and Video")
            if let image = model.sourceImage {
                ZStack(alignment: .bottomTrailing) {
                    Color.black
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFit()
                        .accessibilityLabel("Source photo")
                    HStack(spacing: 8) {
                        GlassIconButton(systemName: "photo.on.rectangle", label: "Choose another photo", action: onChoose)
                        GlassIconButton(systemName: "xmark", label: "Remove source photo") { model.clearSource() }
                    }
                    .padding(10)
                }
                .frame(height: 230)
                .clipShape(RoundedRectangle(cornerRadius: Theme.corner, style: .continuous))
                .overlay {
                    RoundedRectangle(cornerRadius: Theme.corner, style: .continuous).strokeBorder(Theme.hairline)
                }
            } else {
                Button(action: onChoose) {
                    HStack(spacing: 14) {
                        Image(systemName: model.isLoadingSource ? "hourglass" : "photo.badge.plus")
                            .font(.system(size: 22, weight: .medium))
                            .foregroundStyle(Theme.accent)
                            .frame(width: 48, height: 48)
                            .background(Circle().fill(Theme.accent.opacity(0.14)))
                        VStack(alignment: .leading, spacing: 3) {
                            Text("Choose a photo from your vault")
                                .font(SanctumFont.body(16, weight: .semibold))
                                .foregroundStyle(Theme.textPrimary)
                            Text(model.mode == .video ? "Animate a photo, or describe a scene without one." : "Edit needs a photo to start from.")
                                .font(SanctumFont.body(13))
                                .foregroundStyle(Theme.textSecondary)
                        }
                        Spacer(minLength: 0)
                        Image(systemName: "chevron.right").foregroundStyle(Theme.textTertiary)
                    }
                    .padding(14)
                    .sanctumCard()
                }
                .buttonStyle(.plain)
                .disabled(model.isLoadingSource)
            }
        }
    }
}

// MARK: Mode switcher

struct ComposerModePicker: View {
    @Bindable var model: StudioComposerModel
    @Namespace private var selection

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 4) {
                ForEach(model.availableModes) { mode in
                    let isSelected = model.mode == mode
                    Button {
                        withAnimation(Theme.snappy) { model.select(mode: mode) }
                    } label: {
                        HStack(spacing: 6) {
                            Image(systemName: mode.symbol).font(.system(size: 13, weight: .semibold))
                            Text(mode.title).font(SanctumFont.body(15, weight: .semibold))
                        }
                        .padding(.horizontal, 14)
                        .frame(minHeight: 40)
                        .foregroundStyle(isSelected ? Color.black : Theme.textSecondary)
                        .background {
                            if isSelected {
                                Capsule().fill(Theme.accent).matchedGeometryEffect(id: "mode", in: selection)
                            }
                        }
                        .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(isSelected ? .isSelected : [])
                }
            }
            .padding(4)
            .background(Capsule().fill(Theme.surface))
            .overlay(Capsule().strokeBorder(Theme.hairline))
        }
        .scrollIndicators(.hidden)
    }
}

// MARK: Provider and model

struct ComposerProviderSection: View {
    @Bindable var model: StudioComposerModel
    let onOpenSettings: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            StudioSectionHeader(title: "Make with")
            Menu {
                ForEach(model.providersForMode, id: \.id) { provider in
                    Section(provider.displayName) {
                        ForEach(provider.models.filter { !$0.capabilities.isDisjoint(with: model.mode.capabilities) }) { option in
                            Button {
                                model.select(providerID: provider.id, modelID: option.id)
                            } label: {
                                if provider.id == model.providerID && option.id == model.currentModel?.id {
                                    Label(option.displayName, systemImage: "checkmark")
                                } else {
                                    Text(option.displayName)
                                }
                            }
                        }
                    }
                }
            } label: {
                providerLabel
            }
            .accessibilityIdentifier(AXID.studioProviderPicker)
            .accessibilityLabel("Provider and model")
            .accessibilityValue("\(model.currentProvider?.displayName ?? "None"), \(model.currentModel?.displayName ?? "")")

            if model.currentProvider != nil && !model.isProviderReady {
                HStack(spacing: 8) {
                    Image(systemName: "key.fill").foregroundStyle(Theme.cloud)
                    Text(readinessText)
                        .font(SanctumFont.body(13))
                        .foregroundStyle(Theme.textSecondary)
                    Spacer()
                    Button(addTitle, action: onOpenSettings)
                        .font(SanctumFont.body(14, weight: .semibold))
                        .foregroundStyle(Theme.accent)
                        .frame(minHeight: 44)
                }
            }

            if let warning = model.privacyWarning {
                HStack(alignment: .top, spacing: 8) {
                    Image(systemName: "exclamationmark.shield.fill")
                        .foregroundStyle(model.currentProvider?.locality == .cloud ? Theme.cloud : Theme.yourComputer)
                    Text(warning)
                        .font(SanctumFont.body(13, weight: .medium))
                        .foregroundStyle(Theme.textPrimary)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }

    private var providerLabel: some View {
        HStack(spacing: 12) {
            Image(systemName: model.currentProvider?.symbol ?? "sparkles")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(Theme.accent)
                .frame(width: 40, height: 40)
                .background(Circle().fill(Theme.accent.opacity(0.14)))
            VStack(alignment: .leading, spacing: 2) {
                Text(model.currentProvider?.displayName ?? "Choose a provider")
                    .font(SanctumFont.body(16, weight: .semibold))
                    .foregroundStyle(Theme.textPrimary)
                Text(model.currentModel?.displayName ?? "No model for this mode")
                    .font(SanctumFont.body(13))
                    .foregroundStyle(Theme.textSecondary)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            if let locality = model.currentProvider?.locality {
                LocalityBadge(locality: locality)
            }
            Image(systemName: "chevron.up.chevron.down")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(Theme.textTertiary)
        }
        .padding(12)
        .sanctumCard()
        .contentShape(Rectangle())
    }

    private var readinessText: String {
        guard let provider = model.currentProvider else { return "" }
        if provider.requiresAPIKey { return "\(provider.displayName) needs your API key." }
        if provider.locality == .yourComputer { return "Add your Mac's address to use \(provider.displayName)." }
        return "\(provider.displayName) isn't available right now."
    }

    private var addTitle: String {
        model.currentProvider?.requiresAPIKey == true ? "Add key" : "Set up"
    }
}

// MARK: Options

struct ComposerOptionsSection: View {
    @Bindable var model: StudioComposerModel
    @State private var showsAdvanced = false

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            if model.supportsAspect {
                optionRow("Shape") {
                    ForEach(StudioAspect.allCases, id: \.self) { aspect in
                        StudioChip(title: aspect.rawValue, systemImage: symbol(for: aspect), isSelected: model.aspect == aspect) {
                            model.aspect = aspect
                        }
                    }
                }
            }

            if model.supportsCount {
                optionRow("How many") {
                    ForEach(1...4, id: \.self) { number in
                        StudioChip(title: "\(number)", isSelected: model.count == number) { model.count = number }
                    }
                }
            }

            if model.supportsStrength {
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        StudioSectionHeader(title: "Strength")
                        Text("\(Int((model.strength * 100).rounded()))%")
                            .font(SanctumFont.mono(13))
                            .foregroundStyle(Theme.accent)
                    }
                    Slider(value: $model.strength, in: 0.1...1, step: 0.05)
                        .tint(Theme.accent)
                        .accessibilityLabel("Strength")
                        .accessibilityValue("\(Int((model.strength * 100).rounded())) percent")
                    Text("Lower keeps more of your photo; higher lets the model reimagine it.")
                        .font(SanctumFont.body(12))
                        .foregroundStyle(Theme.textTertiary)
                }
            }

            switch model.mode {
            case .video:
                optionRow("Length") {
                    ForEach([4.0, 6.0, 8.0, 10.0], id: \.self) { seconds in
                        StudioChip(title: "\(Int(seconds)) s", isSelected: model.videoSeconds == seconds) {
                            model.videoSeconds = seconds
                        }
                    }
                }
            case .music:
                durationSlider(title: "Length", value: $model.musicSeconds, range: 10...180, step: 5)
            case .sound:
                durationSlider(title: "Length", value: $model.soundSeconds, range: 1...22, step: 1)
            case .voice:
                voicePicker
            case .image, .edit:
                EmptyView()
            }

            if model.supportsSeed || model.supportsNegativePrompt {
                DisclosureGroup(isExpanded: $showsAdvanced) {
                    VStack(alignment: .leading, spacing: 12) {
                        if model.supportsNegativePrompt {
                            TextField("Avoid… (blurry, text, watermark)", text: $model.negativePrompt, axis: .vertical)
                                .lineLimit(1...3)
                                .font(SanctumFont.body(15))
                                .padding(12)
                                .sanctumCard(cornerRadius: Theme.cornerSmall)
                                .accessibilityLabel("Negative prompt")
                        }
                        if model.supportsSeed {
                            HStack(spacing: 10) {
                                TextField("Seed (random)", text: $model.seedText)
                                    .keyboardType(.numberPad)
                                    .font(SanctumFont.mono(15))
                                    .padding(12)
                                    .sanctumCard(cornerRadius: Theme.cornerSmall)
                                    .onChange(of: model.seedText) { _, newValue in
                                        let digits = newValue.filter(\.isNumber)
                                        if digits != newValue { model.seedText = digits }
                                    }
                                    .accessibilityLabel("Seed")
                                Button {
                                    model.randomizeSeed()
                                } label: {
                                    Image(systemName: "dice").frame(width: 44, height: 44)
                                }
                                .buttonStyle(SanctumButtonStyle(kind: .secondary))
                                .accessibilityLabel("Random seed")
                                if !model.seedText.isEmpty {
                                    Button {
                                        model.seedText = ""
                                    } label: {
                                        Image(systemName: "xmark").frame(width: 44, height: 44)
                                    }
                                    .buttonStyle(SanctumButtonStyle(kind: .plain))
                                    .accessibilityLabel("Clear seed")
                                }
                            }
                            Text("The same seed and prompt give the same picture on most models.")
                                .font(SanctumFont.body(12))
                                .foregroundStyle(Theme.textTertiary)
                        }
                    }
                    .padding(.top, 10)
                } label: {
                    Text("Advanced")
                        .font(SanctumFont.body(15, weight: .semibold))
                        .foregroundStyle(Theme.textSecondary)
                }
                .tint(Theme.textSecondary)
            }
        }
    }

    private func optionRow<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            StudioSectionHeader(title: title)
            ScrollView(.horizontal) {
                HStack(spacing: 8) { content() }
            }
            .scrollIndicators(.hidden)
        }
    }

    private func durationSlider(title: String, value: Binding<Double>, range: ClosedRange<Double>, step: Double) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                StudioSectionHeader(title: title)
                Text(Format.duration(value.wrappedValue))
                    .font(SanctumFont.mono(13))
                    .foregroundStyle(Theme.accent)
            }
            Slider(value: value, in: range, step: step)
                .tint(Theme.accent)
                .accessibilityLabel(title)
                .accessibilityValue("\(Int(value.wrappedValue)) seconds")
        }
    }

    @ViewBuilder
    private var voicePicker: some View {
        VStack(alignment: .leading, spacing: 8) {
            StudioSectionHeader(title: "Voice")
            if model.isLoadingVoices {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("Loading voices…").font(SanctumFont.body(14)).foregroundStyle(Theme.textSecondary)
                }
            } else if model.voices.isEmpty {
                Text(model.isProviderReady ? "This provider uses its default voice." : "Voices appear once the provider is set up.")
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.textSecondary)
            } else {
                Menu {
                    ForEach(model.voices) { voice in
                        Button {
                            model.voiceID = voice.id
                            Haptics.tap()
                        } label: {
                            if voice.id == model.voiceID {
                                Label("\(voice.name) — \(voice.detail)", systemImage: "checkmark")
                            } else {
                                Text("\(voice.name) — \(voice.detail)")
                            }
                        }
                    }
                } label: {
                    HStack {
                        Image(systemName: "person.wave.2").foregroundStyle(Theme.accent)
                        let current = model.voices.first { $0.id == model.voiceID }
                        Text(current?.name ?? "Choose a voice")
                            .font(SanctumFont.body(16, weight: .semibold))
                            .foregroundStyle(Theme.textPrimary)
                        if let detail = current?.detail, !detail.isEmpty {
                            Text(detail).font(SanctumFont.body(13)).foregroundStyle(Theme.textSecondary).lineLimit(1)
                        }
                        Spacer()
                        Image(systemName: "chevron.up.chevron.down")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(Theme.textTertiary)
                    }
                    .padding(12)
                    .sanctumCard(cornerRadius: Theme.cornerSmall)
                }
                .accessibilityLabel("Voice")
            }
        }
    }

    private func symbol(for aspect: StudioAspect) -> String {
        switch aspect {
        case .square: return "square"
        case .portrait: return "rectangle.portrait"
        case .landscape: return "rectangle"
        case .tall: return "iphone"
        case .wide: return "rectangle.ratio.16.to.9"
        }
    }
}

// MARK: Progress and errors

struct ComposerProgressCard: View {
    @Bindable var model: StudioComposerModel

    var body: some View {
        ZStack {
            StudioShimmer()
            VStack(spacing: 12) {
                Image(systemName: "sparkles")
                    .font(.system(size: 26, weight: .light))
                    .foregroundStyle(Theme.accent)
                    .symbolEffect(.pulse, options: .repeating)
                Text(model.statusText.isEmpty ? "Working…" : model.statusText)
                    .font(SanctumFont.body(15, weight: .medium))
                    .foregroundStyle(Theme.textPrimary)
                    .multilineTextAlignment(.center)
                    .contentTransition(.opacity)
                if model.progressFraction >= 0 {
                    ProgressView(value: min(max(model.progressFraction, 0), 1))
                        .tint(Theme.accent)
                        .padding(.horizontal, 40)
                }
                Button("Cancel") { model.cancel() }
                    .font(SanctumFont.body(15, weight: .semibold))
                    .foregroundStyle(Theme.textSecondary)
                    .frame(minHeight: 44)
            }
            .padding(20)
        }
        .frame(height: 200)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Generating")
    }
}

struct ComposerErrorCard: View {
    let text: String
    let opensSettings: Bool
    let onOpenSettings: () -> Void
    let onDismiss: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Theme.danger)
                Text(text)
                    .font(SanctumFont.body(15))
                    .foregroundStyle(Theme.textPrimary)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                Button(action: onDismiss) {
                    Image(systemName: "xmark").font(.system(size: 12, weight: .bold)).frame(width: 44, height: 44)
                }
                .foregroundStyle(Theme.textSecondary)
                .accessibilityLabel("Dismiss")
            }
            if opensSettings {
                Button(action: onOpenSettings) {
                    Label("Open Studio settings", systemImage: "gearshape")
                }
                .buttonStyle(SanctumButtonStyle(kind: .secondary))
            }
        }
        .padding(16)
        .background {
            RoundedRectangle(cornerRadius: Theme.corner, style: .continuous).fill(Theme.danger.opacity(0.1))
        }
        .overlay {
            RoundedRectangle(cornerRadius: Theme.corner, style: .continuous).strokeBorder(Theme.danger.opacity(0.35))
        }
    }
}
