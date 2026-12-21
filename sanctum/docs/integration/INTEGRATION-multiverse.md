# Integration: Multiverse ("Wayfold's Portal for images")

One prompt (and optionally one photo) fans out to up to four Studio providers at once. Results stream
into side-by-side "universes". The user keeps the winner (sealed into the vault with provenance) or
forks a universe, which uses its image as the input for the next generation ("Gen 1 → Gen 2 → …").

Nothing new is persisted outside the vault: results live in memory until **Keep**, prompts are never
written to UserDefaults, and Keep goes through `VaultStore.add(data:metadata:)`. No Info.plist keys,
entitlements, project.yml targets or packages are needed. Apple frameworks only.

## 1. Move the staged files to their final paths

The paths under `Staging/` mirror the final ones. `project.yml` picks up the folders by glob, so
nothing there changes.

| Staged file | Final path |
|---|---|
| `Staging/Sanctum/Studio/Multiverse/MultiverseModels.swift` | `Sanctum/Studio/Multiverse/MultiverseModels.swift` |
| `Staging/Sanctum/Studio/Multiverse/MultiverseImaging.swift` | `Sanctum/Studio/Multiverse/MultiverseImaging.swift` |
| `Staging/Sanctum/Studio/Multiverse/MultiverseSession.swift` | `Sanctum/Studio/Multiverse/MultiverseSession.swift` |
| `Staging/Sanctum/UI/Multiverse/MultiverseView.swift` | `Sanctum/UI/Multiverse/MultiverseView.swift` |
| `Staging/Sanctum/UI/Multiverse/MultiverseUniverseCard.swift` | `Sanctum/UI/Multiverse/MultiverseUniverseCard.swift` |
| `Staging/Sanctum/UI/Multiverse/MultiverseCompareView.swift` | `Sanctum/UI/Multiverse/MultiverseCompareView.swift` |
| `Staging/Sanctum/UI/Multiverse/MultiverseComponents.swift` | `Sanctum/UI/Multiverse/MultiverseComponents.swift` |
| `Staging/Sanctum/UI/Multiverse/MultiverseEntryPoints.swift` | `Sanctum/UI/Multiverse/MultiverseEntryPoints.swift` |
| `Staging/SanctumTests/MultiverseSessionTests.swift` | `SanctumTests/MultiverseSessionTests.swift` |

```sh
cd sanctum
mkdir -p Sanctum/Studio/Multiverse Sanctum/UI/Multiverse
mv Staging/Sanctum/Studio/Multiverse/*.swift Sanctum/Studio/Multiverse/
mv Staging/Sanctum/UI/Multiverse/*.swift Sanctum/UI/Multiverse/
mv Staging/SanctumTests/MultiverseSessionTests.swift SanctumTests/
```

All new type names start with `Multiverse` (plus `Universe` and `UniverseState`), so they don't
collide with the Studio composer's helpers. The code depends only on the shared contracts
(`ProviderContracts.swift`, `AppContracts.swift`, `DesignContracts.swift`, `Models.swift`,
`StorageContracts.swift`), `Eyebrow`, and `StudioProviders.all(for:)` (the open vault's slot, passed in by
`MainTabsView`).

## 2. AppSheet case — `Sanctum/App/AppContracts.swift`

Add the case and its id (the id must differ from `.studioComposer`'s):

```swift
enum AppSheet: Identifiable, Equatable {
    case importer
    case camera
    case settings
    case editor(UUID)
    case studioComposer(UUID?)
    case multiverse(UUID?)      // ← add: one prompt → several providers, optionally seeded with a photo
    var id: String {
        switch self {
        // … existing cases …
        case .studioComposer(let id): return "composer-\(id?.uuidString ?? "new")"
        case .multiverse(let id): return "multiverse-\(id?.uuidString ?? "new")"   // ← add
        }
    }
}
```

If other staged features also add AppSheet cases, merge them all into this one enum; the switch in
step 3 is exhaustive and the compiler will name any case that's missing.

## 3. Presentation — `Sanctum/App/MainTabsView.swift`

This is where RootView's tabs present `app.sheet`. Multiverse is a full-screen cover.

In `.fullScreenCover(item: coverBinding)`, add a case before `default:`:

```swift
            case .studioComposer(let seed):
                StudioComposerView(seedItemID: seed, slot: vaultSlot)
            case .multiverse(let seed):              // ← add
                MultiverseView(seedItemID: seed, slot: vaultSlot)     // ← add
            default:
                EmptyView()
```

In `isCover(_:)`, add `.multiverse` to the cover list:

```swift
        case .camera, .editor, .studioComposer, .multiverse: return true
        case .importer, .settings: return false
```

`MultiverseView` reads `@Environment(AppModel.self)`, which the cover inherits from MainTabsView.
It tears its own session down when the vault locks (`app.isUnlocked` becomes false) and on Close.
Close sets `app.sheet = nil` (or calls `dismiss()` if no sheet is set).

## 4. Studio home card — `Sanctum/UI/Studio/StudioHomeView.swift`

In `body`, insert one line directly after `heroCard`:

```swift
                    heroCard
                    MultiverseStudioCard()   // ← add
                    ideasSection
```

`MultiverseStudioCard` is a `.sanctumCard()` button in the same style as the other cards. It calls
`MultiverseLaunch.open(seed: nil, app: app)`, which sets `app.sheet = .multiverse(nil)`. If another
sheet is open, it closes that sheet first and waits 450 ms, like `StudioComposerHandoff.open`.

## 5. Viewer action — `Sanctum/UI/Viewer/ViewerChrome.swift` and `MediaViewer.swift`

The bottom bar has no room for a seventh button, so Multiverse sits in a long-press menu on the
existing **Open in Studio** button. A tap still opens the composer.

**5a.** Add the action to the enum (`ViewerChrome.swift`, top of file):

```swift
enum ViewerAction {
    case share, favorite, edit, studio, multiverse, info, delete, restore, deleteForever
}
```

**5b.** In `ViewerBottomBar.body`, replace

```swift
                button("sparkles", "Open in Studio", .studio)
```

with

```swift
                button("sparkles", "Open in Studio", .studio)
                    .contextMenu {
                        Button { onAction(.studio) } label: {
                            Label("Open in Studio", systemImage: "sparkles")
                        }
                        if MultiverseLaunch.canStart(from: item) {
                            Button { onAction(.multiverse) } label: {
                                Label("Multiverse: try every AI", systemImage: "square.grid.2x2")
                            }
                            .accessibilityIdentifier(MultiverseAXID.viewerAction)
                        }
                    }
                    .accessibilityAction(named: "Multiverse") {
                        if MultiverseLaunch.canStart(from: item) { onAction(.multiverse) }
                    }
```

**5c.** In `MediaViewer.perform(_:on:)`, add a case next to `.studio`:

```swift
        case .studio:
            app.sheet = .studioComposer(item.id)
        case .multiverse:                            // ← add
            app.sheet = .multiverse(item.id)         // ← add
```

If some other `switch` over `ViewerAction` exists by integration time, the compiler will flag it. Add
`case .multiverse:` there too, doing the same thing or nothing.

The seed photo is read with `VaultStore.preview(for:)` (falling back to `thumbnail(for:)`), drawn
upright, and re-encoded as a JPEG of at most 2048 px. Re-encoding drops EXIF and GPS before anything
is sent. Videos, GIFs, audio and trashed items are refused with a toast.

## 6. Optional: accessibility identifiers

`MultiverseAXID` (in `MultiverseComponents.swift`) holds the identifiers locally, because `AXID` is
integrator-owned. To centralise them, copy the constants into `Core/Models/AccessibilityID.swift`
and replace `MultiverseAXID.` with `AXID.multiverse…` names. This is optional and changes no
behaviour.

## 7. Tests

`SanctumTests/MultiverseSessionTests.swift` uses fake `StudioProvider`s only (no network, Keychain or
vault). It covers:
- default selection puts local providers first;
- providers that aren't ready are skipped;
- the four-universe cap;
- an empty prompt is refused;
- fan-out with one success and one failure;
- forking with local providers;
- a fork that needs a cloud provider waits for consent and keeps its fork origin;
- clearing the photo resets consent;
- Stop all;
- `generationMeta` provenance;
- time formatting.

Run: `xcodebuild test -scheme Sanctum -destination 'platform=iOS Simulator,name=iPhone 16' -only-testing:SanctumTests/MultiverseSessionTests`

## Behaviour notes for reviewers

**Privacy**
- When a photo is attached, every selected cloud provider would receive it. Generate stays disabled
  until the user ticks the consent line, which names those services ("Send this photo to OpenAI and
  Gemini?").
- Consent is reset whenever a new photo is chosen or removed.
- Forking into cloud universes asks again for the forked image. The fork is held as a draft with its
  origin until the user allows it.
- Providers on Your Mac get a one-line note.

**Default selection**
- On-device providers come first, then Your Mac, then cloud, up to four ready providers.
- Long-press a chip to pick another model when a provider has several.

**Saving to the vault**
- `Keep` stores the output with `ImportMetadata(kind:uti:source: .studio, generation: …)`.
- `GenerationMeta.parameters` holds:
  - `multiverse: "true"`
  - `generation: "<n>"`
  - `capability`, `locality`, `aspect`
  - `universes: "<count>"`
  - `forkedFrom: "<n>"` (forks only)
  - `revisedPrompt` (when the provider returned one)
- `parentItemID` is the original vault photo, or the kept parent universe.

**Logging**
- `Logger(subsystem: "app.sanctum", category: "multiverse")` logs only provider ids (when a Keep fails), never
  prompts, image data or keys.

**Leaving the screen**
- In-flight runs are cancelled on Close, on lock, and when the session is deallocated.
- Opening the compare view doesn't stop them.

**Reduce Motion**
- The Reduce Motion setting turns off the portal rings and the shimmer.
