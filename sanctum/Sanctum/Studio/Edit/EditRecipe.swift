// Non-destructive description of an on-device photo edit. The original bytes are never touched:
// the recipe is replayed on a screen-sized copy while editing and on the full image when saving.

import Foundation
import CoreGraphics

/// One slider in the Adjust tool. Values are normalised; see `range`.
enum EditAdjustment: String, Codable, CaseIterable, Identifiable, Sendable {
    case exposure, brilliance, highlights, shadows, contrast, brightness
    case saturation, vibrance, warmth, tint, sharpness, definition, vignette, grain

    var id: String { rawValue }

    var title: String {
        switch self {
        case .exposure: return "Exposure"
        case .brilliance: return "Brilliance"
        case .highlights: return "Highlights"
        case .shadows: return "Shadows"
        case .contrast: return "Contrast"
        case .brightness: return "Brightness"
        case .saturation: return "Saturation"
        case .vibrance: return "Vibrance"
        case .warmth: return "Warmth"
        case .tint: return "Tint"
        case .sharpness: return "Sharpness"
        case .definition: return "Definition"
        case .vignette: return "Vignette"
        case .grain: return "Grain"
        }
    }

    var symbol: String {
        switch self {
        case .exposure: return "plusminus.circle"
        case .brilliance: return "sparkles"
        case .highlights: return "circle.lefthalf.filled"
        case .shadows: return "circle.righthalf.filled"
        case .contrast: return "circle.lefthalf.striped.horizontal"
        case .brightness: return "sun.max"
        case .saturation: return "drop.halffull"
        case .vibrance: return "paintpalette"
        case .warmth: return "thermometer.medium"
        case .tint: return "eyedropper.halffull"
        case .sharpness: return "triangle.lefthalf.filled"
        case .definition: return "camera.aperture"
        case .vignette: return "circle.circle"
        case .grain: return "circle.grid.3x3"
        }
    }

    /// Sharpening, definition and grain only go one way.
    var range: ClosedRange<Double> {
        switch self {
        case .sharpness, .definition, .grain: return 0...1
        default: return -1...1
        }
    }
}

enum CropAspect: String, Codable, CaseIterable, Identifiable, Sendable {
    case original, square, fourFive, threeFour, twoThree, sixteenNine, nineSixteen

    var id: String { rawValue }

    var title: String {
        switch self {
        case .original: return "Original"
        case .square: return "Square"
        case .fourFive: return "4:5"
        case .threeFour: return "3:4"
        case .twoThree: return "2:3"
        case .sixteenNine: return "16:9"
        case .nineSixteen: return "9:16"
        }
    }

    /// Width / height, or nil to keep the photo's own shape.
    var ratio: Double? {
        switch self {
        case .original: return nil
        case .square: return 1
        case .fourFive: return 4.0 / 5.0
        case .threeFour: return 3.0 / 4.0
        case .twoThree: return 2.0 / 3.0
        case .sixteenNine: return 16.0 / 9.0
        case .nineSixteen: return 9.0 / 16.0
        }
    }
}

struct EditRecipe: Codable, Hashable, Sendable {
    var version: Int = 1

    /// Adjustment values keyed by `EditAdjustment.rawValue`. Zero values are not stored.
    var values: [String: Double] = [:]
    var autoEnhance: Bool = false

    var presetID: String? = nil
    var presetIntensity: Double = 1

    // Geometry, applied first.
    /// Counter-clockwise quarter turns, 0...3.
    var quarterTurns: Int = 0
    var isFlipped: Bool = false
    /// -45...45 degrees, positive turns the picture counter-clockwise.
    var straightenDegrees: Double = 0
    var cropAspect: CropAspect = .original
    /// 1 = largest crop of the chosen aspect, higher zooms in.
    var cropZoom: Double = 1
    /// Crop centre, normalised, origin top-left.
    var cropCenterX: Double = 0.5
    var cropCenterY: Double = 0.5

    // Magic
    var removeBackground: Bool = false
    /// 0 = off, up to 1.
    var portraitBlur: Double = 0
    /// Applied only when saving.
    var upscale2x: Bool = false

    subscript(adjustment: EditAdjustment) -> Double {
        get { values[adjustment.rawValue] ?? 0 }
        set {
            let range = adjustment.range
            let clamped = min(max(newValue, range.lowerBound), range.upperBound)
            values[adjustment.rawValue] = abs(clamped) < 0.0005 ? nil : clamped
        }
    }

    var preset: FilterPreset? { presetID.flatMap(FilterPreset.preset(id:)) }

    /// User value plus the preset's contribution, clamped to the adjustment's range.
    func effectiveValue(_ adjustment: EditAdjustment) -> Double {
        var value = self[adjustment]
        if let preset, let presetValue = preset.adjustments[adjustment] {
            value += presetValue * presetIntensity
        }
        let range = adjustment.range
        return min(max(value, range.lowerBound), range.upperBound)
    }

    var hasCrop: Bool { cropAspect != .original || cropZoom > 1.0001 }
    var hasGeometry: Bool { quarterTurns % 4 != 0 || isFlipped || abs(straightenDegrees) > 0.01 || hasCrop }
    var needsSubjectMask: Bool { removeBackground || portraitBlur > 0.001 }
    var isIdentity: Bool { self == EditRecipe() }

    /// The crop in normalised coordinates (origin top-left) of an image of `size`
    /// (the size after rotation and straightening).
    func cropRectNormalized(for size: CGSize) -> CGRect {
        let width = max(size.width, 1), height = max(size.height, 1)
        let ratio = CGFloat(cropAspect.ratio ?? Double(width / height))
        var cropWidth: CGFloat
        var cropHeight: CGFloat
        if width / height > ratio {
            cropHeight = height
            cropWidth = height * ratio
        } else {
            cropWidth = width
            cropHeight = width / ratio
        }
        let zoom = CGFloat(max(1, cropZoom))
        cropWidth /= zoom
        cropHeight /= zoom
        let centerX = min(max(CGFloat(cropCenterX) * width, cropWidth / 2), width - cropWidth / 2)
        let centerY = min(max(CGFloat(cropCenterY) * height, cropHeight / 2), height - cropHeight / 2)
        return CGRect(x: (centerX - cropWidth / 2) / width,
                      y: (centerY - cropHeight / 2) / height,
                      width: cropWidth / width,
                      height: cropHeight / height)
    }

    /// Human summary used as the "prompt" of a saved copy, e.g. "Film 400 · Exposure +20 · Cropped 4:5".
    var summary: String {
        var parts: [String] = []
        if autoEnhance { parts.append("Auto") }
        if let preset {
            let percent = Int((presetIntensity * 100).rounded())
            parts.append(percent == 100 ? preset.name : "\(preset.name) \(percent)%")
        }
        for adjustment in EditAdjustment.allCases {
            let value = self[adjustment]
            guard value != 0 else { continue }
            let percent = Int((value * 100).rounded())
            parts.append("\(adjustment.title) \(percent > 0 ? "+" : "")\(percent)")
        }
        if quarterTurns % 4 != 0 { parts.append("Rotated") }
        if isFlipped { parts.append("Flipped") }
        if abs(straightenDegrees) > 0.01 { parts.append(String(format: "Straightened %.1f°", straightenDegrees)) }
        if hasCrop { parts.append(cropAspect == .original ? "Cropped" : "Cropped \(cropAspect.title)") }
        if portraitBlur > 0.001 { parts.append("Portrait blur") }
        if removeBackground { parts.append("Background removed") }
        if upscale2x { parts.append("Upscaled 2×") }
        return parts.isEmpty ? "Edited copy" : parts.joined(separator: " · ")
    }

    /// Flat string form for `GenerationMeta.parameters`, including the full recipe as JSON so it can be re-applied.
    func parameterStrings() -> [String: String] {
        var result: [String: String] = ["engine": "core-image", "locality": "onDevice"]
        if let data = try? JSONEncoder().encode(self), let json = String(data: data, encoding: .utf8) {
            result["recipe"] = json
        }
        return result
    }
}
