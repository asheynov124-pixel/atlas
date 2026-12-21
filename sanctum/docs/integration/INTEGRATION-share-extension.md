# Integration: share extension `SanctumShare`

With this extension, photos, videos and audio can go from any app's share sheet into the vault. The extension
seals each item on the phone with the slot's **inbox public key** (SNX1, `docs/HARBOR_PROTOCOL.md`) and
writes `<uuid>.snx` into the App Group inbox. It never holds a key that can open anything. The app imports the
drops the next time the primary vault is unlocked.

## 1. Files

| Path in the repo | Status |
|---|---|
| `SanctumShare/ShareViewController.swift` | final location (principal class, hosts SwiftUI) |
| `SanctumShare/ShareView.swift` | final location (card, aperture mark, ring, own colours) |
| `SanctumShare/ShareModel.swift` | final location (state + sequential sealing loop) |
| `SanctumShare/ShareSealer.swift` | final location (load → classify → seal → atomic write, off main) |
| `SanctumShare/ShareItemClassifier.swift` | final location (pure logic, also compiled into SanctumTests) |
| `SanctumShare/Info.plist` | final location (NSExtension dictionary, `SanctumAppGroup`) |
| `SanctumShare/SanctumShare.entitlements` | final location |
| `Staging/Sanctum/Sanctum.entitlements` | **move to** `Sanctum/Sanctum.entitlements` |
| `Staging/SanctumTests/ShareExtensionTests.swift` | **move to** `SanctumTests/ShareExtensionTests.swift` |
| `Staging/Sanctum/Core/Inbox/InboxContracts.swift` | moves to `Sanctum/Core/Inbox/InboxContracts.swift` (phone-harbor owns it) |

The extension compiles only `SanctumShare/*.swift` plus `Sanctum/Core/Inbox/InboxContracts.swift`. It uses
nothing else from the app. It needs `InboxSeal.seal`, `InboxHeader`, `AppGroup.publicKeyURL` and
`AppGroup.inboxDirectory`, so the phone-harbor implementation of `InboxSeal.seal` must be in place first.
The extension doesn't call `open`.

## 2. project.yml

**a) Project-level build setting** (under the top-level `settings: base:`, so both targets expand it):
```yaml
    SANCTUM_APP_GROUP: group.${SANCTUM_BUNDLE_ID}
```
(XcodeGen expands `${SANCTUM_BUNDLE_ID}` from the environment at generation time, as `scripts/generate.sh` and
both workflows already export it. With the default value this gives `group.app.sanctum.vault`.)

**b) `Sanctum` target.** Add the entitlements, the Info.plist key, and embed the extension:
```yaml
  Sanctum:
    # …existing keys…
    dependencies:
      - target: SanctumShare
        embed: true
    settings:
      base:
        PRODUCT_BUNDLE_IDENTIFIER: ${SANCTUM_BUNDLE_ID}
        INFOPLIST_FILE: Sanctum/Info.plist
        GENERATE_INFOPLIST_FILE: NO
        CODE_SIGN_ENTITLEMENTS: Sanctum/Sanctum.entitlements      # new
    info:
      path: Sanctum/Info.plist
      properties:
        # …existing properties…
        SanctumAppGroup: $(SANCTUM_APP_GROUP)                     # new
```
`Sanctum/Sanctum.entitlements` sits under the `Sanctum` source path. XcodeGen gives `.entitlements` files no
build phase, so it needs no exclude.

**c) New target** (add next to `Sanctum` under `targets:`):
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
Don't use an `info:` block here: it would regenerate `SanctumShare/Info.plist` and drop the NSExtension dictionary.
`CFBundleVersion` / `CFBundleShortVersionString` come from the same project-level `CURRENT_PROJECT_VERSION` /
`MARKETING_VERSION` the app uses, so they always match (App Store validation requires that). This includes the
TestFlight workflow's `CURRENT_PROJECT_VERSION=${{ github.run_number }}` override, which applies to every target.

**d) `SanctumTests` target.** Compile the pure classifier into the test bundle so it can be unit-tested:
```yaml
  SanctumTests:
    type: bundle.unit-test
    platform: iOS
    sources:
      - path: SanctumTests
      - path: SanctumShare/ShareItemClassifier.swift     # new
```
(No name clashes: the app has no `ShareItemClassifier`, `ShareItemChoice`, `ShareItemVerdict` or `ShareLimits`.
If an app agent ever adds one of those names, rename it in `SanctumShare/` instead.)

No scheme change is needed: the `Sanctum` scheme builds the extension through the dependency.

## 3. What the app must do (phone-harbor's inbox hook; confirm it covers these)

The extension relies on two app-side behaviours. Both belong to the phone-harbor agent:
`InboxImporter.runAfterUnlock(store:)` in `Staging/Sanctum/Core/Inbox/InboxImporter.swift` already publishes the
primary key and imports local `*.snx` drops for the primary slot only. **The share extension needs no extra app hook.**
Once that hook is wired into `AppModel` per phone-harbor's integration file, check that it still does the following:
1. **Publish the key.** After the **primary** slot unlocks, write `VaultKeyFile.intruderPublicKey` (raw 32 bytes)
   to `AppGroup.publicKeyURL`, atomically. Skip the write if the bytes are unchanged. **Never write the decoy slot's key**:
   drops sealed to it would open in the decoy vault. If no key file exists, the extension shows
   "Open Sanctum once to finish setup".
2. **Drain the inbox.** After the primary slot unlocks, open every `AppGroup.inboxDirectory/*.snx` with the slot's
   inbox private key. Import each one with `VaultStore.add(data:metadata:)`, using
   `ImportMetadata(kind: MediaKind(rawValue: header.kind) ?? .photo, uti: header.uti, source: .files, createdAt: header.createdAt, originalFilename: header.filename)`.
   Delete the file only after the import succeeds. When the decoy is unlocked, do nothing: leave the files alone.
   Then show a toast, e.g. `app.showToast("3 items arrived from the share sheet")`.

For large drops (up to 400 MB of video), importing via `VaultStore.add(fileAt:metadata:)` from a temp file in
`tmp/sanctum-plain/` uses less memory than `add(data:)`, if the importer can stream the opened payload to disk.

## 4. CI: unsigned .ipa must carry entitlements for sideloading

`sanctum.yml` builds the device app with `CODE_SIGNING_ALLOWED=NO`, so the binaries carry **no entitlements**.
Sideloadly and AltStore take the entitlements from the binary they re-sign. Without them, neither the app nor the
extension gets the App Group, and the share sheet stays at "Open Sanctum once to finish setup" forever. In the
"Build unsigned device .ipa" step, after `cp -R …Sanctum.app Payload/` and before zipping, add:
```bash
GROUP="group.${SANCTUM_BUNDLE_ID}"
cat > "$RUNNER_TEMP/groups.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>com.apple.security.application-groups</key><array><string>$GROUP</string></array>
</dict></plist>
EOF
# Ad-hoc sign inside-out so the entitlements are embedded; the sideloader re-signs with the user's Apple ID.
codesign --force --sign - --entitlements "$RUNNER_TEMP/groups.plist" Payload/Sanctum.app/PlugIns/SanctumShare.appex
codesign --force --sign - --entitlements "$RUNNER_TEMP/groups.plist" Payload/Sanctum.app
codesign -d --entitlements - Payload/Sanctum.app/PlugIns/SanctumShare.appex
```
The simulator build and tests need nothing: the Simulator doesn't enforce App Group entitlements.

## 5. README note (sideloading with a free Apple ID)

> **Share sheet ("Send to Sanctum")**
> Sanctum includes a share extension, so you can send photos and videos from Photos, Files, Messages or any other app
> straight into the vault. Items are encrypted on the phone before they're saved and appear the next time you
> unlock. The originals stay where they were. Open and unlock Sanctum once after installing, or the share sheet asks you to.
>
> With a **free Apple ID** (AltStore / Sideloadly / Xcode personal team):
> - The extension needs its own App ID. Each install of Sanctum uses **2 of your 10 App IDs per 7 days** (app + share
>   extension). If you hit the limit, wait for older App IDs to expire, or have Sideloadly strip the extension
>   (Advanced Options) to install without it.
> - The app and the extension talk through an **App Group** (`group.<bundle id>`). App Groups work on free accounts,
>   but the sideloader must register the group. If the share sheet keeps saying "Open Sanctum once to finish setup"
>   even after you've unlocked the app, the group wasn't granted. Reinstall with the latest AltStore/Sideloadly and
>   keep the bundle ID unchanged.
> - Videos over 400 MB, and anything the share sheet can't hold in memory (roughly 30–40 MB), say *"Too large for the
>   share sheet — use Import in Sanctum"*. Use Import inside the app for those.
> - Everything still expires after 7 days with a free Apple ID; refresh as usual.

## 6. Tests

`SanctumTests/ShareExtensionTests.swift`:
- `ShareItemClassifierTests` checks type choice (HEIC > JPEG > other images, GIF kept as GIF, movie vs Live Photo
  still, m4a = audio, generic files, text rejected), extension classification, the 400 MB / 512 MiB / memory-budget
  verdicts, filenames and the count summary.
- `ShareDropRoundTripTests` seals a drop exactly as the extension does and opens it with `InboxSeal.open`.
  It needs phone-harbor's implementation.

Manual check on a device: share 1 photo from Photos, then 5 mixed items from Files, a 500 MB video (expect the
too-large note), and a PDF (expect "skipped"). Then unlock Sanctum and confirm the items arrived with their capture dates.
Lock, unlock with the decoy PIN, and confirm nothing was imported there.
