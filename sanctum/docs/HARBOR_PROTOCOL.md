# Harbor protocol (Sanctum ⇄ your Mac) and the Sealed Inbox format

**Harbor** is Sanctum's companion on the owner's Mac. It does two things:

1. **Mirror:** it stores an exact copy of the vault's *ciphertext*. It never holds a key, so it can't read anything it stores.
2. **Night shift:** it runs restyle jobs through Draw Things on the same Mac and seals each result to the vault's inbox public key. The only things Harbor keeps on disk are those sealed results.

The phone reaches Harbor over **Tailscale**: the tailnet IP or MagicDNS name, port **7878**, plain HTTP. Tailscale's WireGuard encrypts the link end to end. Every request carries the pairing token.

## Pairing
- `harbor pair` on the Mac creates a 32-byte random token, stores it in `~/Library/Application Support/Harbor/config.json` (mode 0600), and prints it as base64url along with a QR code drawn in the terminal. The QR encodes `sanctum-harbor://pair?host=<tailscale-ip>:7878&token=<base64url>&name=<mac name>`.
- The pairing link may also carry `vault=<uuid>`, a mirror id. The phone accepts it (Restore from Mac fills it in) and ignores an invalid one; `harbor pair` doesn't add it today.
- The phone accepts only tailnet or local hosts in `host=` (and refuses a stored one that isn't): IPv4 in 100.64.0.0/10, 10/8, 172.16/12, 192.168/16, 169.254/16 or 127/8; IPv6 in fc00::/7, fe80::/10 or ::1; a name ending in `.ts.net` or `.local`, or a single-label name. Any other host is rejected as an invalid link, so the token never goes over plain HTTP to the internet.
- On the phone: Settings → Mac Mirror → Pair. The owner scans the QR or pastes the line. The token goes into the Keychain (service `app.sanctum.harbor`, account `token`, AfterFirstUnlockThisDeviceOnly). The host goes into UserDefaults (`harbor.host`).
- Every request sends `Authorization: Bearer <token>`. Harbor compares tokens in constant time, answers 401 on a mismatch, and after 20 failed attempts in 10 minutes from one IP, waits 10 seconds before each answer to that IP.

## Common rules
- JSON bodies are UTF-8. Dates are ISO-8601.
- Harbor logs only method, path template, status and duration, never tokens or bodies.
- A `{vault}` is the vault's mirror id: a lowercase UUID the phone creates once per slot and stores in UserDefaults as `mirror.vaultID.<slot>`.
- Every UUID on the wire is lowercase: mirror ids, job ids, inbox file names and the ids inside SNX1 headers (`parentItemID`). Readers should still accept either case.
- A `{path}` is a relative path inside the vault folder: `keys.json`, `index.snc`, `blobs/ab/<uuid>.<variant>.snc`. Allowed characters are `[A-Za-z0-9._/-]`. No segment may be `..` or empty, and the whole path may be at most 200 characters. The phone sends paths percent-encoded. Harbor rejects anything else with 400.

## Endpoints
| Method | Path | Body / answer |
|---|---|---|
| GET | `/v1/hello` | → `{"name":"My MacBook Pro","version":"1.0","freeBytes":123,"drawThings":true,"drawThingsURL":"http://127.0.0.1:7860"}`. `drawThings` is the result of a 1-second probe of Draw Things' `GET /sdapi/v1/options`. |
| GET | `/v1/vaults` | → `{"vaults":[{"id":"…","files":12,"bytes":123,"updatedAt":"…"}]}`, newest first, no hashing (for Restore from Mac on a fresh phone) |
| GET | `/v1/vaults/{vault}/manifest` | → `{"files":[{"path":"…","size":123,"sha256":"hex"}]}` (empty list for an unknown vault) |
| PUT | `/v1/vaults/{vault}/files/{path}` | raw bytes, header `X-Sanctum-SHA256: <hex>`. Harbor streams them to a temp file, checks the hash, `fsync`s, then renames atomically. → 204, or 422 on a hash mismatch. Maximum 8 GiB. |
| GET | `/v1/vaults/{vault}/files/{path}` | → raw bytes (`Content-Length`, `X-Sanctum-SHA256`) |
| DELETE | `/v1/vaults/{vault}/files/{path}` | → 204 |
| POST | `/v1/jobs` | Night shift. → `{"jobID":"uuid"}`. Body below. |
| GET | `/v1/jobs/{id}` | → `{"status":"queued|running|done|failed|cancelled","done":3,"total":12,"message":"…"}` |
| DELETE | `/v1/jobs/{id}` | cancels → 204 |
| GET | `/v1/inbox/{vault}` | → `{"items":[{"name":"<uuid>.snx","size":123,"createdAt":"…"}]}` |
| GET | `/v1/inbox/{vault}/{name}` | → raw sealed bytes |
| DELETE | `/v1/inbox/{vault}/{name}` | → 204 (the phone calls this after importing) |

Storage on the Mac: `~/Library/Application Support/Harbor/vaults/<vault>/…` (mirror) and `…/inbox/<vault>/` (sealed results).
The manifest's `sha256` values are cached in a `manifest.json` per vault, keyed on size and mtime.

### Night-shift job body
```json
{
  "vault": "<mirror vault id>",
  "recipientPublicKey": "<base64 X25519 raw 32 bytes: the slot's inbox public key>",
  "style": { "prompt": "35mm film still, Kodak Portra 400, soft grain", "negativePrompt": "", "strength": 0.45,
             "steps": 24, "guidance": 5.5, "seed": -1, "model": "" },
  "items": [ { "id": "<source item uuid>", "jpegBase64": "<preview JPEG, long edge ≤ 1536>" } ]
}
```
Harbor keeps the job in memory only; plaintext inputs never touch disk. It runs the items one at a time against Draw Things: `POST http://127.0.0.1:7860/sdapi/v1/img2img` with exactly one `init_images` entry and `width`/`height` equal to the input's pixel size, rounded down to a multiple of 64. It sends only keys that Draw Things accepts (`prompt`, `negative_prompt`, `strength`, `steps`, `guidance_scale`, `seed`, `width`, `height`, `init_images`, and `model` when it is non-empty). Each result is sealed (see below) with metadata `{kind:"photo", uti:"public.png", source:"studio", parentItemID, generation:{providerID:"drawthings-nightshift", model, prompt, parameters}}` and written to the inbox. The job's plaintext is dropped once it finishes. Unless the user overrides it with `harbor config --drawthings URL`, Harbor uses `http://127.0.0.1:7860`.

## Sealed Inbox format "SNX1"
Anyone holding a slot's **inbox public key** (an X25519 key, `VaultKeyFile.intruderPublicKey`) can write a vault item. Only the unlocked vault can read it. This is the format for Harbor results and for the share extension's drops.

```
"SNX1" (4 bytes) | ephemeral X25519 public key (32) | AES-GCM combined (12-byte nonce || ciphertext || 16-byte tag)
key  = HKDF-SHA256(ECDH(ephemeral, recipient), salt = ephemeralPub || recipientPub, info = "sanctum.inbox.v1", 32 bytes)
AAD  = "SNX1" || ephemeralPub
plaintext = UInt32 big-endian header length | header JSON (UTF-8) | payload bytes
header JSON = {"kind":"photo|video|livePhoto|gif|audio","uti":"public.png","source":"studio|files|…",
               "createdAt":"ISO-8601","filename":"optional","parentItemID":"optional uuid",
               "generation":{optional GenerationMeta-shaped object}}
```
The phone opens these with the slot's inbox private key, which is unwrapped from `VaultKeyFile.intruderPrivateKeySealed` with the master key. It then imports each one through `VaultStore.add(data:metadata:)`.
Payloads in a single SNX1 are capped at 512 MiB; anything larger must go another way. Intruder photos keep their own older format, and that's fine because the two formats never meet.
