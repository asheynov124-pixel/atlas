// SHARED CONTRACT — accessibility identifiers used by the UI screenshot tour (SanctumUITests).
// Views MUST attach these exact identifiers. Add new ones freely; never rename existing ones.

enum AXID {
    // Onboarding
    static let onboardingStart = "onboarding.start"
    static let onboardingContinue = "onboarding.continue"
    // Lock screen
    static let lockScreen = "lock.screen"
    static let pinKey = "lock.key."            // + digit, e.g. "lock.key.4"
    static let pinDelete = "lock.key.delete"
    static let faceIDButton = "lock.faceid"
    static let forgotPIN = "lock.forgot"
    static let recoveryField = "lock.recovery.field"
    // Main tabs
    static let tabLibrary = "tab.library"
    static let tabCollections = "tab.collections"
    static let tabStudio = "tab.studio"
    static let tabSearch = "tab.search"
    // Library
    static let libraryGrid = "library.grid"
    static let libraryCell = "library.cell."   // + index in current grid order, e.g. "library.cell.0"
    static let importButton = "library.import"
    static let settingsButton = "library.settings"
    static let selectButton = "library.select"
    // Viewer
    static let viewer = "viewer"
    static let viewerClose = "viewer.close"
    static let viewerInfo = "viewer.info"
    static let viewerEdit = "viewer.edit"
    static let viewerFavorite = "viewer.favorite"
    // Collections
    static let collectionsList = "collections.list"
    // Studio
    static let studioHome = "studio.home"
    static let studioPrompt = "studio.prompt"
    static let studioGenerate = "studio.generate"
    static let studioProviderPicker = "studio.provider"
    static let editorView = "editor.view"
    static let editorCancel = "editor.cancel"     // editor's Cancel button
    static let studioClose = "studio.close"       // composer's close button
    // Settings
    static let settingsView = "settings.view"
    static let settingsRecoveryKey = "settings.recoverykey"
    static let settingsClose = "settings.close"
    static let recoveryKeyView = "recoverykey.view"
    // Import
    static let importSheet = "import.sheet"
    static let deleteOriginalsPrompt = "import.deleteOriginals"
    // Multiverse
    static let multiverseView = "multiverse.view"
    static let multiverseClose = "multiverse.close"
    static let multiverseStopAll = "multiverse.stop"
    static let multiversePrompt = "multiverse.prompt"
    static let multiverseGenerate = "multiverse.generate"
    static let multiverseSource = "multiverse.source"
    static let multiverseConsent = "multiverse.consent"
    static let multiverseProviderChip = "multiverse.provider."   // + provider id
    static let multiverseCard = "multiverse.card."               // + grid slot, e.g. "multiverse.card.0"
    static let multiverseBreadcrumb = "multiverse.gen."          // + generation number
    static let multiverseCompare = "multiverse.compare"
    static let multiverseCompareClose = "multiverse.compare.close"
    static let studioMultiverseCard = "studio.multiverse"
    static let viewerMultiverse = "viewer.multiverse"
    // Bring to life
    static let viewerBringToLife = "viewer.bringToLife"
    // Clean Up
    static let collectionsCleanup = "collections.cleanup"
    static let cleanupView = "cleanup.view"
    // Settings: disguise and Mac Mirror
    static let settingsDisguise = "settings.disguise"
    static let settingsPanic = "settings.panic"
    static let settingsMacMirror = "settings.macMirror"
    static let macMirrorView = "harbor.mirror.view"
}
