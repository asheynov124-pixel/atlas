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
   `WhenPasscodeSetThisDeviceOnly`. Changing the enrolled faces or fingers invalidates it (CK-2).
2. **PIN**: a `KeyEnvelope` in `keys.json` (NSFileProtectionComplete). The wrapping key is
   PBKDF2-SHA256(PIN, salt, calibrated iterations ≥ 310k) mixed by HKDF with a 32-byte device-bound pepper,
   which lives in the Keychain as `WhenUnlockedThisDeviceOnly`. Every check runs two full derivations
   (CK-4, LOCK-08).
3. **iPhone passcode** (optional): a MasterKey copy with `.devicePasscode` access control. After it is
   used, the app asks for a new PIN.
4. **Recovery Key**: plain AES-GCM under `RecoveryKey.wrappingKey`, so it is not device-bound and also opens
   backups. After it is used, the app asks for a new PIN.

**Lockout.** After 5 wrong PINs: 1 min, then 5 min, 15 min, and 1 h from the 8th on. The counter and the
remaining time are persisted. Only a **primary** unlock clears them, never a decoy unlock.

## What the audit changed

| Finding | Change | Where |
|---|---|---|
| CK-1, LOCK-03 | A decoy unlock no longer resets `failedAttempts` or the lockout. Only a primary unlock by any rung clears them. The decoy PIN is also refused during a lockout. | `LockManager.establishSession`, `unlock(pin:)` |
| CK-2 | The biometric copy uses `.biometryCurrentSet`. A missing item (enrolment changed) is deleted and Face ID turns off, but the user's choice is remembered (`biometricWanted`). After the next successful PIN, passcode or Recovery Key unlock, a fresh copy is stored silently if the item is missing, uses the old `.biometryAny` policy, or the enrolment fingerprint (`evaluatedPolicyDomainState`) has changed. | `LockManager.unlockWithBiometrics`, `renewBiometricCopyIfNeeded`, `KeychainStore` |
| CK-3, DL-6 | Replacing the Recovery Key now has two phases. `makeRecoveryKeyCandidate()` writes nothing. The UI shows the key and requires the same hold-and-type check as onboarding. Only then does `commitRecoveryKey(_:)` write the envelope. A lock in between throws the candidate away, and the old key keeps working. The copy now says plainly that existing backups still open only with the old key. Afterwards the app offers "Make a fresh backup now". | `LockManager`, `SecuritySettingsSection`, `RecoveryKeyView` |
| CK-4, CK-12 | The pepper is `WhenUnlockedThisDeviceOnly`. Older items are migrated once with `SecItemUpdate`. `keys.json` is written as `.completeFileProtection` and upgraded when loaded, and restored copies use the same class. LockManager reloads key files on `protectedDataDidBecomeAvailable` and before every unlock attempt, so a launch while the phone was locked recovers. | `KeychainStore`, `VaultKeyFile+IO`, `LockManager.loadKeyFiles` / `reloadKeyFilesIfNeeded` |
| CK-5, LOCK-07 | The lockout is stored as *remaining seconds* plus a wall-clock and a monotonic anchor (`CLOCK_MONOTONIC`, which keeps counting through sleep). Each evaluation counts `max(0, min(wallΔ, monoΔ))` as served, then re-anchors. Moving the clock forward or back, or rebooting (the monotonic clock restarts, so its Δ is ≤ 0), can only lengthen a lockout. Legacy wall-clock deadlines are migrated. | `LockManager.evaluateLockout`, `LockClock` |
| CK-8 | Restore decodes the full `VaultKeyFile`, requires `slot == .primary`, and opens it with `openRecovery(with:)`, which also checks the intruder key. It then decrypts the index and requires every listed item's original (and Live Photo motion) to exist and authenticate (header + first chunk; other variants are checked when present). Otherwise it throws `BackupError.incomplete(missingItems:)` before installing. After install it re-opens the copied key file and index, and removes the folder on failure. `BackupError` is now `LocalizedError`. | `BackupService` |
| CK-9 | Partly: see LOCK-08 for timing. Container-level deniability is **not** fixed (see below). | — |
| CK-10 | If a decoy exists but its escrow can't be read, `setDecoyPIN` throws `decoyEscrowUnreadable` instead of starting an empty decoy. The escrow is written *before* the decoy key file. | `LockManager.setDecoyPIN` |
| CK-11, LOCK-06 | `takeIntruderPhotos()` deletes nothing and returns each photo's sealed-file URL. Files that fail to open stay on disk. The app adds the photos, calls `flushDurably(verifying:)`, and only then calls `confirmIntruderPhotosImported(_:)`, which deletes only files inside the current slot's `intruders/` folder. | `LockManager`, `AppModel.importIntruderPhotos` |
| DL-10 | A new pepper is created only on `KeychainError.notFound`. Every other read error is rethrown, so a transient Keychain failure can't orphan the PIN envelope. | `LockManager.pepperForWriting` |
| LOCK-08 | With no decoy, the second derivation runs on a dummy envelope (random salt, the primary's iteration count, a random pepper and a random AES-GCM box). An unreadable pepper is replaced by a random one, so the full PBKDF2 still runs. | `VaultKeyOps.burnPINAttempt`, `openPIN` |
| LOCK-12 | A `lockEpoch` counter is bumped by `lock()` and `eraseEverything()`. PIN, Face ID and passcode unlocks capture it before their slow work and discard the result if it changed. A discarded PIN check is not counted as a wrong PIN. | `LockManager` |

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
- **Biometric re-enrolment trade-off (CK-2).** After an enrolment change, the next successful PIN,
  passcode or Recovery Key unlock silently re-creates the Face ID copy. Someone who knows the iPhone
  passcode can enrol their own face. If the owner then unlocks once with the PIN, Face ID works for the
  attacker's face too. This was chosen for usability. A stricter build would ask the user before re-enabling.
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
- **An unlock that straddles a lock** is discarded in LockManager. Refusing to open while the scene is
  inactive, or while screen recording is on, is AppModel's job and is not covered here.
- **The Recovery Key is shown in the app.** Copy uses a local-only pasteboard with a 3-minute expiry.
  Sharing goes through the share sheet and leaves Sanctum's control.
