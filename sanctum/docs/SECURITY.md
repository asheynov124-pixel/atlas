# Sanctum security notes

This document describes what Sanctum protects, how unlocking works, what the first security audit
(`docs/AUDIT-1.json`, security group) changed, and what is still known to be weak. Keep it current
when the design changes.

## Threat model

Sanctum tries to protect the photos and videos in a vault against:

- **Someone holding the unlocked or locked phone** who does not know the PIN. They can guess PINs on the
  lock screen and may change the date and time in Settings.
- **Forensic extraction from a locked phone** after the first unlock since boot (AFU). Key material that a
  PIN guess needs is not readable while the phone is locked.
- **A copy of the app container or of an exported backup.** Everything in it is ciphertext. A backup
  opens only with the Recovery Key that was current when it was made.
- **Coercion.** A decoy PIN opens a separate, believable vault. Face ID always opens the real vault.

Out of scope: a compromised or jailbroken device, someone who already knows the PIN or Recovery Key,
an attacker who can enrol their own face *and* knows the iPhone passcode (see Known limitations), and
side channels beyond PIN-check timing.

## Unlock ladder

Every rung unwraps the slot's 256-bit MasterKey. Blobs, the index and the intruder private key are all
derived from or sealed by it.

1. **Face ID / Touch ID**: a MasterKey copy in the Keychain with `SecAccessControl(.biometryCurrentSet)`,
   `WhenPasscodeSetThisDeviceOnly`. Changing the enrolled faces or fingers invalidates it, and Sanctum then
   turns Face ID off and tells the owner instead of re-creating the copy (CK-2).
2. **PIN**: a `KeyEnvelope` in `keys.json` (NSFileProtectionComplete). The wrapping key is
   PBKDF2-SHA256(PIN, salt, calibrated iterations ≥ 310k) mixed by HKDF with a 32-byte device-bound pepper,
   which lives in the Keychain as `WhenUnlockedThisDeviceOnly`. Every check runs two full derivations
   (CK-4, LOCK-08).
3. **iPhone passcode** (optional): a MasterKey copy with `.devicePasscode` access control. After it is
   used, the app asks for a new PIN.
4. **Recovery Key**: plain AES-GCM under `RecoveryKey.wrappingKey`, so it is not device-bound and also opens
   backups. After it is used, the app asks for a new PIN.

**Lockout.** After 5 wrong PINs: 1 min, then 5 min, 15 min, and 1 h from the 8th on. The counter and the
remaining time are persisted. Every PIN check that reaches the key derivation is counted as a wrong PIN, and at the
threshold the lockout is anchored, *before* the derivation starts (LOCK-14). Only a **primary** unlock clears the
counter and the lockout. A decoy unlock takes back only the charge of its own check, never earlier failures. A check
that is interrupted (backgrounded, screen recording, phone locking, `lock()`) or whose process is killed stays
counted, even if the PIN was right.

## What the audit changed

| Finding | Change | Where |
|---|---|---|
| CK-1, LOCK-03 | A decoy unlock no longer resets `failedAttempts` or the lockout. Only a primary unlock by any rung clears them. The decoy PIN is also refused during a lockout. | `LockManager.establishSession`, `unlock(pin:)` |
| CK-2 | The biometric copy uses `.biometryCurrentSet`. When it is stored, the enrolment fingerprint is recorded (`LAContext.domainState.biometry.stateHash`; earlier builds stored `evaluatedPolicyDomainState`, which is still read once to compare). After every primary unlock `BiometricRenewalPolicy` decides: if the recorded and current fingerprints differ, or the copy is missing and the enrolment can't be shown to be unchanged, the copy is deleted, Face ID turns off (`biometricWanted` is cleared) and a one-time notice says "Face ID was turned off because the faces enrolled on this iPhone changed. Turn it on again in Settings." The same happens when a Face ID unlock finds the item gone. The copy is never re-created silently after an enrolment change. Only an older `.biometryAny` copy whose enrolment is unchanged (or unknown, see below) is moved to `.biometryCurrentSet` without asking. | `LockManager.unlockWithBiometrics`, `renewBiometricCopyIfNeeded`, `BiometricRenewalPolicy`, `RootView` (notice) |
| CK-3, DL-6 | Replacing the Recovery Key now has two phases. `makeRecoveryKeyCandidate()` writes nothing. The UI shows the key and requires the same hold-and-type check as onboarding. Only then does `commitRecoveryKey(_:)` write the envelope. A lock in between throws the candidate away, and the old key keeps working. The confirmation dialog, the key screen and the follow-up sheet say plainly that the new key replaces the old one for unlocking this iPhone, that the vault's encryption key is not changed, and that backups already made still open with the old key, so they should be deleted or kept as safe as that key. Afterwards the app offers "Make a fresh backup now". | `LockManager`, `SecuritySettingsSection`, `RecoveryKeyView` |
| CK-4, CK-12 | The pepper is `WhenUnlockedThisDeviceOnly`. Older items are migrated once with `SecItemUpdate`. `keys.json` is written as `.completeFileProtection` and upgraded when loaded, and restored copies use the same class. LockManager reloads key files on `protectedDataDidBecomeAvailable` and before every unlock attempt, so a launch while the phone was locked recovers. | `KeychainStore`, `VaultKeyFile+IO`, `LockManager.loadKeyFiles` / `reloadKeyFilesIfNeeded` |
| PR-53 security review (Studio keys) | Studio cloud API keys are `WhenUnlockedThisDeviceOnly` (they were `AfterFirstUnlockThisDeviceOnly`), so a Keychain dump of a locked phone that was unlocked once since restart does not yield them. Studio only reads a key while it is being used. Older items move to the stricter class the first time `StudioKeychain.read` reads them (`SecItemUpdate`). The Harbor pairing token stays after-first-unlock on purpose: the overnight mirror reads it while the phone is locked and charging. | `StudioKeychain` |
| CK-5, LOCK-07 | The lockout is stored as *remaining seconds* plus a wall-clock and a monotonic anchor (`CLOCK_MONOTONIC`, which keeps counting through sleep). Each evaluation counts `max(0, min(wallΔ, monoΔ))` as served, then re-anchors. Moving the clock forward or back, or rebooting (the monotonic clock restarts, so its Δ is ≤ 0), can only lengthen a lockout. Legacy wall-clock deadlines are migrated. | `LockManager.evaluateLockout`, `LockClock` |
| CK-8 | Restore decodes the full `VaultKeyFile`, requires `slot == .primary`, and opens it with `openRecovery(with:)`, which also checks the intruder key. It then decrypts the index and requires every listed item's original (and Live Photo motion) to exist and authenticate (header + first chunk; other variants are checked when present). Otherwise it throws `BackupError.incomplete(missingItems:)` before installing. After install it re-opens the copied key file and index, and removes the folder on failure. `BackupError` is now `LocalizedError`. | `BackupService` |
| CK-9 | Partly: see LOCK-08 for timing. Container-level deniability is **not** fixed (see below). | — |
| CK-10 | If a decoy exists but its escrow can't be read, `setDecoyPIN` throws `decoyEscrowUnreadable` instead of starting an empty decoy. The escrow is written *before* the decoy key file. The decoy PIN screen reports that case as its own error ("Your decoy vault's key couldn't be read. Nothing was changed.") rather than as a PIN clash. | `LockManager.setDecoyPIN`, `DecoyPINView.message(for:)` |
| CK-11, LOCK-06 | `takeIntruderPhotos()` deletes nothing and returns each photo's sealed-file URL. Files that fail to open stay on disk. The app adds the photos, calls `flushDurably(verifying:)`, and only then calls `confirmIntruderPhotosImported(_:)`, which deletes only files inside the current slot's `intruders/` folder. | `LockManager`, `AppModel.importIntruderPhotos` |
| DL-10 | A new pepper is created only on `KeychainError.notFound`. Every other read error is rethrown, so a transient Keychain failure can't orphan the PIN envelope. | `LockManager.pepperForWriting` |
| LOCK-08 | With no decoy, the second derivation runs on a dummy envelope (random salt, the primary's iteration count, a random pepper and a random AES-GCM box). An unreadable pepper is replaced by a random one, so the full PBKDF2 still runs. | `VaultKeyOps.burnPINAttempt`, `openPIN` |
| LOCK-12 | A `lockEpoch` counter is bumped by `lock()`, `eraseEverything()` and `cancelPendingUnlocks()`. PIN, Face ID and passcode unlocks capture it before their slow work and discard the result if it changed. A discarded PIN check still counts as an attempt (LOCK-14); the lock screen clears the entry and says that the interrupted check used up a try. While the vault is locked, AppModel cancels pending checks when the app goes to the background, the screen starts being recorded (with "Lock when screen recording" on) or the phone locks. `didUnlock` asks `SessionOpenPolicy` before opening: in the background, or while the screen is recorded with that setting on, it locks again (the latter with a toast, and the lock screen does not auto-prompt Face ID during such a recording, which would otherwise loop); while the scene is merely inactive (the Face ID or passcode sheet is going away) it opens on the next activation. The capture setting is mirrored from the primary vault into LockManager so it applies before an index is open. Onboarding's Recovery Key step is exempt (LOCK-09). | `LockManager`, `AppModel.didUnlock`, `SessionOpenPolicy`, `LockScreenView` |
| LOCK-14 (automated review, HIGH) | Before this, a PIN check discarded by LOCK-12 returned `.wrong` without counting, so submitting a guess and backgrounding the app at once (or killing it) during the two PBKDF2 derivations was a free guess and the lockout never started. Now `checkPIN(_:)` charges the attempt first: `failedAttempts += 1`, at the threshold the lockout anchor, both saved to UserDefaults, with no suspension point between the lockout check and the charge. Only then do the derivations run (still two, LOCK-08). A primary success resets the counter as before. A decoy success refunds exactly its own charge (and the provisional lockout it anchored, unless another check was charged after it), so CK-1 holds: the decoy never leaves fewer failures than before. A no-match leaves the charge and takes a break-in photo as before. An interrupted check keeps the charge whatever the PIN was, returns the charged state (`.wrong` with the tries left or `.lockedOut`) with `interrupted: true`, and the lock screen tells the owner. `lockedOutUntil` is published once the outcome is known, so a right PIN at the threshold doesn't flash the lockout message. The calculator cover calls the same `unlock(pin:)`. The Recovery Key path has no attempt limit (128-bit key, no slow derivation, no epoch), so nothing changed there. | `LockManager.checkPIN`, `chargeAttempt`, `refundDecoyCharge`, `chargedAttemptResult`, `LockScreenView.submit` |
| PRIV-3, CK-6 | The auto-lock grace period lasts only while iOS grants background time. On entering the background the app begins a background task and locks `backgroundTimeRemaining − 5 s` later if that is shorter than the chosen grace period (at once if no time was granted). The remaining time is read again every second, because right at the switch iOS can still report the foreground's unlimited value. If the task's expiration handler runs while the vault is still open, it locks and wipes the shared plaintext area synchronously. The lock's own tear-down also runs under a background task whose expiration handler wipes that area. Locking the device (`protectedDataWillBecomeUnavailable`) still locks at once. | `AppModel.sceneDidEnterBackground`, `backgroundTimeExpired`, `lockNow`, `AutoLockPolicy.lockDelayInBackground`, `BackgroundActivity` |

## Known limitations and TODOs

- **No MasterKey rotation (CK-3).** A new Recovery Key only re-wraps the *same* MasterKey. Anyone who
  holds an old backup *and* the old Recovery Key can still open that backup, and the data in it is
  encrypted with the current MasterKey's derived keys.
  **TODO (full rotation):**
  1. Generate a new MasterKey.
  2. Re-encrypt every blob variant, the index and the intruder private key with keys derived from it,
     streaming, crash-safe, resumable and with a journal.
  3. Rewrite the PIN and recovery envelopes and the decoy escrow.
  4. Re-store the Face ID and passcode Keychain copies.
  5. Swap atomically.
  6. Tell the user that every earlier backup now needs the old key and should be replaced.
- **Decoy deniability at the container level (CK-9).** The decoy's key file sits at `<root>/decoy/keys.json`
  with `"slot":"decoy"`, and the primary holds `primary/decoy.escrow`. Anyone who can read the container
  or a device backup can therefore see that a decoy exists. PIN-check timing no longer gives this away.
  Neutral directory names, an always-present dummy decoy file and moving the escrow into the encrypted
  index were not done here: other modules (Mac mirror, inbox import) address slots by the directory name
  `primary`. **TODO:** neutral slot names behind a migration, an indistinguishable dummy key file on every
  install, no plaintext `slot` field, and the escrow inside the primary index.
- **Face ID after an enrolment change (CK-2).** Face ID now turns off and stays off until the owner turns it
  on again in Settings, inside an unlocked primary vault. Someone who knows the iPhone passcode and has
  enrolled their own face therefore gets nothing unless the owner turns Face ID back on despite the notice.
  Turning it on stores a copy for whatever faces are enrolled at that moment, without a Face ID check. One gap remains: installs from before the fingerprint was recorded that
  still hold an older `.biometryAny` copy are migrated to `.biometryCurrentSet` without asking, because there
  is nothing to compare against. A face added before that first unlock on the new build keeps working.
- **An interrupted or killed check costs a try (LOCK-14).** That holds even when the owner typed the right PIN and an
  incoming call or the app switcher cut the check short. This is deliberate: the app can't tell the owner from someone
  guessing. The next primary unlock resets the counter. A lockout reached by a charge also starts counting when the
  derivation starts, so it can end up to the derivation's length (under a second) earlier than before.
- **Lockout state lives in UserDefaults.** Someone who can edit the app container (a compromised device,
  or restoring a device backup) can reset it. A device-only Keychain item would be harder to tamper with.
- **A reboot never shortens a lockout, but loses served time.** The monotonic clock restarts at boot, so
  time served across a reboot is not credited. Without a boot-session ID, the time between the last check
  and the reboot is also not counted.
- **The dummy derivation uses the primary's iteration count.** If a real decoy was created with a very
  different calibration, timing can differ slightly.
- **Break-in photos may be imported twice.** This happens if the import succeeds but saving the index
  fails: the sealed files stay and are imported again on the next unlock. A duplicate is better than lost
  evidence.
- **The grace period depends on background time (PRIV-3, CK-6).** iOS decides how long Sanctum may run in
  the background, usually about 30 seconds, sometimes none. A longer auto-lock delay is therefore cut short:
  the vault locks a few seconds before the time runs out, so a suspended process never holds the MasterKey,
  decrypted caches or plaintext temp. If iOS ends the time early, the expiration handler locks and wipes the
  shared plaintext area synchronously; the rest of tear-down (index flush, cache drop, the import staging
  area) runs in a task that may not finish before suspension, in which case the store object (and the key it
  holds) stays in memory until the app resumes and the task completes. Camera recordings still being imported
  are deliberately not wiped synchronously.
- **Deferred opens (LOCK-12).** An unlock that completes while the scene is inactive is held until the next
  activation. If the app goes to the background instead, the vault locks. The open is gated on AppModel's
  own scene and capture state, which RootView and the `UIScene` notifications keep current.
- **The Recovery Key is shown in the app.** Copy uses a local-only pasteboard with a 3-minute expiry.
  Sharing goes through the share sheet and leaves Sanctum's control.

## Harbor network and App Transport Security (HARBOR-NET)

**Finding (automated review, HIGH).** Harbor listened with plain TCP on every interface, the phone sent the
pairing token as `Authorization: Bearer` over `http://`, night-shift bodies carry plaintext JPEGs, `harbor pair`
fell back to a LAN address without Tailscale, and the phone accepted LAN, `.local` and single-label hosts. On a
shared Wi-Fi anyone could read the token and the photos, then use the token. Fixed in layers, so that no single
one has to hold (details in `docs/HARBOR_PROTOCOL.md`):

1. **Tailnet only, on the Mac.** `harbor serve` binds only its Tailscale addresses (100.64.0.0/10 and
   fd7a:115c:a1e0::/48 on the `utun` tunnel interface), refuses to start without one, and drops connections from
   outside those ranges (loopback excepted). `HarborService` answers 403 to a non-tailnet peer as a second check.
   `harbor pair` never offers a LAN address. `--allow-lan` is the only way around this, and it prints a warning.
2. **Tailnet only, on the phone.** `HarborPairing.isAllowedHost` and `HarborClient` accept only Tailscale IPs and
   `<machine>.<tailnet>.ts.net` names. Private LAN literals only from a `lan=1` link (made by `--allow-lan`), with a
   warning row in Settings → Mac Mirror. `.local` and single-label names are gone.
3. **Signed requests, no bearer token.** Every request carries `X-Harbor-Date` and
   `X-Harbor-Sig = HMAC-SHA256(token, method\npath\ndate\nsha256(body))`. Harbor refuses more than 120 s of clock
   skew, a wrong signature, and a (date, signature) pair seen in the last 5 minutes, and holds the body to the
   signed hash. The token never travels, so an observer can't reuse it, replay a request, or change its body.
4. **Night-shift photos carry no metadata.** They are re-encoded from pixels, which drops EXIF, GPS, TIFF, IPTC
   and XMP (`NightShiftClient.reencodeJPEG`, tested by `NightShiftMetadataTests`).

**Why plain HTTP inside the tailnet is acceptable.** Tailscale's WireGuard encrypts and authenticates every packet
between the phone and the Mac with per-device keys, end to end, whatever network either is on. TLS on top would
add certificate handling for no extra secrecy. Layers 1 and 2 make sure the HTTP never leaves the tunnel, and
layer 3 means even another device on the same tailnet can't act as the phone.

**App Transport Security.** `project.yml` keeps two ATS settings, and both are needed:
- `NSAllowsLocalNetworking: true` lets the app use plain HTTP to IP address literals and unqualified names. iOS
  needs it for Harbor's tailnet IPs (100.x.y.z, fd7a:…), and Studio uses it for Draw Things or ComfyUI on the
  owner's own computer. ATS is not what limits Harbor to the tailnet: `HarborPairing.isAllowedHost` and
  `HarborClient` do, before any request is made.
- The `ts.net` exception (`NSIncludesSubdomains`, `NSExceptionAllowsInsecureHTTPLoads`) lets the app use plain
  HTTP to MagicDNS names such as `my-mac.tail1234.ts.net`, which ATS treats as internet hosts. It is still needed
  (a pairing or a Studio address may be a MagicDNS name). ATS can't say where a name resolves, so the exception
  alone would allow plain HTTP to any `…ts.net` answer. The resolution check (`TailnetNameCheck`, see "Plain
  HTTP to the Mac: proxies and MagicDNS" below) narrows it: nothing is sent to such a name unless every address it
  resolves to is in Tailscale's ranges. That is an address-range check, not proof the packets travel inside
  Tailscale; see the residual risks there.
Neither setting weakens ATS for any other host: everything else Sanctum talks to stays HTTPS-only.

**Residual risks.**
- **MagicDNS with Tailscale off.** If the phone pairs with a `…ts.net` name and Tailscale is off on the phone,
  that name is looked up through the normal resolver, and a hostile network could answer with its own address.
  Fixed: the phone now resolves the name first and refuses to send unless every address is a Tailscale address
  (see "Plain HTTP to the Mac: proxies and MagicDNS"). `harbor pair` still writes the Tailscale IP, not the name.
- **`--allow-lan` is plaintext.** Anyone on that network can read night-shift photos and see mirror file names and
  sizes (mirror contents stay ciphertext), though not forge or replay requests. Use it only on a trusted network.
- **Clock.** A phone or Mac whose clock is more than two minutes off gets refused until it is corrected; the phone
  says so.
- **Existing pairings.** A pairing stored with a LAN or `.local` address no longer loads and has to be made again
  over Tailscale. A Mac on an older Harbor (bearer tokens) must be updated: the phone says so.

## Studio computer addresses (STUDIO-LOCAL-URL)

**Finding (automated review, HIGH).** `StudioLocalURL.parse` took any http or https host for Draw Things and
ComfyUI, and the docs suggested typing a `.local` name. Prompts and photos go to that address, usually over plain
HTTP, and anyone on the same Wi-Fi can answer for a `.local` or one-word name (mDNS, LLMNR, NetBIOS), or the address
could be a public host.

**Fix.** `StudioLocalURL.check` decides, and `parse` returns nothing for a refused address:
- **Plain http** only to hosts `HarborPairing.isAllowedHost(_, allowLAN: true)` accepts: Tailscale addresses
  (100.64.0.0/10, fd7a:115c:a1e0::/48), `<machine>.<tailnet>.ts.net` names, and private address literals (10/8,
  172.16/12, 192.168/16, 169.254/16, 127/8, fc00::/7, fe80::/10, ::1). A `…ts.net` name is also resolved before
  each request (next section).
- **https** additionally to a fully qualified internet name, whose certificate then has to match.
- Never a `.local` name, a one-word name (`studio-mac`, `localhost`), a public IP literal (either scheme), or a
  name with a trailing dot.
Studio Settings shows why an address was refused under its field, in plain words (for `.local`: "Use your Mac's
Tailscale address (100.x.y.z or name.tailnet.ts.net) or its local IP like 192.168.1.20. Names ending in .local can
be answered by anyone on the same Wi-Fi."), and Test connection stays off for it. A refused address is still saved
as typed; the provider is then simply not ready. The docs no longer suggest `.local`.

**Residual risk.** A private LAN literal (192.168.x.y) over plain http is readable by anyone on that network, and
a device that takes over that address (ARP spoofing) receives the prompt and photo. Tailscale addresses don't have
this problem; the settings text recommends them first. An address saved before this change that is now refused
stops working until it is re-entered.

## Mac pairing and Studio settings per vault slot (SLOT-SETTINGS)

**Finding (automated review, HIGH).** The Harbor pairing (UserDefaults `harbor.host`, `harbor.name`, `harbor.lan`
and the Keychain token) and the Studio Draw Things and ComfyUI addresses were global. Someone in the decoy vault
could pair "their" Mac, or type a Studio address, and so redirect where the primary vault's night mirror,
Night shift photos and Studio prompts went; unpairing in the decoy also turned off the primary's automatic
mirroring. A follow-up review found the same problem with the Studio cloud API keys (`APIKeyStore`): the decoy's
Studio Settings showed which providers the real vault had set up and could remove those keys or replace them with
the attacker's own. The provider's host stays fixed, but the account owner is who receives the data: later
primary-vault Studio, Bring to life and Multiverse requests would have sent real photos and prompts under the
attacker's account, whose request history and generation records (ElevenLabs keeps a history, for example) the
attacker can read.

**Fix.** Both are kept per vault slot:
- `HarborSettings.load/save/clear(slot:)`, `HarborClient.paired(slot:)`, `HarborKeychain.account(for:)`. The
  primary keeps its keys and Keychain account (`token`), so existing pairings carry over with no migration; the
  decoy uses `harbor.host.decoy` (etc.) and account `token.decoy`, the same pattern as `mirror.vaultID.<slot>`.
  The token store is injectable (`HarborTokenStore`) for tests.
- `LocalBackendSettings.drawThingsBaseURL(for:)` and friends; the primary keeps `studio.drawthings.url`,
  `studio.comfy.url` and `studio.comfy.checkpoint`.
- `APIKeyStore.key/setKey(for:slot:)`: the primary keeps its Keychain accounts (service `app.sanctum.studio`,
  account = provider id, e.g. `openai`), so existing keys carry over with no migration; the decoy uses
  `<provider id>.decoy`. The store is injectable (`StudioKeySecretStore`) for tests. Studio Settings reads, saves
  and removes only the open vault's keys.
- `StudioProviders.all(for:)` builds every provider for one slot (Draw Things and ComfyUI with that slot's
  addresses, Grok Imagine, OpenAI, Gemini and ElevenLabs with that slot's keys). The composer, Multiverse, Bring to life and Studio Settings get the open vault's slot when they appear
  (`MainTabsView`, `StudioHomeView`).
- Every call site passes its slot: Mac Mirror, the pairing panel, Night shift (submit, status polling, cancel,
  collect), the post-unlock inbox import and the mirror run. Restore from Mac (onboarding, no vault open, installs
  into the primary) uses the primary slot explicitly, as do automatic and background mirroring, which only ever
  cover the primary vault.
- Long-running work stays with the slot it started in: the mirror run and Night shift's upload hold the client
  made for their slot, and Night shift's polling uses the slot the sheet opened with.
- Unpairing in one vault clears only that vault's pairing; it cancels a run only if that run is for the same vault,
  and turns automatic mirroring off only in the primary.
- Erase Everything clears every slot's pairing, Studio addresses and API keys (`HarborSettings.clearAll`,
  `LocalBackendSettings.clearAll`, `APIKeyStore.clearAll`) along with the mirror ids, run records, hash caches and
  Night shift jobs. Removing the decoy clears the decoy's share of all of these (`AppModel.eraseExtrasState(for:)`),
  so a decoy created later starts as never paired and never mirrored, and gets a new mirror id instead of
  overwriting the old decoy's copy on the Mac. The panic switch to the decoy changes none of them.
- The decoy's screens work as before; it simply starts unpaired, with no Studio addresses or keys, like a new
  vault.
- Tests: `SanctumTests/SlotScopedSettingsTests.swift` (injected UserDefaults suite and token store).

**Residual risk.** Like the rest of the decoy (CK-9), the per-slot keys (`harbor.host.decoy`, Keychain account
`token.decoy`, Studio account `<provider id>.decoy`) show anyone who can read the app container or a device
backup that a decoy has been set up. Studio API keys the primary had before this change stay the primary's; a
decoy that used them before now shows no keys and needs its own.

## Plain HTTP to the Mac: proxies and MagicDNS (HARBOR-HTTP)

**Finding (automated review, MEDIUM).** Harbor's plain-HTTP requests followed the system HTTP proxy (a Wi-Fi proxy
or a configuration profile would see night-shift photos and mirror metadata), and a `…ts.net` pairing trusted
whatever the resolver answered.

**Fix.**
1. Every Harbor `URLSessionConfiguration` (normal and bulk) sets `connectionProxyDictionary = [:]`, so requests
   go straight to the Mac. Studio's Draw Things and ComfyUI requests (`StudioHTTP(ownComputer: true)`) use their
   own sessions with the same setting; cloud providers keep the system's proxy settings.
2. Before any request to a `<machine>.<tailnet>.ts.net` name, `TailnetNameCheck` resolves it with `getaddrinfo`
   off the main thread and requires every address to be in 100.64.0.0/10 or fd7a:115c:a1e0::/48. Otherwise
   nothing is sent and Harbor reports `HarborError.nameNotOnTailnet`: "Your Mac's name didn't resolve to a
   Tailscale address. Turn on Tailscale on this iPhone, or pair using the Mac's 100.x address." (Studio shows the
   same advice.) A pass is remembered for 60 seconds; a failure never is. IP literals skip the check. Studio checks
   plain http only; https to a `…ts.net` name is protected by its certificate.
3. The ATS `ts.net` exception stays (see "App Transport Security" above); this check narrows it to names that
   resolve into Tailscale's ranges. It cannot prove the connection goes through Tailscale (next section).

**Residual risks.**
- **Check, then connect.** URLSession resolves the name again when it connects. A resolver that answers the check
  with a tailnet address and the connection with another one (within the 60 s cache, or racing the lookup) could
  still redirect a request. Requests stay signed (layer 3), so the token can't be learned or reused either way.
- **Tailscale off on the iPhone.** While Tailscale is on, MagicDNS answers the name itself and 100.64.0.0/10 is
  routed into WireGuard. With it off, the name is looked up through the local network's DNS, and 100.x addresses
  go out the normal route. Usually that lookup simply fails and the check refuses the request. But someone who
  controls both the network's DNS and its router could answer with a 100.x address and route that address to
  themselves; the check would pass and night-shift photos and mirror file names and sizes would travel in plain
  HTTP to them (the signature still stops them reusing the token or forging requests). The same holds for a Mac
  paired by its 100.x address. The protection here is Tailscale being on, which the app cannot verify. Studio's
  https option and the Mac's own Tailscale ACLs are the stronger choices on untrusted networks.
- **Proxies outside URLSession's settings.** A VPN that routes all traffic (not Tailscale) is below this setting
  and can still see plain HTTP to a LAN address; tailnet traffic is inside WireGuard regardless.

