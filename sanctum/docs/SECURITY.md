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
  HTTP to MagicDNS names such as `my-mac.tail1234.ts.net`, which ATS treats as internet hosts. Those names resolve
  to tailnet addresses, so the traffic is inside WireGuard.
Neither setting weakens ATS for any other host: everything else Sanctum talks to stays HTTPS-only.

**Residual risks.**
- **MagicDNS with Tailscale off.** If the phone pairs with a `…ts.net` name and Tailscale is off on the phone,
  that name is looked up through the normal resolver; a hostile network could answer with its own address. The
  request would then go over plain HTTP outside the tunnel. It is still signed, so the attacker can't reuse it or
  learn the token, but could see what it carries (a night-shift body is plaintext). `harbor pair` therefore
  writes the Tailscale IP, not the name. TODO: refuse to send to a `ts.net` name unless it resolves into
  100.64.0.0/10 or fd7a:115c:a1e0::/48.
- **`--allow-lan` is plaintext.** Anyone on that network can read night-shift photos and see mirror file names and
  sizes (mirror contents stay ciphertext), though not forge or replay requests. Use it only on a trusted network.
- **Clock.** A phone or Mac whose clock is more than two minutes off gets refused until it is corrected; the phone
  says so.
- **Existing pairings.** A pairing stored with a LAN or `.local` address no longer loads and has to be made again
  over Tailscale. A Mac on an older Harbor (bearer tokens) must be updated: the phone says so.
