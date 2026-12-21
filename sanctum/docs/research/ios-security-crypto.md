# Sanctum: iOS security and crypto building blocks

Research brief, 2026-12-21. Scope: a native SwiftUI, fully local, encrypted photo/video vault. There is no backend. Generative providers (ElevenLabs, Grok Imagine) are called straight from the iPhone with the user's own API key, which is stored in the Keychain.

Conventions:
- Every fact links to its source. Apple Developer docs and OWASP MAS are the primary sources.
- **UNVERIFIED** marks anything not confirmed in a primary source, including facts that come only from secondary write-ups.
- **Design** marks our own engineering reasoning. These items are recommendations, not documented facts.

---

## 0. TL;DR: recommended architecture (Design)

```
                    +--------------------------------------------+
                    |   Master Key (MK): random 256-bit          |
                    |   never stored in plaintext anywhere        |
                    +--------------------------------------------+
                       ^             ^                 ^
       wrapped by      |             |                 |
   +----------------------+ +-------------------+ +---------------------------+
   | W_bio: KEK from      | | W_pin: KEK from   | | W_rec: KEK from Recovery  |
   | Secure Enclave P-256 | | PBKDF2(PIN) mixed | | Key (>=128-bit random,    |
   | key agreement, SE key| | with device-bound | | shown once to user,       |
   | gated by             | | pepper (Keychain, | | printed / saved to their  |
   | .biometryCurrentSet  | | ThisDeviceOnly)   | | password manager)         |
   +----------------------+ +-------------------+ +---------------------------+
                       |
                       v  MK derives / wraps
          per-item Data Encryption Keys (DEK, random 256-bit per file)
                       |
                       v
     chunked AEAD (AES-GCM or ChaChaPoly) ciphertext files on disk,
     FileProtectionType.complete, thumbnails encrypted the same way
```

- **Unlock paths:**
  - Face ID unlocks MK through the Secure Enclave (SE) key. This is fast and is the default.
  - The PIN unlocks MK through `W_pin`. This is the fallback when Face ID fails, is locked out, or the user re-enrolled their face.
  - The Recovery Key unlocks MK through `W_rec`. Use it after a forgotten PIN, broken Face ID, a new phone, or a restore.
- **Every unlock is cryptographically bound.** An `LAContext.evaluatePolicy` boolean is never the gate (MASWE-0020, Section 4).
- **One key never leaves the device.** The SE key and the Keychain pepper use `kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly`. They are not backed up, and they are deleted if the device passcode is removed (Section 3.3).
- **Only the Recovery Key survives device loss.** It is the only thing that restores a vault on a new device, which is what lets us keep the promise "don't make it impossible to get it back".
- **Video streams without plaintext on disk.** An `AVAssetResourceLoaderDelegate` serves byte ranges by decrypting only the chunks that cover each request (Section 7).
- **The UI hides itself.** It blurs on `scenePhase != .active`, redacts while the scene is captured, and logs a screenshot event after the fact (Section 8).

---

## 1. Chunked streaming AEAD with CryptoKit

### 1.1 What CryptoKit gives you

- **`AES.GCM.seal(_:using:nonce:authenticating:)`** "Secures the given plaintext message with encryption and an authentication tag that covers both the encrypted data and additional data." iOS 13+. If you omit the nonce, a random one is generated.
  - https://developer.apple.com/documentation/cryptokit/aes/gcm/seal(_:using:nonce:authenticating:)
- **`AES.GCM.open(_:using:authenticating:)`** decrypts and verifies the tag. Newer in-place span-based variants also exist: `seal(inPlace:using:nonce:authenticating:tag:)` and `open(inPlace:using:nonce:authenticating:tag:)`. They take `inout MutableRawSpan` (plus `inout OutputRawSpan` / `RawSpan` for the tag) and avoid copying large buffers. **Both are iOS 27.0+** (not beta), so with an iOS 17/18 deployment target they need `if #available(iOS 27, *)` and the `Data`-based API as the fallback. (Corrected in verification; see the Verification section.)
  - https://developer.apple.com/documentation/cryptokit/aes/gcm
  - https://developer.apple.com/documentation/cryptokit/aes/gcm/seal(inplace:using:nonce:authenticating:tag:)
- **`SealedBox.combined`** is "nonce, ciphertext, then tag" and exists only when the nonce is the default 12 bytes. `SealedBox(nonce:ciphertext:tag:)` rebuilds a box from its parts.
  - https://developer.apple.com/documentation/cryptokit/aes/gcm/sealedbox/combined
  - https://developer.apple.com/documentation/cryptokit/aes/gcm/sealedbox
- **Nonces must never repeat.** Apple: "Don't reuse the same nonce for multiple calls ... It's critical that nonces are unique."
  - https://developer.apple.com/documentation/cryptokit/aes/gcm/nonce
- **`AES.GCM.Nonce(data:)`** throws if the data is shorter than 12 bytes.
  - https://developer.apple.com/documentation/cryptokit/aes/gcm/nonce/init(data:)
- **`ChaChaPoly`** is ChaCha20-Poly1305, iOS 13+, with the same `seal`/`open` and `authenticating:` API.
  - https://developer.apple.com/documentation/cryptokit/chachapoly
  - https://developer.apple.com/documentation/cryptokit/chachapoly/seal(_:using:nonce:authenticating:)
- **`HKDF`** (RFC 5869) is iOS 14+. `AES.KeyWrap` (RFC 3394) is iOS 15+.
  - https://developer.apple.com/documentation/cryptokit/hkdf
  - https://developer.apple.com/documentation/cryptokit/aes
- **CryptoKit has no streaming AEAD API.** You chunk the stream yourself. Every file-level call is one-shot per chunk.

### 1.2 GCM limits (NIST SP 800-38D)

Source: https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38D.pdf
- **Plaintext per invocation** is at most 2^39 - 256 bits, about 64 GiB (Section 5.2.1.1). Per-chunk sealing stays far below this.
- **IV uniqueness:** the probability of the same IV and key on two inputs must be no greater than 2^-32 (Section 8).
- **Invocation cap:** with random IVs, or non-96-bit IVs, the total number of invocations per key must not exceed 2^32 (Section 8.3).
- **Recommended IV length** is 96 bits.
- **The standard is being revised.** NIST is revising SP 800-38D. The second pre-draft call for comments closed 2026-07-31; it proposes removing tags shorter than 96 bits and adding a wide-block wGCM. No draft text exists yet, so the current rules still apply.
  - https://csrc.nist.gov/pubs/sp/800/38/d/r1/2prd
- **Design:** use a fresh random 256-bit DEK per file plus a deterministic counter nonce. Each key then sees at most about 2^32 chunks, and nonces cannot collide within a file. This removes the random-nonce birthday concern entirely.

### 1.3 STREAM construction: stops truncation and reordering

- **The STREAM construction** encrypts segment i with nonce `(N, i, b)`. Here `b` = 1 only for the final segment. Reordering changes `i`, so the tag fails. Truncation means no segment with `b = 1` verifies.
  - Hoang, Reyhanitabar, Rogaway, Vizár, "Online Authenticated-Encryption and its Nonce-Reuse Misuse-Resistance": https://eprint.iacr.org/2015/189.pdf
  - Follow-up analysis: https://eprint.iacr.org/2020/1019.pdf
- **Google Tink, AES-GCM-HKDF streaming:**
  - Header is `len || salt || noncePrefix (7 bytes)`.
  - Segment key = `HKDF(ikm = key, salt, info = associatedData)`.
  - 12-byte IV = `noncePrefix(7) || i (4-byte big-endian) || b (0x00, or 0x01 for the last segment)`.
  - At most 2^32 segments. `AES128_GCM_HKDF_1MB` is the recommended template.
  - Segments "cannot be removed or reordered".
  - https://developers.google.com/tink/streaming-aead/aes_gcm_hkdf_streaming
  - https://developers.google.com/tink/streaming-aead
- **age v1:**
  - Payload key = `HKDF-SHA-256(file key, salt = 16-byte nonce, info = "payload")`.
  - Chunks are 64 KiB of ChaCha20-Poly1305. The 12-byte nonce is an 11-byte big-endian counter followed by `0x01` for the final chunk or `0x00` otherwise.
  - Decryption "MUST signal an error if the end of file is reached without successfully decrypting a final chunk".
  - Seeking means decrypting the whole chunk that contains the position.
  - https://c2sp.org/age@v1.0.0

### 1.4 Sanctum file format, v1 (Design)

```
offset  size   field
0       4      magic "SNC1"
4       1      version = 1
5       1      aead: 1 = AES-256-GCM, 2 = ChaCha20-Poly1305
6       2      reserved (0)
8       4      chunkSize (plaintext bytes, e.g. 262144 = 256 KiB) big-endian
12      8      plaintextLength (UInt64 BE)
20      16     fileID (random UUID bytes; also the vault item id)
36      7      noncePrefix (random)
43      1      reserved (0)
44      60     wrappedDEK = AES.GCM.seal(DEK, using: MK-derived item-wrap key,
                         authenticating: header[0..<44]).combined  (12 + 32 + 16)
104     32     headerMAC = HMAC-SHA256(key = HKDF(DEK, info "hdr"), header[0..<104])
136     ...    chunk[0] ciphertext||tag, chunk[1] ..., chunk[n-1]
```

- **Chunk count:** `n = max(1, ceil(plaintextLength / chunkSize))`. Every chunk except the last holds exactly `chunkSize` plaintext bytes, and each adds a 16-byte tag.
- **Nonce for chunk i** (12 bytes): `noncePrefix(7) || UInt32BE(i) || finalFlag(1)`. This is Tink-style and allows 2^32 chunks per file, which at 256 KiB chunks is about 1 PiB.
- **AAD for chunk i:** `SHA256(header[0..<104]) || UInt64BE(i) || finalFlag`.
  - The nonce already binds `i` and the final flag. Putting them in the AAD as well is cheap defence in depth.
  - The header hash binds every chunk to this file, so chunks cannot be spliced between files.
  - It also binds them to this `plaintextLength` and `chunkSize`, so the length cannot be truncated or tampered with.
- **Offset mapping, which is what video seeking needs:**
  - `chunkIndex = plaintextOffset / chunkSize`
  - `cipherOffset(chunkIndex) = 136 + chunkIndex * (chunkSize + 16)`
- **Why 256 KiB chunks:** this is a balance between AVPlayer's small range requests and per-chunk overhead (one tag plus one seal call). Tink recommends 1 MB segments and age uses 64 KiB. Benchmark on device before freezing the value.
- **Algorithm choice:** AES-GCM is hardware-accelerated on Apple silicon. ChaChaPoly is the alternative. Pick one and record it in the header. **UNVERIFIED:** no Apple primary source gives relative throughput on A-series chips.

```swift
import CryptoKit
import Foundation

enum SNC {
    static let tagSize = 16

    static func nonce(prefix: Data, index: UInt32, isFinal: Bool) throws -> AES.GCM.Nonce {
        precondition(prefix.count == 7)
        var n = Data(prefix)
        withUnsafeBytes(of: index.bigEndian) { n.append(contentsOf: $0) }
        n.append(isFinal ? 0x01 : 0x00)
        return try AES.GCM.Nonce(data: n)            // 12 bytes
    }

    static func aad(headerHash: Data, index: UInt64, isFinal: Bool) -> Data {
        var a = headerHash
        withUnsafeBytes(of: index.bigEndian) { a.append(contentsOf: $0) }
        a.append(isFinal ? 0x01 : 0x00)
        return a
    }

    static func sealChunk(_ plain: Data, key: SymmetricKey, prefix: Data,
                          headerHash: Data, index: UInt32, isFinal: Bool) throws -> Data {
        let box = try AES.GCM.seal(plain, using: key,
                                   nonce: nonce(prefix: prefix, index: index, isFinal: isFinal),
                                   authenticating: aad(headerHash: headerHash, index: UInt64(index), isFinal: isFinal))
        return box.ciphertext + box.tag                 // nonce is implicit, not stored
    }

    static func openChunk(_ ct: Data, key: SymmetricKey, prefix: Data,
                          headerHash: Data, index: UInt32, isFinal: Bool) throws -> Data {
        let body = ct.prefix(ct.count - tagSize), tag = ct.suffix(tagSize)
        let box = try AES.GCM.SealedBox(nonce: nonce(prefix: prefix, index: index, isFinal: isFinal),
                                        ciphertext: body, tag: tag)
        return try AES.GCM.open(box, using: key,
                                authenticating: aad(headerHash: headerHash, index: UInt64(index), isFinal: isFinal))
    }
}
```

- **Decrypt rules (Design, from age and Tink):**
  - Compute `isFinal` from the header's `plaintextLength` (`index == n - 1`). Never trust the file length.
  - Treat any open failure as fatal for that item.
  - A file whose last chunk does not verify with `isFinal = true` is truncated. Reject it.
- **Import pipeline (Design):**
  - Stream from `PHAssetResourceManager` in chunks, then seal, then write. Full-resolution video is never held in memory.
  - Parallelize across items, not across chunks of one item. This keeps nonce and counter state simple.

---

## 2. Passphrase and PIN key derivation

### 2.1 OWASP 2026 parameters

Source: OWASP Password Storage Cheat Sheet, https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html

| KDF | OWASP minimum |
|---|---|
| Argon2id (preferred) | m = 19456 KiB (19 MiB), t = 2, p = 1. Equivalent alternatives: 46 MiB/t1, 12 MiB/t3, 9 MiB/t4, 7 MiB/t5 |
| PBKDF2-HMAC-SHA256 | 600,000 iterations |
| PBKDF2-HMAC-SHA512 | 220,000 iterations |
| PBKDF2-HMAC-SHA1 | 1,400,000 iterations (legacy only) |

- **When OWASP recommends PBKDF2:** "if FIPS-140 compliance is required". Otherwise it prefers Argon2id.
- **Platform support:** Apple ships no Argon2. CryptoKit has no PBKDF2. CommonCrypto has PBKDF2 (Section 2.2).
  - **UNVERIFIED:** that CryptoKit lacks PBKDF2 is stated only by secondary sources. The Apple CryptoKit index lists HKDF but no PBKDF2.
  - Argon2id would need a third-party library, such as a vetted libsodium or Argon2 reference build via SPM. Add one only if you accept the dependency.

### 2.2 CommonCrypto `CCKeyDerivationPBKDF`

Header: https://github.com/apple-oss-distributions/CommonCrypto/blob/main/include/CommonKeyDerivation.h

```c
int CCKeyDerivationPBKDF(CCPBKDFAlgorithm algorithm,       // kCCPBKDF2 (= 2)
                         const char *password, size_t passwordLen,
                         const uint8_t *salt, size_t saltLen,
                         CCPseudoRandomAlgorithm prf,        // kCCPRFHmacAlgSHA256 (= 3), SHA512 (= 5)
                         unsigned rounds,
                         uint8_t *derivedKey, size_t derivedKeyLen);
uint CCCalibratePBKDF(CCPBKDFAlgorithm, size_t passwordLen, size_t saltLen,
                      CCPseudoRandomAlgorithm prf, size_t derivedKeyLen, uint32_t msec);
```

- **Encoding:** the header says to use the same encoding and normalization on every call. **Design:** use UTF-8 after NFC normalization.
- **Calibration:** `CCCalibratePBKDF` returns the iteration count for a target time, with a minimum of 10,000.
- **An alternative:** swift-crypto's `CryptoExtras` has `KDF.Insecure.PBKDF2.deriveKey(from:salt:using:outputByteCount:rounds:)`, where `using:` takes a `KDF.Insecure.PBKDF2.HashFunction` such as `.sha256` and `rounds` is an `Int`.
  - It throws if rounds are below 210,000. `deriveKey(..., unsafeUncheckedRounds:)` skips the check.
  - On Apple platforms the PBKDF2 itself is backed by CommonCrypto (`#if canImport(CommonCrypto)`), but the `CryptoExtras` target still declares `CCryptoBoringSSL` as a dependency, so BoringSSL is still compiled and linked into the app. (Corrected in verification.)
  - https://github.com/apple/swift-crypto/blob/main/Package.swift
  - https://github.com/apple/swift-crypto/blob/main/Sources/CryptoExtras/Key%20Derivation/PBKDF2/PBKDF2.swift

```swift
import CommonCrypto
import CryptoKit

func pbkdf2SHA256(_ secret: String, salt: Data, rounds: UInt32 = 600_000, bytes: Int = 32) throws -> SymmetricKey {
    let pw = Array(secret.precomposedStringWithCanonicalMapping.utf8)   // NFC + UTF-8
    var out = [UInt8](repeating: 0, count: bytes)
    let rc = salt.withUnsafeBytes { s in
        pw.withUnsafeBufferPointer { p in
            CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2),
                                 p.baseAddress.map { UnsafeRawPointer($0).assumingMemoryBound(to: CChar.self) },
                                 pw.count,
                                 s.bindMemory(to: UInt8.self).baseAddress, salt.count,
                                 CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),
                                 rounds, &out, bytes)
        }
    }
    guard rc == kCCSuccess else { throw CocoaError(.featureUnsupported) }
    defer { out.withUnsafeMutableBytes { memset_s($0.baseAddress, $0.count, 0, $0.count) } }
    return SymmetricKey(data: out)
}
```

### 2.3 A PIN is not a password (Design)

- **The entropy is tiny.** A 6-digit PIN has 10^6 values. At 600k PBKDF2 rounds that is about 1 s per guess on a phone, but GPU farms test the whole space quickly once they have the salt and the wrapped blob. PBKDF2 alone cannot protect a PIN offline.
- **OWASP names the failure modes.** MASWE-0020 lists "No Brute-Force Resistance" and plain PIN comparison: https://mas.owasp.org/MASWE-0020/
- **Bind the PIN to the device:**
  - `KEK_pin = HKDF(ikm = PBKDF2(PIN, salt), salt = devicePepper, info = "sanctum.pin.v1")`.
  - `devicePepper` is 32 random bytes in a Keychain item with `kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly`.
  - Without the physical, unlocked device, the PIN wrap cannot be attacked offline.
- **Rate-limit attempts in the app:**
  - Keep a failure counter in the Keychain, not UserDefaults.
  - Escalate delays: 5 free attempts, then 1 min, 5 min, 15 min, 1 h.
  - Optionally offer "wipe after N", off by default given the recovery requirement.
  - On a jailbroken device a determined attacker can bypass the counter. The device binding above is what actually protects the PIN offline.
- **Option to evaluate: `.applicationPassword`.**
  - Apple's Keychain flag `.applicationPassword` is an "Option to use an application-provided password for data encryption key generation", and "may be specified in addition to any constraints".
  - The app supplies the PIN with `LAContext.setCredential(_:type: .applicationPassword)`.
  - The item "can only be retrieved if the user successfully enters the password".
  - https://developer.apple.com/documentation/security/secaccesscontrolcreateflags/applicationpassword
  - https://developer.apple.com/documentation/localauthentication/lacontext/setcredential(_:type:)
  - https://developer.apple.com/documentation/security/keychain_services/keychain_items/restricting_keychain_item_accessibility
  - **UNVERIFIED:** whether the system rate-limits wrong application passwords, and how strongly the password is mixed into the item key. Apple does not document either. Do not rely on it as the only brute-force defence.
- **The Recovery Key needs no stretching.** It carries at least 128 bits of entropy, for example 26 base32 characters or a 24-word phrase, so HKDF is enough. Use PBKDF2 anyway if it is ever user-chosen.

---

## 3. Keychain access control

### 3.1 `SecAccessControlCreateFlags` compared

Index: https://developer.apple.com/documentation/security/secaccesscontrolcreateflags

| Flag | Behaviour (Apple) | Use in Sanctum |
|---|---|---|
| `.biometryAny` | Item stays accessible "if fingers are added or removed, or by Face ID if the user is re-enrolled". iOS 11.3+. https://developer.apple.com/documentation/security/secaccesscontrolcreateflags/biometryany | Avoid for the vault key (MASWE-0022) |
| `.biometryCurrentSet` | Item is "invalidated if fingers are added or removed ... or if the user re-enrolls for Face ID". https://developer.apple.com/documentation/security/secaccesscontrolcreateflags/biometrycurrentset | **Use for `W_bio`.** Someone who knows the device passcode cannot enroll their own face to open the vault |
| `.userPresence` | "Biometry doesn't have to be available or enrolled". Equivalent to biometry (any) **or** device passcode. https://developer.apple.com/documentation/security/secaccesscontrolcreateflags/userpresence | Do not use for vault keys: anyone with the device passcode gets in. Acceptable for the provider API key |
| `.devicePasscode` | Requires the device passcode. | Not for vault keys, for the same reason |
| `.or` / `.and` | Combine constraints. | `.biometryCurrentSet` alone, with the app PIN as a separate crypto path |
| `.applicationPassword` | App-provided password mixed into item protection. https://developer.apple.com/documentation/security/secaccesscontrolcreateflags/applicationpassword | Optional extra layer on the PIN path (Section 2.3) |
| `.privateKeyUsage` | Lets a Secure Enclave private key sign and do operations. "An attempt to use this constraint while generating a key pair outside the Secure Enclave fails." https://developer.apple.com/documentation/security/secaccesscontrolcreateflags/privatekeyusage | Required on the SE key in Section 5 |

- **OWASP agrees on enrollment invalidation.** MASWE-0022: "on iOS, it must be explicitly enabled by creating the access control with `SecAccessControlCreateFlags.biometryCurrentSet`."
  - The same weakness also lists "Unsafe Invalidation Recovery": "silently re-creating an invalidated key or falling back to weaker authentication ... instead of re-verifying the user's identity first".
  - https://mas.owasp.org/MASWE-0022
  - **Design:** after re-enrollment, require the PIN or Recovery Key before re-creating `W_bio`.

### 3.2 Creating the access control

`SecAccessControlCreateWithFlags(_:_:_:_:)` creates "a new access control object with the specified protection type and flags".
- **Threading:** Apple warns that accessing protected items "may block execution on the main thread. Perform these actions in the background, or use them in combination with `kSecUseAuthenticationContext` and `kSecUseAuthenticationUI`."
- https://developer.apple.com/documentation/security/secaccesscontrolcreatewithflags(_:_:_:_:)

```swift
var cfErr: Unmanaged<CFError>?
let bioAC = SecAccessControlCreateWithFlags(nil,
    kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly,
    [.privateKeyUsage, .biometryCurrentSet], &cfErr)!
```

- **Apple's sample** uses `SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .userPresence, nil)`.
- **Biometric data stays in the Secure Enclave.** The SE performs the match, and no app software sees biometric data.
- https://developer.apple.com/documentation/localauthentication/accessing_keychain_items_with_face_id_or_touch_id

### 3.3 `kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly`

https://developer.apple.com/documentation/security/ksecattraccessiblewhenpasscodesetthisdeviceonly
- **When it is readable:** only while the device is unlocked, and only if a passcode is set.
- **It never migrates.** It is absent after a restore to a new device.
- **It can disappear:** "Disabling the device passcode causes all items in this class to be deleted."
- **Platform Security guide:** items in this class do not sync to iCloud Keychain, are not backed up, are not included in escrow keybags, and are discarded if the passcode is removed. Keychain items are encrypted with AES-256-GCM.
  - https://support.apple.com/guide/security/keychain-data-protection-secb0694df1a/web
- **Apple advises the tightest class.** "Use the most restrictive option" that works.
  - https://developer.apple.com/documentation/security/keychain_services/keychain_items/restricting_keychain_item_accessibility
- **OWASP agrees.** MASWE-0001 mitigation: use the strictest Keychain accessibility.
  - https://mas.owasp.org/MASWE/MASVS-STORAGE/MASWE-0001
- **Consequence (Design):**
  - If the user turns off their iPhone passcode, `W_bio` and the PIN pepper vanish, so only the Recovery Key works.
  - The app must detect this on launch: SE key or pepper missing while vault files exist. It should then route to "Enter your Recovery Key". The vault must not look corrupt.

### 3.4 Storing provider API keys (ElevenLabs, xAI) (Design, using the facts above)

- **Item type:** `kSecClassGenericPassword`, with service `com.sanctum.provider` and account `elevenlabs` / `xai`.
- **Accessibility:** `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`. Optionally add an access control with `.userPresence` so the key is read only after unlock.
- **Never in the bundle, UserDefaults or plist.** This is MASWE-0003 "Cryptographic Keys Stored Outside of Platform Keystore": https://mas.owasp.org/MASWE-0003
- **Logs and networking:** never log the key or put it in URLs. Send it only in the HTTPS `Authorization` or `xi-api-key` header.

---

## 4. LocalAuthentication: `LAContext` and context reuse

- **`.deviceOwnerAuthenticationWithBiometrics`:**
  - Has no passcode fallback.
  - A `userFallback` error means the user tapped the fallback button, so the app must offer its own PIN.
  - Biometry locks out after too many failures.
  - https://developer.apple.com/documentation/localauthentication/lapolicy/deviceownerauthenticationwithbiometrics
- **`.deviceOwnerAuthentication`** falls back to the device passcode. Avoid it for the vault: the passcode would then open the vault.
- **`evaluatePolicy(_:localizedReason:reply:)`** also has an `async throws -> Bool` form.
  - https://developer.apple.com/documentation/LocalAuthentication/LAContext/evaluatePolicy(_:localizedReason:reply:)
- **`NSFaceIDUsageDescription`** is required in Info.plist.
  - https://developer.apple.com/documentation/bundleresources/information-property-list/nsfaceidusagedescription
- **Detecting enrollment changes:**
  - `evaluatedPolicyDomainState` is deprecated, covering iOS 9 to 18.
  - Use `domainState` (`LADomainState`, iOS 18+) to show a friendly "Face ID changed, enter your PIN" message. Compare `context.domainState.biometry.stateHash` (`Data?`) with the value saved at enrollment.
    - https://developer.apple.com/documentation/localauthentication/ladomainstatebiometry
  - The real enforcement is still `.biometryCurrentSet`.
  - https://developer.apple.com/documentation/localauthentication/lacontext/evaluatedpolicydomainstate
  - https://developer.apple.com/documentation/localauthentication/lacontext/domainstate
- **`touchIDAuthenticationAllowableReuseDuration`** defaults to 0.
  - https://developer.apple.com/documentation/localauthentication/lacontext/touchidauthenticationallowablereuseduration

### 4.1 `kSecUseAuthenticationContext` rules

https://developer.apple.com/documentation/security/ksecuseauthenticationcontext (iOS 9+)
- **Not supplied:** a new context is created for the call, used once, and discarded.
- **Already authenticated:** the operation succeeds without prompting.
- **Not yet authenticated:** the system authenticates on that context, and the context can then be reused.

**Design pattern: one Face ID prompt per unlock.**
1. Create a single `LAContext`.
2. Set `localizedReason`, and `localizedFallbackTitle = "Use PIN"`.
3. Pass that context to the SE key restore and key agreement. One prompt then authorizes the unwrap of MK.
4. Call `context.invalidate()` when the vault locks.

### 4.2 Never gate on the boolean

- **MASTG:** a LocalAuthentication result used as a plain boolean is bypassable, for example by hooking `evaluatePolicy`. Bind authentication to Keychain or key operations instead.
  - https://mas.owasp.org/MASTG/0x06f-Testing-Local-Authentication
- **MASWE-0020:** bind authentication to keystore keys, and treat event-bound local auth as a weakness.
  - https://mas.owasp.org/MASWE-0020/
- **In Sanctum:** the only thing Face ID "returns" is the ability to perform the SE key agreement that produces the KEK. No `if success { showVault() }` path exists.

---

## 5. Secure Enclave key to wrap the master key

### 5.1 Facts

- **`SecureEnclave.P256.KeyAgreement.PrivateKey`:**
  - `init(compactRepresentable:accessControl:authenticationContext:)`. By default the access control is `AfterFirstUnlockThisDeviceOnly` with no flags, so always pass your own. Every parameter has a default (`compactRepresentable: Bool = true`, `authenticationContext: LAContext? = nil`), so the `PrivateKey(accessControl:authenticationContext:)` call in Section 5.2 compiles.
  - `init(dataRepresentation:authenticationContext:)`.
  - `dataRepresentation` is an opaque blob, encrypted by the SE, that is safe to store, for example in the Keychain.
  - `publicKey`, `sharedSecretFromKeyAgreement(with:)`, and conformance to `HPKEDiffieHellmanPrivateKey`.
  - https://developer.apple.com/documentation/cryptokit/secureenclave/p256/keyagreement/privatekey
  - https://developer.apple.com/documentation/cryptokit/secureenclave/p256/keyagreement/privatekey/init(compactrepresentable:accesscontrol:authenticationcontext:)
- **Check `SecureEnclave.isAvailable` first.** It is false on the Simulator.
  - https://developer.apple.com/documentation/cryptokit/secureenclave/isavailable
- **Limits:** P-256 only, existing keys cannot be imported, and an A7 or later chip is required. Use `.privateKeyUsage`.
  - https://developer.apple.com/documentation/security/protecting-keys-with-the-secure-enclave
- **SE background:** the Secure Enclave has a unique UID and never exposes key material.
  - https://support.apple.com/guide/security/secure-enclave-overview-sec59b0b31ff/web
- **HPKE (RFC 9180)** is available from iOS 17 as `HPKE.Sender` and `HPKE.Recipient`, with `encapsulatedKey`.
  - https://developer.apple.com/documentation/cryptokit/hpke

### 5.2 Wrap and unwrap (Design)

```swift
import CryptoKit
import LocalAuthentication

// Enrollment (vault creation, or after PIN/Recovery re-verification)
func makeBioWrap(masterKey: SymmetricKey, context: LAContext) throws -> (seBlob: Data, eph: Data, wrapped: Data) {
    var e: Unmanaged<CFError>?
    let ac = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly,
                                             [.privateKeyUsage, .biometryCurrentSet], &e)!
    let se = try SecureEnclave.P256.KeyAgreement.PrivateKey(accessControl: ac, authenticationContext: context)
    let eph = P256.KeyAgreement.PrivateKey()                      // software ephemeral
    let shared = try eph.sharedSecretFromKeyAgreement(with: se.publicKey)
    let kek = shared.hkdfDerivedSymmetricKey(using: SHA256.self, salt: Data("sanctum.bio.v1".utf8),
                                             sharedInfo: se.publicKey.x963Representation, outputByteCount: 32)
    let wrapped = try AES.GCM.seal(masterKey.withUnsafeBytes { Data($0) }, using: kek,
                                   authenticating: Data("MK".utf8)).combined!
    return (se.dataRepresentation, eph.publicKey.x963Representation, wrapped)
    // Persist seBlob + eph pubkey + wrapped as a Keychain item (WhenPasscodeSetThisDeviceOnly).
    // Discard eph private key.
}

// Unlock
func openBioWrap(seBlob: Data, ephPub: Data, wrapped: Data, context: LAContext) throws -> SymmetricKey {
    let se = try SecureEnclave.P256.KeyAgreement.PrivateKey(dataRepresentation: seBlob, authenticationContext: context)
    let shared = try se.sharedSecretFromKeyAgreement(with: P256.KeyAgreement.PublicKey(x963Representation: ephPub)) // Face ID here
    let kek = shared.hkdfDerivedSymmetricKey(using: SHA256.self, salt: Data("sanctum.bio.v1".utf8),
                                             sharedInfo: se.publicKey.x963Representation, outputByteCount: 32)
    let mk = try AES.GCM.open(AES.GCM.SealedBox(combined: wrapped), using: kek, authenticating: Data("MK".utf8))
    return SymmetricKey(data: mk)
}
```

- **On iOS 17+, HPKE can replace the hand-rolled ECDH, HKDF and GCM.** Verified signatures:
  - `var sender = try HPKE.Sender(recipientKey: se.publicKey, ciphersuite: .P256_SHA256_AES_GCM_256, info: Data("sanctum.bio.v1".utf8))`. `info:` is a required, non-optional `Data`.
  - `let wrapped = try sender.seal(mkBytes, authenticating: Data("MK".utf8))`. `seal` is `mutating`, so `sender` must be a `var`.
  - Persist `sender.encapsulatedKey` (`Data`) next to `wrapped`.
  - `var recipient = try HPKE.Recipient(privateKey: se, ciphersuite: .P256_SHA256_AES_GCM_256, info: <same info>, encapsulatedKey: enc)`, then `try recipient.open(wrapped, authenticating: Data("MK".utf8))`.
  - `SecureEnclave.P256.KeyAgreement.PrivateKey` conforms to `HPKEDiffieHellmanPrivateKey`, so it can be passed as `privateKey:`.
  - https://developer.apple.com/documentation/cryptokit/hpke/sender
  - https://developer.apple.com/documentation/cryptokit/hpke/recipient
  - https://developer.apple.com/documentation/cryptokit/hpke/ciphersuite/p256_sha256_aes_gcm_256
  - (Previously UNVERIFIED; confirmed in verification.)
- **Why this shape:**
  - The SE never exports the private key.
  - Every unwrap needs an SE operation gated by `.biometryCurrentSet`.
  - Biometric authentication is therefore bound to a cryptographic operation, which satisfies MASWE-0020 and MASWE-0022.

---

## 6. Data Protection and backups

- **`FileProtectionType.complete`:** the file "cannot be read from or written to while the device is locked or booting".
  - https://developer.apple.com/documentation/foundation/fileprotectiontype/complete
  - Index of levels: https://developer.apple.com/documentation/foundation/fileprotectiontype
- **Writing protected files:** use `Data.WritingOptions.completeFileProtection`, or set `.fileProtectionKey` on a URL or directory.
  - https://developer.apple.com/documentation/Foundation/NSData/WritingOptions/completeFileProtection
- **"Encrypting Your App's Files":**
  - There are four levels. The default is `completeUntilFirstUserAuthentication`.
  - A fifth case, `FileProtectionType.completeWhenUserInactive` (iOS 17+), also exists in the Foundation reference, but its page has no description. Do not use it until its behaviour is documented. https://developer.apple.com/documentation/foundation/fileprotectiontype/completewhenuserinactive
  - Observe `UIApplication.protectedDataWillBecomeUnavailableNotification` / `protectedDataDidBecomeAvailableNotification`, or implement the `UIApplicationDelegate` methods `applicationProtectedDataWillBecomeUnavailable(_:)` / `applicationProtectedDataDidBecomeAvailable(_:)`. Check `UIApplication.shared.isProtectedDataAvailable` before starting a write.
    - https://developer.apple.com/documentation/uikit/uiapplication/protecteddatawillbecomeunavailablenotification
  - https://developer.apple.com/documentation/uikit/encrypting-your-app-s-files
- **Class A timing:** the Class A (Complete) key is discarded about 10 seconds after lock.
  - https://support.apple.com/guide/security/data-protection-classes-secb010e978a/web
  - Keybags: https://support.apple.com/guide/security/keybags-for-data-protection-sec6483d5760/web
- **Where to set protection:** Apple DTS (Quinn) advises setting protection per file or directory rather than relying on the `com.apple.developer.default-data-protection` entitlement.
  - https://developer.apple.com/forums/thread/706258
  - https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.default-data-protection
- **Backup exclusion:**
  - `isExcludedFromBackup` "should not be used on user documents", and some file operations reset it.
  - Excluding is guidance, "not a mechanism to guarantee those items never appear in a backup". Reapply it on every save.
  - https://developer.apple.com/documentation/foundation/urlresourcevalues/isexcludedfrombackup
  - https://developer.apple.com/documentation/foundation/optimizing-your-app-s-data-for-iCloud-backup
- **iCloud Backup and keychain:** the keychain in iCloud Backup is bound to the device UID unless items sync.
  - https://support.apple.com/guide/security/icloud-backup-security-sec2c21e7f49/web

**Design decisions:**
- **Protection levels:**
  - `.complete` for every vault ciphertext file, thumbnail and index database.
  - Encryption is already end-to-end under MK. Data Protection is a second layer, and it ensures nothing is readable while the device is locked.
- **Background imports while locked:**
  - Writes to `.complete` files fail while the device is locked.
  - Either pause the import on `protectedDataWillBecomeUnavailableNotification`, or write the in-progress file as `.completeUnlessOpen`.
  - Apple on `.completeUnlessOpen`: files "can be created while the device is locked, but once closed, cannot be opened again until the device is unlocked. If the file is opened when unlocked, you may continue to access the file normally, even if the user locks the device." https://developer.apple.com/documentation/foundation/fileprotectiontype/completeunlessopen
  - **Corrected in verification:** the system does **not** reset the file to `.complete` when it closes. The app must do that itself: after the write finishes and the device is unlocked, set `.fileProtectionKey = .complete` on the file. Apple suggests the same change to avoid a small performance cost on open.
- **Backups:**
  - Ciphertext is safe in iCloud or Finder backups, because MK is never in the backup.
  - Excluding the vault from backup is a user choice. The default is "exclude", which matches "fully local", with a clear warning.
  - Even if ciphertext is backed up, restoring to a new phone needs the Recovery Key. The `ThisDeviceOnly` wraps do not come back.
- **Plaintext must never reach disk:**
  - No plaintext in `tmp/`, `Caches/`, `NSURLCache`, or the pasteboard.
  - Use `UIPasteboard` local-only options if copy is ever offered: MASTG-TEST-0280, https://mas.owasp.org/MASTG/tests/ios/MASVS-PLATFORM/MASTG-TEST-0280/
  - Thumbnails are decrypted into memory only.
- **Optional encrypted export file (Design):**
  - A "Sanctum Archive" (`.sanctum`) holds the vault files plus the `W_rec` header.
  - The user can AirDrop it or save it to Files. With the Recovery Key it restores on any device.
  - This is the safe answer to "what if I lose my phone".

---

## 7. Stream-decrypting video into AVPlayer

### 7.1 Facts

- **`resourceLoader(_:shouldWaitForLoadingOfRequestedResource:)`:**
  - Return `true` if you will load the request.
  - If you load asynchronously, "you must also store a strong reference" to the request.
  - Finish with `finishLoading()` or `finishLoading(with:)`.
  - Returning `false` makes the loader treat the load as failed.
  - Apple's example use: "decryption keys that have been specified using a custom URL scheme".
  - https://developer.apple.com/documentation/avfoundation/avassetresourceloaderdelegate/resourceloader(_:shouldwaitforloadingofrequestedresource:)
- **`resourceLoader(_:didCancel:)`:** requests are cancelled "when a loading request is superseded by new requests for data from the same resource". For example, a seek may cancel a prior range while you are still handling it.
  - https://developer.apple.com/documentation/avfoundation/avassetresourceloaderdelegate/resourceloader(_:didcancel:)-3nl51
- **`AVAssetResourceLoadingContentInformationRequest`:**
  - `contentType` is a UTI; a wrong value breaks playback.
  - `contentLength`, `isByteRangeAccessSupported`, `allowedContentTypes`.
  - Set these values before `finishLoading()`.
  - https://developer.apple.com/documentation/avfoundation/avassetresourceloadingcontentinformationrequest
- **`isByteRangeAccessSupported`** must be `true` for media, or "loading of the resource may fail". The same range may be requested more than once.
  - https://developer.apple.com/documentation/avfoundation/avassetresourceloadingcontentinformationrequest/isbyterangeaccesssupported
- **`isEntireLengthAvailableOnDemand`** (iOS 16+): set it to `true` when all data is available immediately, "because the custom URL scheme ultimately refers to files on local storage, which allows for significant data flow optimizations". It defaults to `false`. **Set it to `true` in Sanctum.**
  - https://developer.apple.com/documentation/avfoundation/avassetresourceloadingcontentinformationrequest/isentirelengthavailableondemand
- **`AVAssetResourceLoadingDataRequest`:**
  - Exposes `requestedOffset`, `requestedLength`, `currentOffset` and `requestsAllDataToEndOfResource`.
  - `respond(with:)` may be called incrementally.
  - Finishing early tells the media system the resource is shorter.
  - https://developer.apple.com/documentation/avfoundation/avassetresourceloadingdatarequest
  - https://developer.apple.com/documentation/avfoundation/avassetresourceloadingdatarequest/requestsalldatatoendofresource
- **`setDelegate(_:queue:)`:** the delegate is held weakly, and requests arrive on the queue you pass.
  - https://developer.apple.com/documentation/avfoundation/avassetresourceloader/setdelegate(_:queue:)
- **Custom scheme required.** The delegate is only consulted for a custom, non-`http(s)` and non-`file` URL scheme.
  - Apple's pages above refer to custom URL schemes, but no Apple page states the rule explicitly. The explicit rule comes from secondary sources: https://jaredsinclair.com/2016/09/03/implementing-avassetresourceload.html
  - **Partly UNVERIFIED.** It is universally relied on, so use `sanctum-vault://<fileID>.mp4`.
- **UNVERIFIED (secondary source):** the content-info request comes with a 2-byte data request, and each asset gets one content-info request plus many data requests. Handle both kinds of request within any loading request.

### 7.2 Delegate sketch (Design)

```swift
import AVFoundation
import UniformTypeIdentifiers

final class VaultVideoLoader: NSObject, AVAssetResourceLoaderDelegate {
    private let file: VaultCipherFile          // header parsed, DEK unwrapped, FileHandle open
    private let queue = DispatchQueue(label: "sanctum.video.loader")
    private var cache = (index: -1, plain: Data())   // last decrypted chunk

    init(file: VaultCipherFile) { self.file = file }

    func makeAsset() -> AVURLAsset {
        let asset = AVURLAsset(url: URL(string: "sanctum-vault://\(file.id.uuidString).mp4")!)
        asset.resourceLoader.setDelegate(self, queue: queue)   // keep `self` alive (weak ref)
        return asset
    }

    func resourceLoader(_ rl: AVAssetResourceLoader,
                        shouldWaitForLoadingOfRequestedResource req: AVAssetResourceLoadingRequest) -> Bool {
        if let info = req.contentInformationRequest {
            info.contentType = file.uti                        // e.g. UTType.mpeg4Movie.identifier / .quickTimeMovie
            info.contentLength = Int64(file.plaintextLength)
            info.isByteRangeAccessSupported = true
            info.isEntireLengthAvailableOnDemand = true        // iOS 16+
        }
        guard let dr = req.dataRequest else { req.finishLoading(); return true }
        do {
            var offset = UInt64(dr.currentOffset != 0 ? dr.currentOffset : dr.requestedOffset)
            let end: UInt64 = dr.requestsAllDataToEndOfResource
                ? file.plaintextLength
                : min(file.plaintextLength, UInt64(dr.requestedOffset) + UInt64(dr.requestedLength))
            while offset < end {
                if req.isCancelled { return true }
                let idx = Int(offset / file.chunkSize)
                let plain = try chunk(idx)                     // decrypt + verify one chunk
                let start = Int(offset - UInt64(idx) * file.chunkSize)
                let take = min(plain.count - start, Int(end - offset))
                dr.respond(with: plain.subdata(in: start ..< start + take))
                offset += UInt64(take)
            }
            req.finishLoading()
        } catch {
            req.finishLoading(with: error)                     // tag failure => tampered file
        }
        return true
    }

    func resourceLoader(_ rl: AVAssetResourceLoader, didCancel req: AVAssetResourceLoadingRequest) {
        // loop above checks req.isCancelled; nothing else to release in the synchronous design
    }

    private func chunk(_ i: Int) throws -> Data {
        if cache.index == i { return cache.plain }
        let p = try file.decryptChunk(i)                       // reads 136 + i*(S+16), len S+16 (or tail)
        cache = (i, p); return p
    }
}
```

- **Performance notes (Design):**
  - Keep a small LRU of decrypted chunks, 2 to 4 entries. AVPlayer often re-reads the `moov` atom and nearby ranges.
  - Run the loader on its own serial queue. The decrypt of a 256 KiB chunk is short.
  - Move to a concurrent queue with per-request tasks only if profiling shows stalls when seeking.
- **Faststart:** prefer MP4 files with the `moov` atom at the front, so playback can start without first reading the tail of the file.
  - Re-muxing at import with `AVAssetExportSession` must write to an encrypted sink, or to a `.complete` temp file that is deleted immediately.
  - **UNVERIFIED:** whether `AVAssetExportSession` can target a custom sink. It probably cannot, so use the temp-file route and wipe it afterwards.
- **Memory hygiene:** zero plaintext buffers when the player is dismissed. `Data` cannot be reliably zeroed, so use `[UInt8]` or `UnsafeMutableRawBufferPointer` for hot buffers.

---

## 8. Privacy screen, screenshots and screen recording

### 8.1 App-switcher snapshot

- **`ScenePhase.inactive`:** the scene may be visible in the app switcher. Read the phase with `@Environment(\.scenePhase)`.
  - https://developer.apple.com/documentation/swiftui/scenephase/inactive
  - https://developer.apple.com/documentation/SwiftUI/ScenePhase
- **When the snapshot is taken:** after the app's background transition returns. Remove sensitive information before then.
  - https://developer.apple.com/documentation/uikit/preparing-your-ui-to-run-in-the-background
- **Where snapshots live:** under `Library/SplashBoard/Snapshots`.
  - MASTG-KNOW-0099: https://mas.owasp.org/MASTG/knowledge/ios/MASVS-STORAGE/MASTG-KNOW-0099
  - MASTG-TEST-0290, the runtime check: https://mas.owasp.org/MASTG/tests/ios/MASVS-PLATFORM/MASTG-TEST-0290

```swift
@main struct SanctumApp: App {
    @Environment(\.scenePhase) private var phase
    @StateObject private var vault = VaultSession()
    var body: some Scene {
        WindowGroup {
            RootView()
                .overlay { if phase != .active { PrivacyShield() } }   // opaque brand view, no content
                .onChange(of: phase) { _, p in
                    if p == .background { vault.lock() }                 // drop MK, invalidate LAContext
                }
        }
    }
}
```

- **Design:**
  - Cover on `.inactive`, which handles the switcher, Control Center and notification pull-down.
  - Lock on `.background`, or after a user-configurable grace period.
  - Show the shield immediately, before any async work.

### 8.2 Screen recording, mirroring and AirPlay

- **`UIScreen.isCaptured` is deprecated** (iOS 11.0 to 27.0).
  - Use `UITraitCollection.sceneCaptureState` (iOS 17+). Its type `UISceneCaptureState` has `.active`, `.inactive` and `.unspecified`.
  - FairPlay-protected video is blacked out in captures; audio is not.
  - https://developer.apple.com/documentation/uikit/uiscreen/isCaptured
  - https://developer.apple.com/documentation/uikit/uitraitcollection/scenecapturestate
  - https://developer.apple.com/documentation/uikit/uiscenecapturestate
- **`UIScreen.capturedDidChangeNotification`** (iOS 11+) is the legacy change signal.
  - https://developer.apple.com/documentation/uikit/uiscreen/captureddidchangenotification
- **SwiftUI `@Environment(\.isSceneCaptured)`:**
  - Does not distinguish recording, AirPlay mirroring or remote control. Apple recommends redacting sensitive views while it is true.
  - https://developer.apple.com/documentation/swiftui/protecting-sensitive-content-when-screen-sharing
  - `EnvironmentValues.isSceneCaptured` is **iOS 17.0+**, the same floor as `sceneCaptureState`. (Previously UNVERIFIED; confirmed in verification.) https://developer.apple.com/documentation/swiftui/environmentvalues/isscenecaptured

```swift
struct VaultGrid: View {
    @Environment(\.isSceneCaptured) private var captured
    var body: some View {
        Grid()
            .blur(radius: captured ? 40 : 0)
            .overlay { if captured { CaptureNotice() } }   // "Hidden while your screen is being shared"
    }
}
```

### 8.3 Screenshots

- **Detection only, after the fact.** `UIApplication.userDidTakeScreenshotNotification` is posted after the screenshot is taken, so it cannot block it.
  - https://developer.apple.com/documentation/UIKit/UIApplication/userDidTakeScreenshotNotification
- **Design:**
  - Show a discreet toast ("Screenshot saved to Photos, outside your vault").
  - Optionally offer to import that screenshot into the vault and delete the original. This reuses the import-and-delete flow.
- **Do not ship the "secure text field layer" trick.** It hides views in screenshots by hosting them inside a `UITextField` with `isSecureTextEntry`.
  - **UNVERIFIED** and undocumented. It relies on private rendering behaviour that can break with any iOS release.
  - OWASP MASWE-0038 expects masking and redaction, plus platform protections where they exist. iOS offers no public `FLAG_SECURE` equivalent.
  - https://mas.owasp.org/MASWE-0038

---

## 9. Recovery design: "don't make it impossible to get it back" (Design)

| Situation | What still works | Flow |
|---|---|---|
| Face ID fails or is locked out | PIN | `userFallback` or lockout error, then the PIN screen, then `W_pin` |
| Face re-enrolled, or a new face added | PIN or Recovery Key | `.biometryCurrentSet` item is invalidated. Prompt for PIN, then re-create `W_bio` (MASWE-0022: re-verify first) |
| Forgot PIN | Face ID, then the Recovery Key | If Face ID works, the user may set a new PIN. Otherwise use the Recovery Key, then set a new PIN and new `W_pin` |
| Face ID unusable **and** PIN forgotten | Recovery Key | Unwrap with `W_rec`, then re-enroll both |
| Device passcode turned off | Recovery Key | ThisDeviceOnly items are deleted (Section 3.3). Detect at launch and route to recovery |
| New phone, restore, or lost phone | Recovery Key plus a backup or export of the ciphertext | Import the `.sanctum` archive or restored files, then enter the Recovery Key |
| Recovery Key lost **and** PIN forgotten **and** Face ID unusable | Nothing | Unrecoverable by design. State this plainly during setup |

- **Recovery Key setup:**
  - Generate 160 random bits with `SecRandomCopyBytes` or `SymmetricKey(size:)`.
  - Show it as 4 groups of base32 text with a checksum, plus a QR code.
  - Offer "Save to Passwords". **UNVERIFIED:** the API for writing to the iOS Passwords app. Otherwise, the user writes it down or prints it.
  - Force a re-type of 2 random groups before creating the vault.
- **`W_rec` storage:**
  - `KEK_rec = HKDF(RecoveryKey, salt = vaultSalt, info = "sanctum.rec.v1")`, then `W_rec = AES.GCM.seal(MK)`.
  - Store `W_rec` in the vault header file, which is backed up and exported with the data. Do not keep it only in the Keychain.
- **Rotation:**
  - Changing the PIN rewraps only `W_pin`. MK and the files stay unchanged.
  - Regenerating the Recovery Key rewraps only `W_rec`.
- **Optional:** a "trusted second device" or iCloud Keychain-synced recovery wrap. This conflicts with "fully local" and "no one but me", so leave it off and opt-in only.

---

## 10. OWASP MASVS mapping checklist

Sources:
- MASVS controls: https://github.com/OWASP/masvs/raw/refs/heads/master/OWASP_MASVS.yaml
- Category pages: https://mas.owasp.org/MASVS-STORAGE-1/ and https://mas.owasp.org/MASVS-PLATFORM-3/

| Control | Statement | Sanctum implementation |
|---|---|---|
| MASVS-STORAGE-1 | "The app securely stores sensitive data." | Sections 1, 6. Chunked AEAD, `.complete` file protection, no plaintext temp files (MASWE-0001 to 0004) |
| MASVS-STORAGE-2 | Prevent leakage of sensitive data | Sections 6, 8. Backup policy, pasteboard, snapshots (MASWE-0038 maps here too) |
| MASVS-CRYPTO-1 | "The app employs current strong cryptography and uses it according to industry best practices." https://mas.owasp.org/MASVS-CRYPTO-1 | AES-256-GCM or ChaCha20-Poly1305, STREAM nonces, NIST SP 800-38D limits, OWASP KDF parameters |
| MASVS-CRYPTO-2 | "The app performs key management according to industry best practices." https://mas.owasp.org/MASVS-CRYPTO-2 | Sections 0, 5, 9. MK, KEK and DEK hierarchy, SE-bound wrap, keys in the Keychain (MASWE-0003), rotation by rewrap |
| MASVS-AUTH-2 | "The app performs local authentication securely according to the platform best practices." | Section 4. Crypto-bound biometrics, `.biometryCurrentSet` (MASWE-0022), no boolean gate (MASWE-0020), PIN rate-limited and device-bound |
| MASVS-PLATFORM-3 | "The app uses the user interface securely." | Section 8. Switcher shield, capture redaction, screenshot notice (MASWE-0038, MASTG-TEST-0290) |

**Test plan items:**
- Replay MASTG-TEST-0290: background the app on every sensitive screen, then inspect the `SplashBoard/Snapshots` directory.
- Fuzz the file format with random truncations and chunk swaps. Each must throw, never render garbage.
- Add a face in Settings and confirm the vault demands the PIN.
- Turn off the device passcode, relaunch, and confirm the app routes to Recovery Key entry.

---

## 11. UNVERIFIED items to confirm before implementation

1. **CryptoKit has no PBKDF2.** This comes only from secondary sources; it is consistent with the CryptoKit index. CommonCrypto or swift-crypto CryptoExtras provide it.
2. **Rate limiting and key mixing for `.applicationPassword`.** Apple does not document whether wrong attempts are throttled, or how the password is mixed into the item key.
3. **The AVAssetResourceLoader delegate fires only for custom URL schemes.** Apple's pages imply this but do not state it; secondary sources state it.
4. **Two-byte data request alongside the content-info request.** This loading pattern comes from a secondary source.
5. ~~Exact `HPKE.Sender` and `HPKE.Recipient` initializer labels and ciphersuite constant names.~~ **Resolved:** confirmed in verification (Section 5.2).
6. ~~`FileProtectionType.completeUnlessOpen` exact semantics.~~ **Resolved:** read the page in verification. There is no automatic reset to `.complete` (Section 6).
7. ~~Minimum OS version for SwiftUI `isSceneCaptured`.~~ **Resolved:** iOS 17.0 (Section 8.2).
8. **`AVAssetExportSession` cannot write to a custom (encrypted) sink.** This is an assumption, not a documented fact.
9. **API to save a generated Recovery Key into the iOS Passwords app.**
10. **Relative AES-GCM vs ChaChaPoly throughput on A-series chips.** No Apple primary source found; benchmark it.
11. **The "secure text field" screenshot-hiding trick.** It is undocumented. Do not ship it.

---

## 12. Sources

**Apple: CryptoKit**
- https://developer.apple.com/documentation/cryptokit/aes/gcm
- https://developer.apple.com/documentation/cryptokit/aes/gcm/seal(_:using:nonce:authenticating:)
- https://developer.apple.com/documentation/cryptokit/aes/gcm/sealedbox
- https://developer.apple.com/documentation/cryptokit/aes/gcm/sealedbox/combined
- https://developer.apple.com/documentation/cryptokit/aes/gcm/nonce
- https://developer.apple.com/documentation/cryptokit/aes/gcm/nonce/init(data:)
- https://developer.apple.com/documentation/cryptokit/chachapoly
- https://developer.apple.com/documentation/cryptokit/chachapoly/seal(_:using:nonce:authenticating:)
- https://developer.apple.com/documentation/cryptokit/hkdf
- https://developer.apple.com/documentation/cryptokit/aes
- https://developer.apple.com/documentation/cryptokit/hpke
- https://developer.apple.com/documentation/cryptokit/secureenclave/isavailable
- https://developer.apple.com/documentation/cryptokit/secureenclave/p256/keyagreement/privatekey
- https://developer.apple.com/documentation/cryptokit/secureenclave/p256/keyagreement/privatekey/init(compactrepresentable:accesscontrol:authenticationcontext:)

**Apple: Security and LocalAuthentication**
- https://developer.apple.com/documentation/security/secaccesscontrolcreateflags (plus the `biometryany`, `biometrycurrentset`, `userpresence`, `applicationpassword` and `privatekeyusage` subpages)
- https://developer.apple.com/documentation/security/secaccesscontrolcreatewithflags(_:_:_:_:)
- https://developer.apple.com/documentation/security/ksecattraccessiblewhenpasscodesetthisdeviceonly
- https://developer.apple.com/documentation/security/ksecuseauthenticationcontext
- https://developer.apple.com/documentation/security/keychain_services/keychain_items/restricting_keychain_item_accessibility
- https://developer.apple.com/documentation/security/protecting-keys-with-the-secure-enclave
- https://developer.apple.com/documentation/localauthentication/accessing_keychain_items_with_face_id_or_touch_id
- https://developer.apple.com/documentation/localauthentication/logging-a-user-into-your-app-with-face-id-or-touch-id
- https://developer.apple.com/documentation/localauthentication/lapolicy/deviceownerauthenticationwithbiometrics
- https://developer.apple.com/documentation/LocalAuthentication/LAContext/evaluatePolicy(_:localizedReason:reply:)
- https://developer.apple.com/documentation/localauthentication/lacontext/evaluatedpolicydomainstate
- https://developer.apple.com/documentation/localauthentication/lacontext/domainstate
- https://developer.apple.com/documentation/localauthentication/lacontext/touchidauthenticationallowablereuseduration
- https://developer.apple.com/documentation/localauthentication/lacontext/setcredential(_:type:)
- https://developer.apple.com/documentation/localauthentication/lacredentialtype/applicationpassword
- https://developer.apple.com/documentation/bundleresources/information-property-list/nsfaceidusagedescription
- CommonCrypto header: https://github.com/apple-oss-distributions/CommonCrypto/blob/main/include/CommonKeyDerivation.h
- swift-crypto PBKDF2: https://github.com/apple/swift-crypto/blob/main/Sources/CryptoExtras/Key%20Derivation/PBKDF2/PBKDF2.swift

**Apple: Foundation, UIKit, SwiftUI and AVFoundation**
- https://developer.apple.com/documentation/foundation/fileprotectiontype and https://developer.apple.com/documentation/foundation/fileprotectiontype/complete
- https://developer.apple.com/documentation/Foundation/NSData/WritingOptions/completeFileProtection
- https://developer.apple.com/documentation/uikit/encrypting-your-app-s-files
- https://developer.apple.com/documentation/foundation/urlresourcevalues/isexcludedfrombackup
- https://developer.apple.com/documentation/foundation/optimizing-your-app-s-data-for-iCloud-backup
- https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.default-data-protection
- https://developer.apple.com/forums/thread/706258
- https://developer.apple.com/documentation/avfoundation/avassetresourceloader
- https://developer.apple.com/documentation/avfoundation/avassetresourceloader/setdelegate(_:queue:)
- https://developer.apple.com/documentation/avfoundation/avassetresourceloaderdelegate
- https://developer.apple.com/documentation/avfoundation/avassetresourceloaderdelegate/resourceloader(_:shouldwaitforloadingofrequestedresource:)
- https://developer.apple.com/documentation/avfoundation/avassetresourceloaderdelegate/resourceloader(_:didcancel:)-3nl51
- https://developer.apple.com/documentation/avfoundation/avassetresourceloadingrequest/finishloading(with:)
- https://developer.apple.com/documentation/avfoundation/avassetresourceloadingcontentinformationrequest (plus the `isbyterangeaccesssupported`, `contentlength` and `isentirelengthavailableondemand` subpages)
- https://developer.apple.com/documentation/avfoundation/avassetresourceloadingdatarequest (plus the `requestsalldatatoendofresource` and `requestedoffset` subpages)
- https://developer.apple.com/documentation/uikit/uiscreen/isCaptured
- https://developer.apple.com/documentation/uikit/uiscreen/captureddidchangenotification
- https://developer.apple.com/documentation/uikit/uitraitcollection/scenecapturestate
- https://developer.apple.com/documentation/uikit/uiscenecapturestate
- https://developer.apple.com/documentation/UIKit/UIApplication/userDidTakeScreenshotNotification
- https://developer.apple.com/documentation/swiftui/protecting-sensitive-content-when-screen-sharing
- https://developer.apple.com/documentation/SwiftUI/ScenePhase and https://developer.apple.com/documentation/swiftui/scenephase/inactive
- https://developer.apple.com/documentation/uikit/preparing-your-ui-to-run-in-the-background

**Apple Platform Security**
- https://support.apple.com/guide/security/data-protection-classes-secb010e978a/web
- https://support.apple.com/guide/security/keychain-data-protection-secb0694df1a/web
- https://support.apple.com/guide/security/keybags-for-data-protection-sec6483d5760/web
- https://support.apple.com/guide/security/secure-enclave-overview-sec59b0b31ff/web
- https://support.apple.com/guide/security/icloud-backup-security-sec2c21e7f49/web
- https://help.apple.com/pdf/security/en_US/apple-platform-security-guide.pdf

**OWASP**
- https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- https://github.com/OWASP/masvs/raw/refs/heads/master/OWASP_MASVS.yaml
- https://mas.owasp.org/MASVS-STORAGE-1/
- https://mas.owasp.org/MASVS-CRYPTO-1
- https://mas.owasp.org/MASVS-CRYPTO-2
- https://mas.owasp.org/MASVS-PLATFORM-3/
- https://mas.owasp.org/MASWE/MASVS-STORAGE/MASWE-0001
- https://mas.owasp.org/MASWE-0003
- https://mas.owasp.org/MASWE-0020/
- https://mas.owasp.org/MASWE-0022
- https://mas.owasp.org/MASWE-0038
- https://mas.owasp.org/MASTG/0x06f-Testing-Local-Authentication
- https://mas.owasp.org/MASTG/knowledge/ios/MASVS-STORAGE/MASTG-KNOW-0099
- https://mas.owasp.org/MASTG/tests/ios/MASVS-PLATFORM/MASTG-TEST-0290
- https://mas.owasp.org/MASTG/tests/ios/MASVS-PLATFORM/MASTG-TEST-0280/

**Standards and reference designs**
- NIST SP 800-38D: https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38D.pdf
- NIST SP 800-38D Rev. 1 pre-draft (2026): https://csrc.nist.gov/pubs/sp/800/38/d/r1/2prd
- STREAM / OAE2: https://eprint.iacr.org/2015/189.pdf and https://eprint.iacr.org/2020/1019.pdf
- Tink Streaming AEAD: https://developers.google.com/tink/streaming-aead and https://developers.google.com/tink/streaming-aead/aes_gcm_hkdf_streaming
- age v1 spec: https://c2sp.org/age@v1.0.0
- Secondary, for the AVAssetResourceLoader custom-scheme pattern: https://jaredsinclair.com/2016/09/03/implementing-avassetresourceload.html

---

## Verification

Verification pass, 2026-12-21. I re-checked the claims most likely to break code against primary sources: Apple's documentation JSON (`developer.apple.com/tutorials/data/documentation/<path>.json`, the data behind each doc page), the CommonCrypto and swift-crypto sources on GitHub, OWASP, and Google Tink.

### Confirmed as written

| Claim | Source checked |
|---|---|
| `SecureEnclave.P256.KeyAgreement.PrivateKey.init(compactRepresentable: Bool = true, accessControl: SecAccessControl = …kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly, [] …, authenticationContext: LAContext? = nil)`. The default really is AfterFirstUnlockThisDeviceOnly with no flags. `init(dataRepresentation:authenticationContext:)` exists. The key conforms to `HPKEDiffieHellmanPrivateKey` | https://developer.apple.com/documentation/cryptokit/secureenclave/p256/keyagreement/privatekey |
| `AES.GCM.Nonce(data:)` throws when given fewer than 12 bytes | swift-crypto `Sources/Crypto/AEADs/Nonces.swift`, which mirrors the CryptoKit API |
| CommonCrypto constants: `kCCPBKDF2 = 2`, `kCCPRFHmacAlgSHA256 = 3`, `kCCPRFHmacAlgSHA512 = 5`. Signature `CCKeyDerivationPBKDF(…, const char *password, …, unsigned rounds, uint8_t *derivedKey, size_t derivedKeyLen)`. `CCCalibratePBKDF` returns at least 10,000 | https://github.com/apple-oss-distributions/CommonCrypto/blob/main/include/CommonKeyDerivation.h |
| swift-crypto `KDF.Insecure.PBKDF2.deriveKey(from:salt:using:outputByteCount:rounds:)` throws when rounds are below 210,000 | swift-crypto `CryptoExtras/Key Derivation/PBKDF2/PBKDF2.swift` |
| OWASP: Argon2id m=19456, t=2, p=1 (plus the 46/12/9/7 MiB alternatives). PBKDF2-HMAC-SHA256 600,000, SHA512 220,000, SHA1 1,400,000 (legacy). PBKDF2 when FIPS-140 is required | OWASP Password Storage Cheat Sheet (GitHub source) |
| MASWE-0022 quotes on `biometryCurrentSet` and on "Unsafe Invalidation Recovery" | https://mas.owasp.org/MASWE-0022/ |
| `.biometryAny` and `.biometryCurrentSet` are iOS 11.3+. `.userPresence` is iOS 8+ ("Biometry doesn't have to be available or enrolled"). `.privateKeyUsage` quote is accurate | `security/secaccesscontrolcreateflags/*` |
| `evaluatedPolicyDomainState`: iOS 9.0, deprecated in 18.0. `domainState`: `LADomainState`, iOS 18.0+ | `localauthentication/lacontext/*` |
| `kSecUseAuthenticationContext` reuse rules (iOS 9+). `touchIDAuthenticationAllowableReuseDuration` defaults to 0. `setCredential(_ credential: Data?, type:) -> Bool` | `security/ksecuseauthenticationcontext`, `localauthentication/lacontext/*` |
| `UIScreen.isCaptured`: iOS 11.0, deprecated in 27.0. `UITraitCollection.sceneCaptureState`: iOS 17.0+. `capturedDidChangeNotification`: iOS 11+ | `uikit/uiscreen/iscaptured`, `uikit/uitraitcollection/scenecapturestate` |
| `isEntireLengthAvailableOnDemand` is iOS 16.0+. `resourceLoader(_:didCancel:)` quote is accurate. `AVAssetResourceLoadingRequest.isCancelled` exists (iOS 7+) | `avfoundation/*` |
| HKDF is iOS 14+. `SecureEnclave.isAvailable` is iOS 13+ | `cryptokit/hkdf`, `cryptokit/secureenclave/isavailable` |
| Tink IV = `NoncePrefix(7) ‖ i (4-byte BE) ‖ b`, header = `len ‖ Salt ‖ NoncePrefix`, at most 2^32 segments. Note: Tink's per-segment AAD is empty, because the associated data goes into HKDF `info` | https://developers.google.com/tink/streaming-aead/aes_gcm_hkdf_streaming |

### Corrected in place

1. **In-place `AES.GCM.seal(inPlace:)` / `open(inPlace:)`** were described as "newer" and "beta". Both are **iOS 27.0+** (not beta) and take `MutableRawSpan`, so they need an availability guard (Section 1.1).
2. **`AES.KeyWrap`** had no version. It is **iOS 15+**, one release later than HKDF (Section 1.1).
3. **swift-crypto PBKDF2 and BoringSSL.** The brief said it "pulls BoringSSL into the app". On Apple platforms the PBKDF2 runs on CommonCrypto, but the `CryptoExtras` target still depends on `CCryptoBoringSSL`, so BoringSSL is still linked. The `HashFunction` and `unsafeUncheckedRounds` details were also added (Section 2.2).
4. **HPKE signatures**, previously UNVERIFIED, are now confirmed, with two details that would break naive code. `info:` is a required `Data`, and `HPKE.Sender.seal` / `HPKE.Recipient.open` are `mutating`, so both need `var`. `encapsulatedKey` must also be persisted (Section 5.2).
5. **`.completeUnlessOpen`.** The brief said the file "is reset to `.complete` when it closes". Apple documents no automatic reset, so the app must set `.complete` itself once the device is unlocked (Section 6).
6. **Protected-data notification names.** The bare `protectedDataWillBecomeUnavailable` is not a symbol. The real names are `UIApplication.protectedDataWillBecomeUnavailableNotification` and the delegate method `applicationProtectedDataWillBecomeUnavailable(_:)` (Section 6).
7. **`FileProtectionType.completeWhenUserInactive`** (iOS 17+) exists but was missing. It has no documentation, so it is noted and not to be used (Section 6).
8. **`isSceneCaptured` minimum OS**, previously UNVERIFIED, is iOS 17.0 (Section 8.2).
9. **`LADomainState` usage.** Added the concrete comparison field, `domainState.biometry.stateHash` (Section 4).

### Still UNVERIFIED after this pass

These have no primary source: the custom-URL-scheme requirement for `AVAssetResourceLoader` (Apple implies it but never states it), the 2-byte content-info data request, rate limiting for `.applicationPassword`, `AVAssetExportSession` custom sinks, the API for writing to the Passwords app, the AES-GCM vs ChaChaPoly throughput comparison, and the claim that CryptoKit has no PBKDF2. For the last one, the CryptoKit index still lists no PBKDF2, and swift-crypto puts it in `CryptoExtras` under `KDF.Insecure`, which supports the claim.
