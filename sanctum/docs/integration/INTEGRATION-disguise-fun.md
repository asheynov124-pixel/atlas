# Integration: disguise-fun

This feature has four parts:

- **Alternate icons.** Calculator, Notes and Compass looks, plus a picker in Settings.
- **Calculator cover.** A working calculator shows in place of the lock screen. Type the PIN and press = to unlock, or hold the display for 2 s to get the real lock screen with Face ID.
- **Panic.** Turning the phone face down or shaking it either locks Sanctum or swaps to the decoy vault.
- **✦ Bring to life.** Turns a photo into a looping 5–8 s video using a cloud video service.

Everything new compiles on its own. The only core changes are the hooks below. Each hook calls one entry view or one function.

## 1. Files

| Staging path | Final path |
|---|---|
| `Staging/Sanctum/UI/Disguise/DisguiseSettings.swift` | `Sanctum/UI/Disguise/DisguiseSettings.swift` |
| `Staging/Sanctum/UI/Disguise/CalculatorEngine.swift` | `Sanctum/UI/Disguise/CalculatorEngine.swift` |
| `Staging/Sanctum/UI/Disguise/CalculatorCoverView.swift` | `Sanctum/UI/Disguise/CalculatorCoverView.swift` (also holds `DisguisedLockScreen`, `DisguiseShieldView`) |
| `Staging/Sanctum/UI/Disguise/AppIconPicker.swift` | `Sanctum/UI/Disguise/AppIconPicker.swift` |
| `Staging/Sanctum/UI/Disguise/DisguiseSettingsView.swift` | `Sanctum/UI/Disguise/DisguiseSettingsView.swift` (also holds `DisguiseSettingsSection`) |
| `Staging/Sanctum/UI/Disguise/PanicSettingsView.swift` | `Sanctum/UI/Disguise/PanicSettingsView.swift` |
| `Staging/Sanctum/Core/Panic/PanicController.swift` | `Sanctum/Core/Panic/PanicController.swift` |
| `Staging/Sanctum/UI/BringToLife/BringToLifeSheet.swift` | `Sanctum/UI/BringToLife/BringToLifeSheet.swift` (also holds `BringToLifeButton`) |
| `Staging/SanctumTests/DisguiseFunTests.swift` | `SanctumTests/DisguiseFunTests.swift` |
| `Staging/Resources/AlternateIcons/Calculator.appiconset` | `Sanctum/Resources/Assets.xcassets/Calculator.appiconset` |
| `Staging/Resources/AlternateIcons/Notes.appiconset` | `Sanctum/Resources/Assets.xcassets/Notes.appiconset` |
| `Staging/Resources/AlternateIcons/Compass.appiconset` | `Sanctum/Resources/Assets.xcassets/Compass.appiconset` |
| `Staging/Resources/AlternateIcons/IconPreview{Classic,Calculator,Notes,Compass}.imageset` | `Sanctum/Resources/Assets.xcassets/` (all four) |
| `Staging/Resources/AlternateIcons/Classic.appiconset` | **do not copy**. It is a byte-identical copy of `AppIcon`, kept only for reference. |
| `scripts/make_alt_icons.py` | already final. It regenerates every file above (`python3 scripts/make_alt_icons.py`, needs Pillow). |

XcodeGen picks up the Swift files from the `Sanctum` and `SanctumTests` source folders. No new target is needed.

## 2. project.yml and assets

Add one build setting to the **Sanctum** target (under `targets: Sanctum: settings: base:`):

```yaml
        ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES: "Calculator Notes Compass"
```

actool then compiles the three sets as alternate icons and merges `CFBundleIcons` / `CFBundleAlternateIcons`
(including the `~ipad` variants) into the built Info.plist, so **no Info.plist edit** is needed. The names must
match the `.appiconset` folder names and `AlternateAppIcon.iconName` ("Calculator", "Notes", "Compass").
If a future Xcode ignores that setting, `ASSETCATALOG_COMPILER_INCLUDE_ALL_APPICON_ASSETS: YES` is the fallback.

No new usage strings are needed either. `CMMotionManager` device motion doesn't need `NSMotionUsageDescription`,
which only covers activity and pedometer data.

## 3. AppSheet case — `Sanctum/App/AppContracts.swift`

```swift
enum AppSheet: Identifiable, Equatable {
    case importer
    case camera
    case settings
    case editor(UUID)
    case studioComposer(UUID?)
    case bringToLife(UUID)                       // ← add: "✦ Bring to life" for a photo
    var id: String {
        switch self {
        …existing cases…
        case .bringToLife(let id): return "bring-to-life-\(id.uuidString)"   // ← add
        }
    }
}
```

## 4. Presentation — `Sanctum/App/MainTabsView.swift`

It's a normal sheet, not a full-screen cover.

**4a.** In `isCover(_:)`, add `.bringToLife` to the `false` line:

```swift
        case .importer, .settings, .bringToLife: return false
```

(If other features have already added cases there, such as `.nightShift`, keep them. Only append `.bringToLife`.)

**4b.** In the `.sheet(item: sheetBinding)` switch, before `default:`:

```swift
            case .bringToLife(let id):
                BringToLifeSheet(itemID: id, slot: vaultSlot)
                    .presentationDetents([.large])
                    .presentationDragIndicator(.visible)
```

## 5. Viewer button — `Sanctum/UI/Viewer/ViewerChrome.swift` and `MediaViewer.swift`

The bottom bar has no room for a seventh round button, so the viewer shows a small **"✦ Bring to life"** glass
pill just above the bar, for photos and Live Photos only.

**5a.** Add the action (top of `ViewerChrome.swift`; keep any cases other features added, e.g. `.multiverse`):

```swift
enum ViewerAction {
    case share, favorite, edit, studio, bringToLife, info, delete, restore, deleteForever
}
```

**5b.** In `ViewerBottomBar.body`, wrap the existing `HStack` in a `VStack` and put the pill on top. The modifiers
that sit on the `HStack` today (`.disabled`, `.padding`, `.background`) move to the `VStack`, unchanged:

```swift
    var body: some View {
        VStack(alignment: .trailing, spacing: 12) {                                   // ← add
            if context == .standard, BringToLifeButton.canBringToLife(item) {          // ← add
                BringToLifeButton { onAction(.bringToLife) }                           // ← add
            }                                                                         // ← add
            HStack(spacing: 0) {
                …existing switch, unchanged…
            }
        }                                                                             // ← add
        .disabled(isBusy)
        .padding(.horizontal, Theme.gutter)
        .padding(.bottom, 6)
        .background(alignment: .bottom) { …unchanged… }
    }
```

**5c.** In `MediaViewer.perform(_:on:)`, next to `.studio`:

```swift
        case .studio:
            app.sheet = .studioComposer(item.id)
        case .bringToLife:                        // ← add
            app.sheet = .bringToLife(item.id)     // ← add
```

The viewer is pushed on a NavigationStack, so this sheet is presented from MainTabsView without conflicting with
anything. Videos, GIFs, audio and trashed items never show the pill. If the sheet is opened for one anyway, it says
"Bring to life works with photos."

## 6. Lock screen ↔ calculator cover, shield, panic — `Sanctum/App/RootView.swift`

**6a.** In `content`, show the disguise gate for the locked phase:

```swift
        case .locked:
            DisguisedLockScreen()          // was: LockScreenView()
```

`DisguisedLockScreen` shows `CalculatorCoverView` when `disguise.calculatorCover` is on. It shows `LockScreenView`
when the cover is off, or after a 2 s hold on the display. It returns to the calculator whenever the app goes to
the background. While the cover is up, LockScreenView isn't on screen, so it doesn't auto-prompt for Face ID. That
is intentional.

**6b.** Replace the shield so the app switcher never shows the Sanctum mark while disguised:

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

(`showsShield` is unchanged. The locked phase has no shield, and the calculator is already what's on screen there.)

**6c.** Install the panic monitor once, as the last modifier on the RootView `ZStack` (after `.onAppear { … }`):

```swift
        .sanctumPanicMonitor()
```

This modifier starts device-motion updates only while the vault is unlocked, the scene is active, and a panic
trigger is on. It also watches the settings, so nothing else needs to call it.

**Optional (UIKit shake):** `PanicDetectingWindow` turns the system shake into `Notification.Name.sanctumPanic`. SwiftUI's
`WindowGroup` makes its own windows, so the subclass only applies if the app ever adopts a UIKit scene delegate.
To use it, in `scene(_:willConnectTo:options:)`:
`let window = PanicDetectingWindow(windowScene: windowScene); window.rootViewController = UIHostingController(rootView: …); window.makeKeyAndVisible()`.
Without it, the CoreMotion shake detector in `PanicController` covers shakes on its own. Both paths are debounced
together (3 s).

## 7. Settings rows — `Sanctum/UI/Settings/SettingsView.swift`

Inside `SettingsList.body`, add the section to the primary-only block. The decoy vault must not see or change the
disguise settings:

```swift
            if isPrimarySlot {
                SecuritySettingsSection()
                DisguiseSettingsSection()        // ← add: "Disguise" and "Panic" rows
            }
```

`DisguiseSettingsSection` is a `Section` holding two `NavigationLink`s, to `DisguiseSettingsView` (cover toggle and
icon picker) and to `PanicSettingsView`. It uses the existing `SettingsLabel` and `Eyebrow`.

## 8. LockManager additions — `Sanctum/Core/Security/LockManager.swift`

The decoy panic needs the decoy master key without a PIN. A copy is kept in the Keychain as
`<prefix>decoy.mk.panic`, using `.deviceOnly` (AfterFirstUnlockThisDeviceOnly). That copy never syncs and never
leaves this phone. It is only created when the user picks "Switch to the decoy vault" in Panic settings, from the
primary vault. It opens only the decoy, never the real vault.

**8a.** At the end of the file (after the closing brace of `LockManager`), add this extension. It uses LockManager's
`private` members, which Swift allows for an extension in the same file:

```swift
// MARK: - Panic decoy (disguise-fun)

extension LockManager: PanicLockHandling {
    private var panicDecoyAccount: String { account(.decoy, "mk.panic") }

    /// A panic copy of the decoy key exists (never prompts).
    var isPanicDecoyEnabled: Bool {
        hasDecoy && KeychainStore.exists(account: panicDecoyAccount)
    }

    /// Stores the decoy master key (from the primary-held escrow) for PIN-less panic unlocks. Primary vault only.
    func enablePanicDecoy() throws {
        guard let current = session else { throw LockManagerError.notUnlocked }
        guard current.slot == .primary else { throw LockManagerError.unavailableInThisVault }
        guard let decoyMasterKey = readDecoyEscrow(primaryKey: current.masterKey) else {
            throw LockManagerError.keyFileMissing
        }
        try KeychainStore.set(decoyMasterKey.rawRepresentation, account: panicDecoyAccount, access: .deviceOnly)
    }

    func disablePanicDecoy() {
        KeychainStore.delete(account: panicDecoyAccount)
    }

    /// Opens the decoy from the panic copy. Synchronous inside (no await before `establishSession`), so the
    /// lock screen PanicController just showed is never rendered.
    func unlockDecoyForPanic() async -> Bool {
        guard let decoy = decoyKeys,
              let raw = try? KeychainStore.get(account: panicDecoyAccount),
              let masterKey = try? MasterKey(rawRepresentation: raw),
              decoy.isOpened(by: masterKey) else { return false }
        establishSession(.decoy, masterKey: masterKey, requiresNewPIN: false)
        return true
    }
}
```

(`KeychainStore.get` with no prompt never blocks on UI for a `.deviceOnly` item, so the main-actor call is fine.
`isOpened(by:)` is one ChaChaPoly open and a Curve25519 key parse, well under a millisecond.)

**8b.** In `deleteKeychainItems(for:)`, add one line. It covers `setUp` and `eraseEverything`:

```swift
        KeychainStore.delete(account: account(slot, "mk.panic"))
```

**8c.** In `setDecoyPIN(_:)`, in the `guard let pin else { … }` branch (removing the decoy), add before `decoyKeys = nil`:

```swift
            KeychainStore.delete(account: account(.decoy, "mk.panic"))
```

**8d.** At the very end of `setDecoyPIN(_:)`, after `decoyKeys = file`, refresh the panic copy if it exists. A fresh
decoy has a new key, and a re-keyed one keeps the same key:

```swift
        if KeychainStore.exists(account: account(.decoy, "mk.panic")) {
            try? KeychainStore.set(decoyMasterKey.rawRepresentation, account: account(.decoy, "mk.panic"),
                                   access: .deviceOnly)
        }
```

`PanicController` finds the handler with `(app.lock as AnyObject) as? any PanicLockHandling`. Until 8a is in, the
cast fails, the decoy option shows "Set up a decoy PIN in Security first", and a panic just locks. So the feature
compiles and works before this step.

## 9. Behaviour notes for reviewers

- **Calculator PIN entry.** A run of 4–12 digits typed with nothing else since the last clear or "=" (no
  operator, decimal, sign or percent), then "=", is tried as the PIN through `app.lock.unlock(pin:)`. On
  `.success` the cover calls `await app.didUnlock()`. A wrong PIN only shows the number. No PIN is tried during
  an active lockout or while a check is running. Digits past the 9-digit display still count, so 10–12-digit
  PINs work.
- **Panic.** Face down means gravity z > 0.9 for 0.6 s. It starts disarmed and re-arms only after the phone has
  been face up (z < 0.5), so a phone already lying face down never fires. Shake means three user-acceleration
  peaks above 2.2 g within 0.9 s. Triggers are debounced by 3 s. The only feedback is a soft haptic at intensity
  0.5, and `lockNow()` runs with animations disabled. The decoy action does nothing when the decoy is already
  open. It falls back to plain lock when no decoy or no panic key exists. The existing vault setting
  `lockWhenFaceDown` is honoured as a face-down trigger that always locks.
- **Bring to life.** Providers are `StudioProviders.all(for: slot)` (the open vault) filtered by `isReady()` and by having an `.imageToVideo`
  model. The order is xai, then gemini, then openai, then the rest. Today that means Grok Imagine, Gemini, and
  ElevenLabs (Veo); OpenAI currently has no video model, so it never appears. A "Change" menu appears when more
  than one is ready. The photo is redrawn as a JPEG (long edge ≤ 1536 px), which also drops EXIF and GPS.
  The result plays muted, in a loop, from `tmp/sanctum-plain/bring-to-life/<uuid>.<ext>` (complete file
  protection). That file is deleted when the sheet closes, on "Try another", and on lock. Keep calls
  `store.add(data:metadata:)` with `kind: .video`, `uti: "public.mpeg-4"` (or QuickTime if the provider says so),
  `source: .studio`, and `GenerationMeta(parentItemID: <photo id>)`. The parameters are capability, preset,
  durationSeconds, locality and aspect. Nothing is logged.

## 10. Open risks

1. **Calculator attempts count.** A digit-only sum like "1234 =" is a real PIN attempt. It moves toward lockout
   and can take a break-in photo, which is the point for an intruder, but an owner doing arithmetic can trip it.
   The Disguise footer says so.
2. **Discoverability of the feature.** UserDefaults keys (`disguise.calculatorCover`, `panic.*`) and the asset
   names reveal the feature to anyone who inspects the app container or the binary. The cover hides Sanctum from
   a glance, not from forensics.
3. **Home Screen label.** The label under the icon still reads "Sanctum", because iOS doesn't let apps rename
   themselves. iOS also shows "You have changed the icon for 'Sanctum'" after each switch. The settings footer
   explains both and suggests a folder or the App Library.
4. **Panic decoy key at rest.** The panic decoy key lives in the Keychain with AfterFirstUnlockThisDeviceOnly.
   Someone who gets the unlocked phone and Keychain access can open the decoy without its PIN. That is acceptable,
   since the decoy is the "safe" vault, but it is a real reduction in its protection. After a backup restore, the
   key can be stale: `unlockDecoyForPanic` then returns false and the panic just shows the lock screen.
   Re-selecting the decoy action fixes it.
5. **The decoy swap isn't instant.** After the swap, the decoy index decrypts (`.opening` shows `SplashView` with the
   Sanctum mark for a moment), and the phase change from main to opening uses RootView's normal spring.
6. **Battery and false triggers.** Device motion at 30 Hz runs only while unlocked, in front, and with a trigger on.
   Jogging with the app open could reach 2.2 g peaks.
7. **Async hop.** `unlockDecoyForPanic` is declared `async` per the contract. Its body must stay free of `await`
   before `establishSession`, or the lock screen could render for a frame and auto-prompt Face ID.
8. **Video formats.** Each provider's `StudioOutput.uti` for video hasn't been checked on a device. Keep stores
   QuickTime when the output conforms to `.quickTimeMovie`, and `public.mpeg-4` otherwise.
9. **Untested build.** This was written without a Swift compiler. Expect possible small fixes on the first CI
   build.
