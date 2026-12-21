# Sanctum — architecture and build rules

Sanctum is a native iOS app (SwiftUI, iOS 18.0+, built with the iOS 26 SDK): an encrypted private
photo and video vault, plus a Studio for on-device touch-up and AI generation.

## Non-negotiables
1. **Nothing readable leaves the vault folder.** Every photo, video, thumbnail, preview and the index
   are SNC1-encrypted (see `Core/Crypto/CryptoContracts.swift`). Plaintext exists only in memory or in
   `tmp/sanctum-plain/`, which is wiped on lock and at launch.
2. **No server.** The app talks directly to the providers the user configures. API keys live in the Keychain.
3. **Recoverable by the owner, by nobody else.** Unlock ladder: Face ID → PIN → iPhone passcode (optional) → Recovery Key.
4. **No third-party packages.** Apple frameworks only (SwiftUI, CryptoKit, CommonCrypto, LocalAuthentication,
   Photos/PhotosUI, AVFoundation/AVKit, Vision, CoreImage, ImageIO, ImagePlayground).
5. **Never log secrets or user content.** Use `os.Logger` with `privacy: .private` for anything user-derived.

## Build settings that matter for code
- Swift 5 language mode, `SWIFT_STRICT_CONCURRENCY = minimal`. UI types and `@Observable` models are `@MainActor`.
- Deployment target **iOS 18.0**. Anything newer must be guarded: `if #available(iOS 26.0, *) { … } else { … }`
  (Liquid Glass `glassEffect`, `.buttonStyle(.glass)`, `tabBarMinimizeBehavior`, `Tab(role: .search)`, etc.).
  iOS 18 APIs (zoom navigation transition, `Tab` builder, `ImagePlaygroundSheet` on 18.1+) are allowed with
  their exact availability.
- One app target `Sanctum`, test targets `SanctumTests` (unit) and `SanctumUITests` (screenshot tour).
  XcodeGen picks up every `.swift` file under `Sanctum/` automatically — just create files.

## Shared contracts (integrator-owned)
Files named `*Contracts.swift` and everything in `Core/Models/` define the public API between modules.
**Keep every name and signature in them.** The owning agent replaces the `fatalError("unimplemented")` bodies
(it may move an implementation into new files, add stored properties, private helpers, extra public API).
No `fatalError("unimplemented")` may remain anywhere when you finish. Do not edit another module's files.

| Module (owner) | Directories | Contract |
|---|---|---|
| crypto-security | `Core/Crypto/`, `Core/Security/`, `SanctumTests/Crypto*`, `SanctumTests/Lock*` | CryptoContracts, SecurityContracts |
| storage-media | `Core/Storage/`, `Core/Media/`, `Core/Search/`, `SanctumTests/Storage*`, `SanctumTests/Search*` | StorageContracts, SearchContracts |
| import-camera | `Core/Import/`, `UI/Import/`, `UI/Camera/` | ImportContracts |
| design-shell | `App/`, `UI/Design/`, `UI/Onboarding/`, `UI/Lock/`, `UI/Settings/`, `Resources/DemoLibrary/` | AppContracts, DesignContracts |
| library-viewer | `UI/Library/`, `UI/Collections/`, `UI/Viewer/`, `UI/Search/` | — |
| studio-providers | `Studio/Providers/` | ProviderContracts |
| studio-ui | `Studio/Edit/`, `UI/Studio/` | — |
| integrator | `Core/Models/`, `project.yml`, CI, `SanctumUITests/` | Models, AccessibilityID |

## Screen entry points (exact type names; each reads `@Environment(AppModel.self)`)
| View | Owner | Shown by |
|---|---|---|
| `RootView()` | design-shell | `SanctumApp` |
| `OnboardingView()`, `LockScreenView()`, `SettingsView()`, `RecoveryKeyView(key: RecoveryKey, isFirstTime: Bool)` | design-shell | RootView / sheets |
| `LibraryView()` (owns its NavigationStack and the photo viewer) | library-viewer | tab `.library` |
| `CollectionsView()` (albums, Favourites, Videos, Live, Studio, Break-ins, Recently Deleted) | library-viewer | tab `.collections` |
| `SearchView()` | library-viewer | tab `.search` |
| `StudioHomeView()` | studio-ui | tab `.studio` |
| `StudioComposerView(seedItemID: UUID?, slot: VaultSlot)` | studio-ui | `AppSheet.studioComposer` |
| `EditorView(itemID: UUID)` | studio-ui | `AppSheet.editor` |
| `ImportSheet()` | import-camera | `AppSheet.importer` |
| `PrivateCameraView()` | import-camera | `AppSheet.camera` |

RootView presents `AppModel.sheet` with `.sheet` / `.fullScreenCover` (camera, editor, composer full-screen).
Screens open other screens only by setting `app.sheet` / `app.selectedTab`, never by importing each other's
private types. Screens that need to open the viewer for an item from outside the library set
`app.selectedTab = .library` and post `Notification.Name("sanctum.openItem")` with the UUID as `object`.

## Demo mode (screenshots)
Launch argument `-SanctumDemo`: AppModel uses an isolated vault under `tmp/sanctum-demo/`, sets it up with
PIN **1470** on first launch (no biometrics), seeds ~36 sample items from `Resources/DemoLibrary/*.jpg`
(procedural gradients if absent), a few albums, two Studio creations and one break-in photo, then shows the lock
screen. `-SanctumDemoUnlocked` additionally starts unlocked. `-SanctumDemoOnboarding` starts at onboarding.

## Accessibility identifiers
`Core/Models/AccessibilityID.swift` (`AXID`). Use them exactly; the CI screenshot tour depends on them.

## Look and feel
Obsidian & champagne: graphite near-black surfaces, champagne accent `Theme.accent`, New York serif for
display titles, SF Pro for UI, 20 pt gutters, soft springs, haptics on every meaningful action, Liquid Glass
chrome on iOS 26. Dark UI only (photos look best on black). Buttons ≥ 44 pt; Dynamic Type respected; every
icon button has an accessibility label.
