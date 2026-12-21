// Bottom glass dock of the editor: the selected tool's controls above the tool tabs.

import SwiftUI

struct EditorDock: View {
    @Bindable var model: EditorModel

    var body: some View {
        VStack(spacing: 14) {
            Group {
                switch model.tool {
                case .adjust: AdjustPanel(model: model)
                case .filters: FiltersPanel(model: model)
                case .crop: CropPanel(model: model)
                case .magic: MagicPanel(model: model)
                }
            }
            .frame(maxWidth: .infinity)
            .transition(.opacity)

            ToolTabs(model: model)
        }
        .padding(.top, 16)
        .padding(.bottom, 10)
        .sanctumGlass(cornerRadius: 30)
        .padding(.horizontal, 10)
        .animation(Theme.snappy, value: model.tool)
    }
}

private struct ToolTabs: View {
    @Bindable var model: EditorModel

    var body: some View {
        HStack(spacing: 0) {
            ForEach(EditorTool.allCases) { tool in
                let isSelected = model.tool == tool
                Button {
                    model.select(tool: tool)
                } label: {
                    VStack(spacing: 4) {
                        Image(systemName: tool.symbol)
                            .font(.system(size: 18, weight: .semibold))
                            .frame(height: 22)
                        Text(tool.title).font(SanctumFont.body(11, weight: .medium))
                    }
                    .foregroundStyle(isSelected ? Theme.accent : Theme.textSecondary)
                    .frame(maxWidth: .infinity, minHeight: 48)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(tool.title)
                .accessibilityAddTraits(isSelected ? .isSelected : [])
            }
        }
        .padding(.horizontal, 8)
    }
}

// MARK: Adjust

private struct AdjustPanel: View {
    @Bindable var model: EditorModel

    var body: some View {
        VStack(spacing: 14) {
            let adjustment = model.selectedAdjustment
            RulerDial(value: Binding(get: { model.value(of: adjustment) },
                                     set: { model.setValue($0, for: adjustment) }),
                      range: adjustment.range,
                      step: 0.02,
                      majorEvery: 5,
                      defaultValue: 0,
                      spacing: 8,
                      title: adjustment.title)
                .padding(.horizontal, 16)
                .id(adjustment)

            ScrollViewReader { proxy in
                ScrollView(.horizontal) {
                    HStack(spacing: 12) {
                        AutoChip(isOn: model.recipe.autoEnhance) {
                            Task { await model.toggleAuto() }
                        }
                        ForEach(EditAdjustment.allCases) { item in
                            AdjustmentChip(adjustment: item,
                                           value: model.value(of: item),
                                           isSelected: item == adjustment) {
                                Haptics.tap()
                                withAnimation(Theme.snappy) { model.selectedAdjustment = item }
                            }
                            .id(item)
                        }
                    }
                    .padding(.horizontal, 16)
                }
                .scrollIndicators(.hidden)
                .onAppear { proxy.scrollTo(adjustment, anchor: .center) }
            }
        }
    }
}

private struct AdjustmentChip: View {
    let adjustment: EditAdjustment
    let value: Double
    let isSelected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                ZStack {
                    Circle()
                        .fill(isSelected ? Theme.accent.opacity(0.16) : Theme.surfaceRaised)
                    Circle()
                        .strokeBorder(Theme.hairline, lineWidth: 1)
                    if value != 0 {
                        Circle()
                            .trim(from: 0, to: CGFloat(min(abs(value), 1)))
                            .stroke(value > 0 ? Theme.accent : Theme.textSecondary,
                                    style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
                            .rotationEffect(.degrees(-90))
                            .scaleEffect(x: value < 0 ? -1 : 1, y: 1)
                            .padding(1.5)
                    }
                    if value != 0 && !isSelected {
                        Text("\(Int((value * 100).rounded()))")
                            .font(SanctumFont.mono(12))
                            .foregroundStyle(Theme.textPrimary)
                    } else {
                        Image(systemName: adjustment.symbol)
                            .font(.system(size: 18, weight: .medium))
                            .foregroundStyle(isSelected ? Theme.accent : Theme.textPrimary)
                    }
                }
                .frame(width: 50, height: 50)
                Text(adjustment.title)
                    .font(SanctumFont.body(10, weight: .medium))
                    .foregroundStyle(isSelected ? Theme.accent : Theme.textTertiary)
                    .lineLimit(1)
            }
            .frame(width: 62)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(adjustment.title)
        .accessibilityValue(value == 0 ? "Off" : "\(Int((value * 100).rounded()))")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

private struct AutoChip: View {
    let isOn: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                ZStack {
                    Circle().fill(isOn ? Theme.accent : Theme.surfaceRaised)
                    Image(systemName: "wand.and.rays")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(isOn ? Color.black : Theme.textPrimary)
                }
                .frame(width: 50, height: 50)
                Text("Auto")
                    .font(SanctumFont.body(10, weight: .medium))
                    .foregroundStyle(isOn ? Theme.accent : Theme.textTertiary)
            }
            .frame(width: 62)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Auto enhance")
        .accessibilityValue(isOn ? "On" : "Off")
    }
}

// MARK: Filters

private struct FiltersPanel: View {
    @Bindable var model: EditorModel

    var body: some View {
        VStack(spacing: 14) {
            if model.recipe.presetID != nil {
                RulerDial(value: Binding(get: { model.recipe.presetIntensity },
                                         set: { model.setPresetIntensity($0) }),
                          range: 0...1,
                          step: 0.02,
                          majorEvery: 5,
                          defaultValue: 1,
                          spacing: 8,
                          title: "Intensity",
                          format: { "\(Int(($0 * 100).rounded()))%" })
                    .padding(.horizontal, 16)
            } else {
                Text("Choose a look")
                    .font(SanctumFont.body(13))
                    .foregroundStyle(Theme.textSecondary)
                    .frame(height: 64)
            }

            ScrollView(.horizontal) {
                HStack(spacing: 10) {
                    PresetTile(name: "Original", image: model.originalThumbnail, isSelected: model.recipe.presetID == nil) {
                        model.selectPreset(nil)
                    }
                    ForEach(FilterPreset.all) { preset in
                        PresetTile(name: preset.name,
                                   image: model.presetThumbnails[preset.id],
                                   isSelected: model.recipe.presetID == preset.id) {
                            model.selectPreset(preset.id)
                        }
                    }
                }
                .padding(.horizontal, 16)
            }
            .scrollIndicators(.hidden)
        }
    }
}

private struct PresetTile: View {
    let name: String
    let image: UIImage?
    let isSelected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                ZStack {
                    RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Theme.surfaceRaised)
                    if let image {
                        Image(uiImage: image).resizable().scaledToFill()
                    } else {
                        ProgressView().controlSize(.small).tint(Theme.textTertiary)
                    }
                }
                .frame(width: 64, height: 64)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay {
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .strokeBorder(isSelected ? Theme.accent : Color.clear, lineWidth: 2)
                }
                Text(name)
                    .font(SanctumFont.body(11, weight: .medium))
                    .foregroundStyle(isSelected ? Theme.accent : Theme.textSecondary)
                    .lineLimit(1)
            }
            .frame(width: 72)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(name)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

// MARK: Crop

private struct CropPanel: View {
    @Bindable var model: EditorModel

    var body: some View {
        VStack(spacing: 12) {
            HStack(spacing: 8) {
                ForEach(CropDialMode.allCases) { mode in
                    StudioChip(title: mode.title, isSelected: model.cropDialMode == mode) {
                        model.cropDialMode = mode
                    }
                }
                Spacer(minLength: 8)
                iconButton("rotate.left", label: "Rotate left") { model.rotateLeft() }
                iconButton("arrow.left.and.right.righttriangle.left.righttriangle.right", label: "Flip") { model.flip() }
                iconButton("arrow.counterclockwise", label: "Reset crop") { model.resetGeometry() }
                    .disabled(!model.recipe.hasGeometry)
            }
            .padding(.horizontal, 16)

            switch model.cropDialMode {
            case .straighten:
                RulerDial(value: Binding(get: { model.recipe.straightenDegrees },
                                         set: { model.setStraighten($0) }),
                          range: -45...45,
                          step: 1,
                          majorEvery: 5,
                          defaultValue: 0,
                          spacing: 9,
                          title: "Straighten",
                          format: { String(format: "%+.0f°", $0) })
                    .padding(.horizontal, 16)
            case .zoom:
                RulerDial(value: Binding(get: { model.recipe.cropZoom },
                                         set: { model.setCropZoom($0) }),
                          range: 1...4,
                          step: 0.05,
                          majorEvery: 4,
                          defaultValue: 1,
                          spacing: 9,
                          title: "Zoom",
                          format: { String(format: "%.2f×", $0) })
                    .padding(.horizontal, 16)
            }

            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    ForEach(CropAspect.allCases) { aspect in
                        StudioChip(title: aspect.title, isSelected: model.recipe.cropAspect == aspect) {
                            model.setCropAspect(aspect)
                        }
                    }
                }
                .padding(.horizontal, 16)
            }
            .scrollIndicators(.hidden)
        }
    }

    private func iconButton(_ symbol: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Theme.textPrimary)
                .frame(width: 44, height: 44)
                .background(Circle().fill(Theme.surfaceRaised))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

// MARK: Magic

private struct MagicPanel: View {
    @Bindable var model: EditorModel

    var body: some View {
        VStack(spacing: 12) {
            if model.recipe.portraitBlur > 0.001 {
                RulerDial(value: Binding(get: { model.recipe.portraitBlur },
                                         set: { model.setPortraitBlurAmount($0) }),
                          range: 0.05...1,
                          step: 0.025,
                          majorEvery: 4,
                          defaultValue: 0.5,
                          spacing: 9,
                          title: "Blur",
                          format: { "f/\(String(format: "%.1f", 16 - $0 * 14.6))" })
                    .padding(.horizontal, 16)
            }

            LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                MagicTile(title: "Auto", detail: "Balanced light and colour", symbol: "wand.and.rays",
                          isOn: model.recipe.autoEnhance) {
                    Task { await model.toggleAuto() }
                }
                MagicTile(title: "Remove background", detail: "Cut-out with transparency", symbol: "scissors",
                          isOn: model.recipe.removeBackground) {
                    let enable = !model.recipe.removeBackground
                    Task { await model.setRemoveBackground(enable) }
                }
                MagicTile(title: "Portrait blur", detail: "Soft background, sharp subject", symbol: "camera.aperture",
                          isOn: model.recipe.portraitBlur > 0.001) {
                    let enable = !(model.recipe.portraitBlur > 0.001)
                    Task { await model.setPortraitBlurEnabled(enable) }
                }
                MagicTile(title: "Upscale 2×", detail: "Applied when you save", symbol: "arrow.up.left.and.arrow.down.right",
                          isOn: model.recipe.upscale2x) {
                    model.toggleUpscale()
                }
            }
            .padding(.horizontal, 16)
            .disabled(model.busyMessage != nil)

            Label("Runs on this iPhone. Nothing leaves it.", systemImage: "lock.shield")
                .font(SanctumFont.body(12))
                .foregroundStyle(Theme.onDevice)
        }
    }
}

private struct MagicTile: View {
    let title: String
    let detail: String
    let symbol: String
    let isOn: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Image(systemName: symbol)
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(isOn ? Color.black : Theme.accent)
                    .frame(width: 34, height: 34)
                    .background(Circle().fill(isOn ? Theme.accent : Theme.accent.opacity(0.14)))
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(SanctumFont.body(14, weight: .semibold))
                        .foregroundStyle(Theme.textPrimary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                    Text(detail)
                        .font(SanctumFont.body(11))
                        .foregroundStyle(Theme.textSecondary)
                        .lineLimit(2)
                }
                Spacer(minLength: 0)
            }
            .padding(10)
            .frame(maxWidth: .infinity, minHeight: 62, alignment: .leading)
            .background {
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(isOn ? Theme.accent.opacity(0.12) : Theme.surfaceRaised)
            }
            .overlay {
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .strokeBorder(isOn ? Theme.accent.opacity(0.6) : Theme.hairline, lineWidth: 1)
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
        .accessibilityValue(isOn ? "On" : "Off")
        .accessibilityHint(detail)
    }
}
