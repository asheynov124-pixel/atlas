// The eight looks in the Filters tool. Each is a parameter recipe layered on top of the user's own
// adjustments, so a look can be dialled down and still combined with Exposure, Crop and so on.

import Foundation

/// An RGB colour in 0...1 used for split toning.
struct ToneColor: Hashable, Sendable {
    var red: Double
    var green: Double
    var blue: Double
}

struct FilterPreset: Identifiable, Sendable {
    let id: String
    let name: String
    let adjustments: [EditAdjustment: Double]
    /// Lifts the black point for a matte, filmic look (0...1).
    var fade: Double = 0
    var shadowTone: ToneColor? = nil
    var highlightTone: ToneColor? = nil
    /// Strength of the split tone (0...1).
    var toneAmount: Double = 0

    static let all: [FilterPreset] = [
        FilterPreset(id: "vivid", name: "Vivid",
                     adjustments: [.saturation: 0.22, .vibrance: 0.35, .contrast: 0.14, .definition: 0.15]),
        FilterPreset(id: "noir", name: "Noir",
                     adjustments: [.saturation: -1, .contrast: 0.45, .shadows: -0.2, .vignette: 0.35, .grain: 0.12]),
        FilterPreset(id: "silver", name: "Silver",
                     adjustments: [.saturation: -1, .contrast: 0.08, .highlights: -0.2, .shadows: 0.25],
                     fade: 0.3),
        FilterPreset(id: "ember", name: "Ember",
                     adjustments: [.warmth: 0.4, .saturation: 0.08, .contrast: 0.15, .vignette: 0.2],
                     shadowTone: ToneColor(red: 0.35, green: 0.12, blue: 0.05),
                     highlightTone: ToneColor(red: 1.0, green: 0.75, blue: 0.5),
                     toneAmount: 0.12),
        FilterPreset(id: "teal-amber", name: "Teal & Amber",
                     adjustments: [.contrast: 0.15, .saturation: 0.05, .vibrance: 0.1],
                     shadowTone: ToneColor(red: 0.0, green: 0.45, blue: 0.5),
                     highlightTone: ToneColor(red: 1.0, green: 0.7, blue: 0.35),
                     toneAmount: 0.18),
        FilterPreset(id: "film-400", name: "Film 400",
                     adjustments: [.warmth: 0.12, .contrast: -0.08, .saturation: -0.1, .highlights: -0.15, .grain: 0.35],
                     fade: 0.25),
        FilterPreset(id: "matte", name: "Matte",
                     adjustments: [.contrast: -0.2, .saturation: -0.15, .shadows: 0.15],
                     fade: 0.45),
        FilterPreset(id: "dusk", name: "Dusk",
                     adjustments: [.tint: 0.18, .warmth: -0.05, .exposure: -0.08, .vibrance: 0.15],
                     shadowTone: ToneColor(red: 0.25, green: 0.15, blue: 0.45),
                     highlightTone: ToneColor(red: 1.0, green: 0.6, blue: 0.55),
                     toneAmount: 0.14),
    ]

    static func preset(id: String) -> FilterPreset? { all.first { $0.id == id } }
}
