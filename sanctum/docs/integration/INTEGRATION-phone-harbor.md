# Integration: phone-harbor (Mac Mirror, Night shift, Sealed Inbox, Restore from Mac)

Everything new is under `Staging/`. Nothing in `Sanctum/`, `SanctumTests/` or `project.yml` was edited.
Each step below is one small hook. Written and reviewed without a Swift compiler: build once on macOS CI
and fix whatever the compiler finds before shipping.

## 1. Move the files

| Staging path | Final path |
|---|---|
| `Staging/Sanctum/Core/Inbox/InboxContracts.swift` | `Sanctum/Core/Inbox/InboxContracts.swift` (**replaces** the contract stub; same type names and signatures) |
| `Staging/Sanctum/Core/Inbox/InboxImporter.swift` | `Sanctum/Core/Inbox/InboxImporter.swift` |
| `Staging/Sanctum/Core/Harbor/HarborClient.swift` | `Sanctum/Core/Harbor/HarborClient.swift` |
| `Staging/Sanctum/Core/Harbor/MirrorEngine.swift` | `Sanctum/Core/Harbor/MirrorEngine.swift` |
| `Staging/Sanctum/Core/Harbor/NightShiftClient.swift` | `Sanctum/Core/Harbor/NightShiftClient.swift` |
| `Staging/Sanctum/UI/Harbor/HarborPairingPanel.swift` | `Sanctum/UI/Harbor/HarborPairingPanel.swift` |
| `Staging/Sanctum/UI/Harbor/MacMirrorView.swift` | `Sanctum/UI/Harbor/MacMirrorView.swift` |
| `Staging/Sanctum/UI/Harbor/NightShiftView.swift` | `Sanctum/UI/Harbor/NightShiftView.swift` |
| `Staging/Sanctum/UI/Harbor/RestoreFromMacView.swift` | `Sanctum/UI/Harbor/RestoreFromMacView.swift` |
| `Staging/SanctumTests/InboxTests.swift` | `SanctumTests/InboxTests.swift` |

`project.yml` sources are folder-based, so the new folders are picked up by `xcodegen generate`.
If the share-extension feature compiles `InboxContracts.swift` into its extension target too, keep doing
so: the file still imports only Foundation and CryptoKit.

## 2. AppModel: inbox import and mirror catch-up after unlock

`Sanctum/App/AppContracts.swift`, in `private func openSession(startBackgroundWork:)`, right after

```swift
        await importIntruderPhotos(into: store)
        updateShield()
```

add (non-blocking: the network part never delays the library appearing):

```swift
        Task { [weak self] in
            let collected = await InboxImporter.runAfterUnlock(store: store)
            guard let self, self.store === store else { return }
            if collected > 0 {
                self.showToast(collected == 1 ? "1 item arrived in your vault" : "\(collected) items arrived in your vault")
            }
            await MirrorEngine.shared.mirrorIfDue(store: store)
        }
```

`runAfterUnlock` publishes the primary slot's inbox public key to the App Group (for the share extension),
imports `AppGroup/Inbox/*.snx`, and, when a Mac is paired, collects Night shift results from Harbor.
It does nothing remote for the decoy slot unless that slot was itself mirrored. `mirrorIfDue` only runs
when "Mirror automatically at night" is on, and only for the primary slot.
(If `store` is not a class reference in this codebase, compare `self.store?.session.directory == store.session.directory` instead of `===`.)

Optional: `LockManager.inboxKeys()` is **not** needed. `InboxKeys.forSession(_:)` derives the inbox key
pair from `VaultKeyFile` + `session.masterKey` (the intruder key pair, as the inbox contract specifies).
If you prefer the lock manager to own it, add:

```swift
func inboxKeys() -> (publicKey: Data, privateKey: Curve25519.KeyAgreement.PrivateKey)? {
    guard let session else { return nil }
    return InboxKeys.forSession(session)
}
```

## 3. Settings row: Mac Mirror

`Sanctum/UI/Settings/SettingsView.swift`, in the `List`, after `BackupSettingsSection(store: store)` add
`macMirrorSection`, and add this section next to the others:

```swift
    private var macMirrorSection: some View {
        Section {
            NavigationLink {
                MacMirrorView(slot: store.session.slot)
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

(Show it for the decoy too if you like: the mirror is per slot, with its own Mirror ID.)

## 4. Onboarding: Restore from your Mac

`Sanctum/UI/Onboarding/OnboardingView.swift`:

- add `@State private var isRestoringFromMac = false`
- under the "Restore from a backup" button in the welcome step add

```swift
            Button("Restore from your Mac") {
                isRestoringFromMac = true
            }
            .buttonStyle(SanctumButtonStyle(kind: .plain))
            .frame(maxWidth: .infinity)
            .accessibilityIdentifier("onboarding.restoreFromMac")
```

- next to `.sheet(item: $backupToRestore)` add

```swift
        .sheet(isPresented: $isRestoringFromMac) {
            RestoreFromMacView()
        }
```

`RestoreFromMacView` follows `RestoreBackupSheet` exactly at the end: `lock.reloadState()`, then
`lock.unlock(recoveryKey:)`, then `isCompletingOnboarding = false`, dismiss, `didUnlock()`.
It refuses to install when `<root>/primary/keys.json` already exists.

## 5. Night shift entry from a library selection

`Sanctum/App/AppContracts.swift` → `enum AppSheet`:

```swift
    case nightShift([UUID])     // restyle on the paired Mac overnight
```
and in `var id`: `case .nightShift: return "nightshift"`.

`Sanctum/App/MainTabsView.swift`:
- `isCover`: add `.nightShift` to the `return false` line: `case .importer, .settings, .nightShift: return false`
- in `.sheet(item: sheetBinding)` add
```swift
            case .nightShift(let ids):
                NightShiftView(itemIDs: ids, slot: vaultSlot)
```

`Sanctum/UI/Library/MediaSelectionActions.swift`:
- `enum MediaSelectionAction`: add `case nightShift`
- `title`: `case .nightShift: return "Restyle on your Mac"`
- `symbol`: `case .nightShift: return "moon.stars"`
- `perform` (in `MediaSelectionActionsModifier`): `case .nightShift: app.sheet = .nightShift(ids); endSelection()`

`Sanctum/UI/Library/LibraryView.swift`: add `.nightShift` to `selectionActions`
(today `[.share, .addToAlbum, .favorite, .export, .trash]`; becomes `[.share, .addToAlbum, .favorite, .nightShift, .export, .trash]`).

NightShiftView works unpaired too: it offers a "Pair your Mac" link to MacMirrorView.
Opening it with an empty list (`NightShiftView(itemIDs: [])`) shows only job status and "Collect results",
which suits a Studio entry point if you want one.

## 6. Background mirror registration

`Sanctum/App/SanctumApp.swift`, add an initialiser (registration must happen before launch finishes):

```swift
    init() {
        MirrorBackground.register(slotDirectory: {
            FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
                .appendingPathComponent("Vaults", isDirectory: true)
                .appendingPathComponent("primary", isDirectory: true)
        })
    }
```

This mirrors `LockManager.defaultRootDirectory()` (Application Support/Vaults) + `VaultSlot.primary.rawValue`.
If the root ever becomes configurable, expose `LockManager.defaultRootDirectory()` as `static` internal and use it.

`Sanctum/App/AppContracts.swift`, in `scenePhaseChanged(to:)`, `case .background:` add one line:

```swift
            MirrorBackground.scheduleIfEnabled()
```

## 7. Info.plist (project.yml → targets.Sanctum.info.properties)

```yaml
        BGTaskSchedulerPermittedIdentifiers: [app.sanctum.mirror]
        UIBackgroundModes: [processing]
```

ATS is already set (`NSAllowsLocalNetworking: true`, `ts.net` exception). Pairing links with a
MagicDNS host (`*.ts.net`) are covered. **Verify on a device** that plain HTTP to a raw Tailscale IP
(`100.x.y.z`) is allowed by `NSAllowsLocalNetworking`; if it is not, prefer MagicDNS names in Harbor's
pairing QR (Harbor can emit `host=<machine>.<tailnet>.ts.net`). Consider updating
`NSLocalNetworkUsageDescription` to mention "your Mac's encrypted mirror (Harbor)".
`NSCameraUsageDescription` already covers the QR scanner.

## 8. File protection (recommendation, security decision for the core owner)

Blobs are written with `.complete` protection, so a night-time `BGProcessingTask` (phone locked, on the
charger) cannot read them; the mirror then uploads only what it can read, counts the rest as
`skippedLockedFiles`, never deletes anything on the Mac because of it, and step 2's `mirrorIfDue`
finishes the job at the next unlock. For truly unattended nights, store blobs and `index.snc` with
`completeUntilFirstUserAuthentication` (they are already AES-GCM ciphertext under the master key, so the
difference is only the second, OS-level layer while locked). Restore installs files with that class.

## 9. Proposed Harbor protocol additions (Mac side)

- `GET /v1/vaults` → `{"vaults":[{"id":"<uuid>","files":N,"bytes":N,"updatedAt":"ISO-8601"}]}`.
  The phone treats 404/405/501 as "not supported" and falls back to typing the Mirror ID.
- Optional `vault=<uuid>` query item in `sanctum-harbor://pair?...` so a pairing QR shown in "Restore"
  mode pre-fills the mirror.
- Night shift result headers: `generation` as a JSON object (numbers allowed in `parameters`,
  `createdAt` optional), `source: "studio"`, `parentItemID` = the job item id.

## 10. Share extension contract (for the share-extension feature)

Write each drop atomically as `<uuid>.snx` into `AppGroup.inboxDirectory`, sealed with
`InboxSeal.seal(payload:header:recipientPublicKey:)` to the raw 32 bytes in `AppGroup.publicKeyURL`.
Headers claiming `source` `intruder` or `demo` are imported as `files`. Files sealed to a different key are
left in place (they may belong to a slot that is not open), malformed files are deleted.

## 11. Tests

`SanctumTests/InboxTests.swift`: SNX1 round trip and spec-level byte layout (independent HKDF + AES-GCM
open), tamper rejection (ciphertext, tag, ephemeral key, magic, truncation, wrong key), sliced input,
header JSON with embedded generation object, Mac-style headers, metadata mapping safety, pairing-link
parsing, path rules, mirror planning (order and deletion safety), next-night scheduling.
`InboxSharedVectorTests` opens a fixed SNX1 blob. The blob was sealed independently with Python `cryptography`, and
Harbor's `SNX1Tests.testOpensTheSharedVector` opens the same bytes, so the two sides are checked against each other.
