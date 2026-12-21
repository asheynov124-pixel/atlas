import Foundation

/// Non-secret disguise preferences. They live in UserDefaults (not the encrypted index) because the cover
/// has to be chosen while the vault is still locked.
enum DisguiseSettings {
    /// Shows a working calculator instead of the lock screen.
    static let calculatorCoverKey = "disguise.calculatorCover"

    static var isCalculatorCoverEnabled: Bool {
        get { UserDefaults.standard.bool(forKey: calculatorCoverKey) }
        set { UserDefaults.standard.set(newValue, forKey: calculatorCoverKey) }
    }

    /// Erase everything: the plain lock screen again. (The home-screen icon is left as it is: changing it shows
    /// a system alert, and the owner picked it outside the vault.)
    static func resetToDefaults() {
        UserDefaults.standard.removeObject(forKey: calculatorCoverKey)
    }
}

/// The home-screen icons Sanctum can wear. `classic` is the primary icon; the others are alternate app icon
/// sets in the asset catalog (see INTEGRATION-disguise-fun.md for the build setting that ships them).
enum AlternateAppIcon: String, CaseIterable, Identifiable, Sendable {
    case classic
    case calculator
    case notes
    case compass

    var id: String { rawValue }

    /// The name passed to `UIApplication.setAlternateIconName(_:)`; nil restores the primary icon.
    var iconName: String? {
        switch self {
        case .classic: return nil
        case .calculator: return "Calculator"
        case .notes: return "Notes"
        case .compass: return "Compass"
        }
    }

    var title: String {
        switch self {
        case .classic: return "Sanctum"
        case .calculator: return "Calculator"
        case .notes: return "Notes"
        case .compass: return "Compass"
        }
    }

    /// Small image set used to draw the icon inside the app (app icon sets can't be loaded as images).
    var previewAssetName: String {
        switch self {
        case .classic: return "IconPreviewClassic"
        case .calculator: return "IconPreviewCalculator"
        case .notes: return "IconPreviewNotes"
        case .compass: return "IconPreviewCompass"
        }
    }

    /// SF Symbol drawn when the preview image is missing from the asset catalog.
    var fallbackSymbol: String {
        switch self {
        case .classic: return "camera.aperture"
        case .calculator: return "plusminus"
        case .notes: return "note.text"
        case .compass: return "safari"
        }
    }

    /// Maps `UIApplication.shared.alternateIconName` back to a case (unknown names read as classic).
    static func matching(iconName: String?) -> AlternateAppIcon {
        guard let iconName else { return .classic }
        return allCases.first { $0.iconName == iconName } ?? .classic
    }
}
