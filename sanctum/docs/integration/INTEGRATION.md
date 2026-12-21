# Integration: all extras, in order

This file merges the six per-feature guides into one ordered checklist. Each step names the guide it comes from.
The per-feature guides are still the reference for the reasons behind each step and for the behaviour notes:

| Feature | Guide | What it adds |
|---|---|---|
| harbor-mac | `INTEGRATION-harbor-mac.md` | The Mac companion `sanctum/Harbor` (Swift package, no Xcode project) |
| phone-harbor | `INTEGRATION-phone-harbor.md` | Mac Mirror, Night shift, Sealed Inbox import, Restore from Mac |
| share-extension | `INTEGRATION-share-extension.md` | `SanctumShare` share-sheet extension, App Group |
| multiverse | `INTEGRATION-multiverse.md` | One prompt, several Studio providers side by side |
| intelligence | `INTEGRATION-intelligence.md` | On-device similar photos, Clean Up, captions, semantic search |
| disguise-fun | `INTEGRATION-disguise-fun.md` | Alternate icons, calculator cover, panic, Bring to life |

The Evidence Locker was left out at the user's request.

Nothing under `Sanctum/`, `SanctumTests/` or `project.yml` has been edited yet. Every change below is either a file
move or a small hook in an existing file. Each hook calls one entry view or one function.

All of this was written without a Swift compiler. Plan to fix whatever the first macOS CI build reports. Integrate
in the order below and build three times: after steps 1, 2 and 3a; after step 8; and at the end. That keeps
compile errors local.

---

## Step 1. Move the staged files (all features)

The staged paths mirror the final ones. `project.yml` picks up `Sanctum/` and `SanctumTests/` by folder, so moved
Swift files need no `project.yml` entry.

```sh
cd sanctum
# Staging/ is untracked today, so plain mv (git add the new paths afterwards).

# phone-harbor (also owns Inbox; share-extension compiles InboxContracts.swift into the extension)
mkdir -p Sanctum/Core/Inbox Sanctum/Core/Harbor Sanctum/UI/Harbor
mv Staging/Sanctum/Core/Inbox/*.swift   Sanctum/Core/Inbox/
mv Staging/Sanctum/Core/Harbor/*.swift  Sanctum/Core/Harbor/
mv Staging/Sanctum/UI/Harbor/*.swift    Sanctum/UI/Harbor/
mv Staging/SanctumTests/InboxTests.swift SanctumTests/

# share-extension (SanctumShare/ is already in its final place)
mv Staging/Sanctum/Sanctum.entitlements Sanctum/Sanctum.entitlements
mv Staging/SanctumTests/ShareExtensionTests.swift SanctumTests/

# multiverse
mkdir -p Sanctum/Studio/Multiverse Sanctum/UI/Multiverse
mv Staging/Sanctum/Studio/Multiverse/*.swift Sanctum/Studio/Multiverse/
mv Staging/Sanctum/UI/Multiverse/*.swift     Sanctum/UI/Multiverse/
mv Staging/SanctumTests/MultiverseSessionTests.swift SanctumTests/

# intelligence
mkdir -p Sanctum/Core/Intelligence Sanctum/UI/Cleanup
mv Staging/Sanctum/Core/Intelligence/*.swift Sanctum/Core/Intelligence/
mv Staging/Sanctum/UI/Cleanup/*.swift        Sanctum/UI/Cleanup/
mv Staging/SanctumTests/IntelligenceTests.swift SanctumTests/

# disguise-fun
mkdir -p Sanctum/UI/Disguise Sanctum/Core/Panic Sanctum/UI/BringToLife
mv Staging/Sanctum/UI/Disguise/*.swift    Sanctum/UI/Disguise/
mv Staging/Sanctum/Core/Panic/*.swift     Sanctum/Core/Panic/
mv Staging/Sanctum/UI/BringToLife/*.swift Sanctum/UI/BringToLife/
mv Staging/SanctumTests/DisguiseFunTests.swift SanctumTests/
for set in Calculator.appiconset Notes.appiconset Compass.appiconset \
           IconPreviewClassic.imageset IconPreviewCalculator.imageset \
           IconPreviewNotes.imageset IconPreviewCompass.imageset; do
  mv "Staging/Resources/AlternateIcons/$set" "Sanctum/Resources/Assets.xcassets/$set"
done
# Do NOT copy Staging/Resources/AlternateIcons/Classic.appiconset (a reference copy of AppIcon).
```

There is no `Sanctum/Core/Inbox/` in the app yet, so `InboxContracts.swift` arrives as a new file. If a contract stub
of that name ever lands first, the staged file replaces it, with the same names and signatures. After this step `Staging/` should hold only the `INTEGRATION*.md` files and
`Resources/AlternateIcons/Classic.appiconset`. Delete it then, or keep it for reference.

The cross-check found no type declared twice across the staged files, `SanctumShare/` and the existing app. It found
no unimplemented-stub `fatalError` anywhere.

## Step 2. `project.yml` (share-extension, phone-harbor, disguise-fun, intelligence)

This is the complete set of edits. Keep everything that is already there.

**2a. Project-level `settings: base:`** (share-extension):

```yaml
    SANCTUM_APP_GROUP: group.${SANCTUM_BUNDLE_ID}
```

**2b. `targets: Sanctum:`**. Add `dependencies`, three build settings and three Info.plist properties:

```yaml
  Sanctum:
    # …type, platform, sources unchanged…
    dependencies:                                   # share-extension
      - target: SanctumShare
        embed: true
    settings:
      base:
        PRODUCT_BUNDLE_IDENTIFIER: ${SANCTUM_BUNDLE_ID}
        INFOPLIST_FILE: Sanctum/Info.plist
        GENERATE_INFOPLIST_FILE: NO
        CODE_SIGN_ENTITLEMENTS: Sanctum/Sanctum.entitlements                     # share-extension
        ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES: "Calculator Notes Compass" # disguise-fun
        # Only if an iOS 18–25 device ever fails at launch with "Library not loaded: FoundationModels" (intelligence):
        # OTHER_LDFLAGS: ["$(inherited)", "-weak_framework", "FoundationModels"]
    info:
      path: Sanctum/Info.plist
      properties:
        # …existing properties unchanged…
        SanctumAppGroup: $(SANCTUM_APP_GROUP)                 # share-extension
        BGTaskSchedulerPermittedIdentifiers: [app.sanctum.mirror]  # phone-harbor
        UIBackgroundModes: [processing]                       # phone-harbor
```

Optional (phone-harbor): reword `NSLocalNetworkUsageDescription` so it also mentions "your Mac's encrypted mirror
(Harbor)".

**2c. New target `SanctumShare`** (share-extension). Add it next to `Sanctum`:

```yaml
  SanctumShare:
    type: app-extension
    platform: iOS
    sources:
      - path: SanctumShare
        excludes: ["Info.plist", "*.entitlements"]
      - path: Sanctum/Core/Inbox/InboxContracts.swift
    settings:
      base:
        PRODUCT_BUNDLE_IDENTIFIER: ${SANCTUM_BUNDLE_ID}.share
        PRODUCT_NAME: SanctumShare
        INFOPLIST_FILE: SanctumShare/Info.plist
        GENERATE_INFOPLIST_FILE: NO
        CODE_SIGN_ENTITLEMENTS: SanctumShare/SanctumShare.entitlements
        APPLICATION_EXTENSION_API_ONLY: YES
        SKIP_INSTALL: YES
        TARGETED_DEVICE_FAMILY: "1,2"
```

Don't give this target an `info:` block. It would regenerate `SanctumShare/Info.plist` and drop the NSExtension dictionary.

**2d. `targets: SanctumTests: sources`** (share-extension):

```yaml
    sources:
      - path: SanctumTests
      - path: SanctumShare/ShareItemClassifier.swift
```

No scheme change is needed.

**Build now, after first doing step 3a.** `MultiverseEntryPoints.swift` sets `app.sheet = .multiverse(…)`, so the
new `AppSheet` cases must exist first. Then run `./scripts/generate.sh` and build the `Sanctum` scheme for the
Simulator. No other staged file depends on a hook, so the build should pass even though nothing calls the new code yet.
A sheet case with no presentation simply never shows.

## Step 3. `Sanctum/App/AppContracts.swift`

**3a. `enum AppSheet`**. Add three cases and their ids (phone-harbor, multiverse, disguise-fun):

```swift
enum AppSheet: Identifiable, Equatable {
    case importer
    case camera
    case settings
    case editor(UUID)
    case studioComposer(UUID?)
    case nightShift([UUID])     // phone-harbor: restyle on the paired Mac overnight (sheet)
    case multiverse(UUID?)      // multiverse: one prompt → several providers (full-screen cover)
    case bringToLife(UUID)      // disguise-fun: "✦ Bring to life" for a photo (sheet)
    var id: String {
        switch self {
        case .importer: return "importer"
        case .camera: return "camera"
        case .settings: return "settings"
        case .editor(let id): return "editor-\(id)"
        case .studioComposer(let id): return "composer-\(id?.uuidString ?? "new")"
        case .nightShift: return "nightshift"
        case .multiverse(let id): return "multiverse-\(id?.uuidString ?? "new")"
        case .bringToLife(let id): return "bring-to-life-\(id.uuidString)"
        }
    }
}
```

**3b. `openSession(startBackgroundWork:)`** (phone-harbor, intelligence). Two insertions:

```swift
        await importIntruderPhotos(into: store)
        updateShield()

        // phone-harbor: inbox drops + Night shift results, then mirror catch-up. Never delays the library.
        Task { [weak self] in
            let collected = await InboxImporter.runAfterUnlock(store: store)
            guard let self, self.store === store else { return }
            if collected > 0 {
                self.showToast(collected == 1 ? "1 item arrived in your vault" : "\(collected) items arrived in your vault")
            }
            await MirrorEngine.shared.mirrorIfDue(store: store)
        }

        if startBackgroundWork, store.settings.searchIndexingEnabled {
            indexTask = Task(priority: .low) {
                await indexer.indexPendingItems()
            }
        }

        // intelligence: feature prints and captions in the background.
        if startBackgroundWork {
            Intelligence.start(store: store)
        }
    }
```

`VaultStore` is a `final class` and `AppModel.store` is `VaultStore?`, so `===` compiles as written.

**3c. `lockNow()` and `eraseEverything()`** (intelligence). In both, add one line directly after `indexer?.cancel()`:

```swift
        Intelligence.stop()
```

**3d. `scenePhaseChanged(to:)`, `case .background:`** (phone-harbor). Add as the first line of the case:

```swift
            MirrorBackground.scheduleIfEnabled()
```

## Step 4. `Sanctum/App/SanctumApp.swift` (phone-harbor)

`SanctumApp` has no initialiser today. Add one, because background tasks must be registered before launch finishes:

```swift
    init() {
        MirrorBackground.register(slotDirectory: {
            FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
                .appendingPathComponent("Vaults", isDirectory: true)
                .appendingPathComponent("primary", isDirectory: true)
        })
    }
```

This path mirrors `LockManager.defaultRootDirectory()` + `VaultSlot.primary.rawValue`.

## Step 5. `Sanctum/App/MainTabsView.swift` (phone-harbor, multiverse, disguise-fun)

**5a. `isCover(_:)`**:

```swift
        case .camera, .editor, .studioComposer, .multiverse: return true
        case .importer, .settings, .nightShift, .bringToLife: return false
```

**5b. `.sheet(item: sheetBinding)`**. Add before `default:`:

```swift
            case .nightShift(let ids):
                NightShiftView(itemIDs: ids, slot: vaultSlot)
            case .bringToLife(let id):
                BringToLifeSheet(itemID: id, slot: vaultSlot)
                    .presentationDetents([.large])
                    .presentationDragIndicator(.visible)
```

**5c. `.fullScreenCover(item: coverBinding)`**. Add after `.studioComposer`, before `default:`:

```swift
            case .multiverse(let seed):
                MultiverseView(seedItemID: seed, slot: vaultSlot)
```

## Step 6. `Sanctum/App/RootView.swift` (disguise-fun)

**6a.** In `content`, `case .locked:` becomes `DisguisedLockScreen()` (was `LockScreenView()`).

**6b.** Replace the shield block in `body`:

```swift
            if showsShield {
                Group {
                    if DisguiseSettings.isCalculatorCoverEnabled {
                        DisguiseShieldView()
                    } else {
                        PrivacyShieldView(isScreenCaptured: app.isScreenCaptured)
                    }
                }
                .zIndex(10)
            }
```

**6c.** Add `.sanctumPanicMonitor()` as the last modifier on the `ZStack`, after `.onAppear { … }`.

## Step 7. `Sanctum/UI/Settings/SettingsView.swift`, `SettingsList.body` (disguise-fun, phone-harbor)

```swift
        List {
            if isPrimarySlot {
                SecuritySettingsSection()
                DisguiseSettingsSection()        // disguise-fun: primary vault only
            }
            protectionSection
            librarySection
            storageSection
            BackupSettingsSection(store: store)
            macMirrorSection                     // phone-harbor: both vaults (each slot has its own Mirror ID)
            studioSection
            aboutSection
            DangerZoneSection()
        }
```

Then add this to `SettingsList`, next to the other sections (phone-harbor):

```swift
    private var macMirrorSection: some View {
        Section {
            NavigationLink {
                MacMirrorView()
            } label: {
                SettingsLabel("Mac Mirror", symbol: "laptopcomputer")
            }
            .accessibilityIdentifier("settings.macMirror")
        } header: {
            Eyebrow("Your Mac")
        }
        .listRowBackground(Theme.surface)
    }
```

## Step 8. Viewer (multiverse, disguise-fun)

**8a. `Sanctum/UI/Viewer/ViewerChrome.swift`**, the enum:

```swift
enum ViewerAction {
    case share, favorite, edit, studio, multiverse, bringToLife, info, delete, restore, deleteForever
}
```

**8b. `ViewerBottomBar.body`**. This is the merged version of both features' changes. Disguise-fun puts the pill above
the bar. Multiverse adds a long-press menu on Studio. The `switch` inside is unchanged except for the Studio button:

```swift
    var body: some View {
        VStack(alignment: .trailing, spacing: 12) {
            if context == .standard, BringToLifeButton.canBringToLife(item) {
                BringToLifeButton { onAction(.bringToLife) }
            }
            HStack(spacing: 0) {
                switch context {
                case .standard:
                    // …Share, Favourite, Edit unchanged…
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
                    // …Info, Delete unchanged…
                case .trash:
                    // …unchanged…
                }
            }
        }
        .disabled(isBusy)
        .padding(.horizontal, Theme.gutter)
        .padding(.bottom, 6)
        .background(alignment: .bottom) { /* …unchanged… */ }
    }
```

**8c. `Sanctum/UI/Viewer/MediaViewer.swift`, `perform(_:on:)`**. Add next to `.studio`:

```swift
        case .multiverse:
            app.sheet = .multiverse(item.id)
        case .bringToLife:
            app.sheet = .bringToLife(item.id)
```

No other `switch` over `ViewerAction` exists today. If the compiler finds one, add both cases there too.

**Build now.** Steps 3–8 are the shared shell files. `AppSheet.id`, `MainTabsView.isCover(_:)` and
`MediaViewer.perform(_:on:)` switch exhaustively, so the compiler names any case that's missing. The `sheet` and
`fullScreenCover` switches end in `default: EmptyView()`, so the compiler won't catch a case missing there. Check those
two by hand: a sheet that never appears means its case is missing.

## Step 9. Library selection (phone-harbor)

`Sanctum/UI/Library/MediaSelectionActions.swift`:
- `enum MediaSelectionAction`: add `nightShift` to the `case` list
- `title(allFavorite:)`: `case .nightShift: return "Restyle on your Mac"`
- `symbol(allFavorite:)`: `case .nightShift: return "moon.stars"`
- `MediaSelectionActionsModifier.perform(_:confirmed:)`: `case .nightShift: app.sheet = .nightShift(ids); endSelection()`

`Sanctum/UI/Library/LibraryView.swift`:
`selectionActions = [.share, .addToAlbum, .favorite, .nightShift, .export, .trash]`.

## Step 10. Other entry points (intelligence, multiverse, phone-harbor)

| File | Change | Feature |
|---|---|---|
| `UI/Collections/CollectionsView.swift`, `body` | insert `CleanupEntryCard()` between `header` and `smartSection` | intelligence |
| `UI/Viewer/ViewerInfoSheet.swift`, `content(item:store:)` | after `tagsSection(item)`: `SimilarStrip(itemID: item.id) { id in dismiss(); CleanupNavigation.open(id, app: app) }` | intelligence |
| `UI/Search/SearchView.swift` | add `@State private var expandedTerms: [String] = []`; in the `.task(id: SearchKey…)` block replace the two `resultIDs = SearchIndexer.search…` / `searchedQuery = text` lines with the `SemanticSearch.search(text, among: store.library)` block from INTEGRATION-intelligence.md §6, and set `expandedTerms = []` in the empty-query branch | intelligence |
| `UI/Studio/StudioHomeView.swift`, `body` | insert `MultiverseStudioCard()` between `heroCard` and `ideasSection` | multiverse |
| `UI/Onboarding/OnboardingView.swift` | `@State private var isRestoringFromMac = false`; a "Restore from your Mac" button under "Restore from a backup"; `.sheet(isPresented: $isRestoringFromMac) { RestoreFromMacView() }` next to `.sheet(item: $backupToRestore)` (INTEGRATION-phone-harbor.md §4) | phone-harbor |

The cross-check confirmed every anchor named above exists in the current code with these exact names (`header`,
`smartSection`, `tagsSection(item)`, `dismiss`, `app`, `resultIDs`, `SearchKey`, `heroCard`, `ideasSection`,
`backupToRestore`).

## Step 11. `Sanctum/Core/Security/LockManager.swift` (disguise-fun)

Apply INTEGRATION-disguise-fun.md §8 verbatim:
- 8a: the `extension LockManager: PanicLockHandling` at the end of the file. Keep it in this file, because it uses
  `private` members.
- 8b: `deleteKeychainItems(for:)` also deletes `account(slot, "mk.panic")`.
- 8c: the `guard let pin else { … }` branch of `setDecoyPIN(_:)` deletes `account(.decoy, "mk.panic")` before
  `decoyKeys = nil`.
- 8d: at the end of `setDecoyPIN(_:)`, after `decoyKeys = file`, refresh the panic copy if one exists.

Everything 8a uses exists with matching signatures:
- `account(_:_:)`, `readDecoyEscrow(primaryKey:)`, `establishSession(_:masterKey:requiresNewPIN:)`, `decoyKeys`, `hasDecoy`
- `KeychainStore.set/get/delete/exists`, `KeychainAccess.deviceOnly`, `VaultKeyFile.isOpened(by:)`, `MasterKey(rawRepresentation:)`
- `LockManagerError.notUnlocked/.unavailableInThisVault/.keyFileMissing`

`PanicLockHandling` is `@MainActor`, which matches `LockManager`.

You can skip this step and the app still builds and works. Panic then always plain-locks.

## Step 12. CI (`.github/workflows/sanctum.yml`) (harbor-mac, share-extension)

**12a.** Add the `harbor` job from INTEGRATION-harbor-mac.md §2 (runs `swift build`, `swift test` and a release build
in `sanctum/Harbor`).

**12b.** In "Build unsigned device .ipa", between `cp -R …Sanctum.app Payload/` and `zip`, add the ad-hoc `codesign
--entitlements` lines from INTEGRATION-share-extension.md §4. The job already exports `SANCTUM_BUNDLE_ID`, so
`group.${SANCTUM_BUNDLE_ID}` matches the `SANCTUM_APP_GROUP` from step 2a. Without this step, a sideloaded build never
gets the App Group.

## Step 13. Docs and decisions for the core owner

- `docs/HARBOR_PROTOCOL.md`: add the `GET /v1/vaults` row (INTEGRATION-harbor-mac.md §3). Both Harbor and the phone
  already implement it. Optionally also document the `vault=<uuid>` pairing query item and the rule that ids in SNX1
  headers are lowercase.
- File protection for unattended night mirroring: this is a security decision. See INTEGRATION-phone-harbor.md §8.
- README: add the share-sheet / free-Apple-ID notes (INTEGRATION-share-extension.md §5) and the Harbor install line
  (`Harbor/README.md`).
- Optional: move `MultiverseAXID` constants into `AXID` (INTEGRATION-multiverse.md §6).

## Step 14. Verify

- `cd sanctum/Harbor && swift build && swift test`. This is the first real compile of `HTTPServer.swift` against
  Network.framework.
- `xcodebuild test -scheme Sanctum …`. The new suites are `InboxTests` (including `InboxSharedVectorTests`),
  `ShareExtensionTests`, `MultiverseSessionTests`, `IntelligenceTests` and `DisguiseFunTests`.
- Cross-implementation check: `InboxSharedVectorTests.testOpensTheSharedVector` (phone) and
  `SNX1Tests.testOpensTheSharedVector` (Harbor) open the same 569-byte SNX1 blob. It was sealed independently with
  Python `cryptography` from fixed keys and nonce. If both pass, both sides follow the spec byte for byte.
- On a device:
  - pair with the QR from `harbor pair`, mirror once, then Restore from Mac on a fresh install
  - start a Night shift with Draw Things running, then Collect results
  - share a photo from Photos, unlock, and check it arrived; unlock the decoy and check nothing arrived
  - Clean Up and the Similar strip on a real library
  - calculator cover, panic face-down and shake, alternate icons
  - Bring to life with a cloud key

## Remaining risks (merged)

1. **Nothing has been compiled for iOS.** On Linux (Swift 6.0.3, with swift-crypto in place of CryptoKit), three
   things were compiled and tested:
   - Harbor's core, with a stub for `HTTPServer.swift`: all 80 tests pass.
   - The phone's `InboxContracts.swift`, unchanged apart from a shim for the App Group container call: its seal,
     header and shared-vector tests pass.
   - Harbor's SNX1 and the phone's `InboxSeal` sealing to and opening each other: they agree.

   The rest of the phone code has never been compiled. Expect small fixes:
   API spellings, `Sendable` warnings under minimal concurrency, and maybe a warning that a `PanicLockHandling` cast
   always succeeds once step 11 is in.
2. **ATS and raw Tailscale IPs.** Check on a device that `NSAllowsLocalNetworking` permits plain HTTP to `100.x.y.z`.
   If it doesn't, have Harbor print a MagicDNS host (`*.ts.net` is already excepted).
3. **App Group on sideloads.** It works only if the sideloader registers `group.<bundle id>`, and only with the CI
   codesign step (12b). A renamed bundle ID breaks the group. Each install uses 2 of the 10 free App IDs.
4. **Share-extension memory.** Sealing holds about three copies of an item in memory, and share extensions get far
   less memory than apps. Items over roughly 30–40 MB, and videos over 400 MB, are refused with "use Import in
   Sanctum". The real limit has not been measured on a device.
5. **FoundationModels.** It should weak-link automatically for the iOS 18 deployment target. If an iOS 18–25 device
   crashes at launch, add the `-weak_framework` flag (step 2b).
6. **Night-time mirror and file protection.** With `.complete` protection, a locked phone can't read its blobs. The
   mirror then catches up at the next unlock. Truly unattended nights need the decision in step 13.
7. **Inbox double import.** `runAfterUnlock` runs once per unlock, deletes each drop only after `add` succeeds, and
   leaves alone files sealed to another key. Nothing stops two runs at once. If the primary vault is locked and
   unlocked again while a large import is still running, the same drop could be imported twice. The window is
   small. A static in-flight flag in `InboxImporter` would close it.
8. **Untuned thresholds.** Similar-photo distance, the sharpness ranking, synonym distance, and panic gravity and shake
   g-forces were all chosen without real-device data.
9. **Disguise limits.** The Home Screen label still reads "Sanctum". UserDefaults keys and asset names reveal the
   feature to anyone inspecting the app container. A digits-only sum followed by "=" on the calculator counts as a
   PIN attempt.
10. **Privacy of cloud features.** Multiverse and Bring to life send photos only after per-photo consent and with EXIF
    and GPS stripped. Night shift stays on the user's own Mac. The cross-check read every log call in the staged
    phone code, `SanctumShare` and Harbor. They log counts, provider ids, error types and error descriptions (the
    descriptions marked `.private`). Harbor prints only a token fingerprint. Nothing logs prompts, images, tokens or
    keys.
