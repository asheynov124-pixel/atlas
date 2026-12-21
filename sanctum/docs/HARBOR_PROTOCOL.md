# Harbor protocol (Sanctum ⇄ your Mac) and the Sealed Inbox format

**Harbor** is Sanctum's companion on the owner's Mac. It does two things:

1. **Mirror:** it stores an exact copy of the vault's *ciphertext*. It never holds a key, so it can't read anything it stores.
2. **Night shift:** it runs restyle jobs through Draw Things on the same Mac and seals each result to the vault's inbox public key. The only things Harbor keeps on disk are those sealed results.

The phone reaches Harbor over **Tailscale**: the tailnet IP or MagicDNS name, port **7878**, plain HTTP. Tailscale's WireGuard encrypts the link end to end. Every request is signed with the pairing token (see "Request signatures"); the token itself never goes on the wire.

## Network binding (why plain HTTP is acceptable)
HTTP without TLS is safe here only because nothing outside the tailnet can see or reach it, so Harbor enforces that rather than assuming it:
- **Harbor listens only on its Tailscale addresses.** At start `harbor serve` lists the Mac's addresses and keeps those in 100.64.0.0/10 (IPv4) and fd7a:115c:a1e0::/48 (IPv6) on the Tailscale tunnel interface (`utun*`). A 100.64/10 address on any other interface is an ISP's or hotspot's carrier-grade NAT, not the tailnet, and is ignored. Harbor opens one listener per address and nothing on Wi-Fi, Ethernet or `0.0.0.0`.
- **No Tailscale, no server.** With no tailnet address Harbor refuses to start: "Tailscale isn't connected on this Mac, so Harbor won't start…". The LaunchAgent runs `harbor serve --wait`, which waits (checking every 10 seconds) instead of failing, and Harbor exits to be restarted when its Tailscale addresses change.
- **Peers are checked too.** Each connection's remote address must be in the tailnet ranges above or loopback; anything else is dropped before a byte is read, and `HarborService` answers 403 for a non-tailnet peer as a second check.
- **WireGuard does the encryption.** Inside the tailnet every packet between the phone and the Mac is encrypted and authenticated by WireGuard with keys bound to each device, so a network the phone or Mac happens to be on (café Wi-Fi, a hotel LAN, the ISP) sees only WireGuard. TLS on top would add certificate management without protecting anything WireGuard doesn't already. The request signatures below are a second, independent layer: a tailnet peer that isn't the paired phone still can't make Harbor do anything.
- **`--allow-lan` is the only exception.** `harbor serve --allow-lan` (and `harbor install --allow-lan`) listens on every interface and accepts private LAN peers (10/8, 172.16/12, 192.168/16, 169.254/16, fc00::/7, fe80::/10). It prints a loud warning: outside Tailscale the traffic is plaintext, so anyone on that network can read night-shift photos and see mirror file names and sizes (the mirror itself is ciphertext). Signatures still stop forged and replayed requests.


## Pairing
- `harbor pair` on the Mac creates a 32-byte random token, stores it in `~/Library/Application Support/Harbor/config.json` (mode 0600), and prints it as base64url along with a QR code drawn in the terminal. The QR encodes `sanctum-harbor://pair?host=<tailscale-ip>:7878&token=<base64url>&name=<mac name>`.
- The host is always the Mac's Tailscale IPv4 address. Without Tailscale, `harbor pair` stops with an error; it never falls back to a Wi-Fi address. `--host` must be a Tailscale address or MagicDNS name. Only with `--allow-lan` may the host be a private LAN address (the Tailscale address is still preferred), and then the link also carries `lan=1`.
- The pairing link may also carry `vault=<uuid>`, a mirror id. The phone accepts it (Restore from Mac fills it in) and ignores an invalid one; `harbor pair` doesn't add it today.
- The phone accepts only tailnet hosts in `host=` (and refuses a stored one that isn't): IPv4 in 100.64.0.0/10, IPv6 in fd7a:115c:a1e0::/48, or a MagicDNS machine name `<machine>.<tailnet>.ts.net` (four or more labels of letters, digits and hyphens). `HarborClient` checks this again for every pairing it is built with, however it was made.
- Only when the link carries `lan=1` does the phone also accept a private address literal: 10/8, 172.16/12, 192.168/16, 169.254/16, 127/8, fc00::/7, fe80::/10 or ::1. It stores that choice in UserDefaults `harbor.lan`, and Settings → Mac Mirror shows a warning row (`harbor.mirror.lanWarning`) for as long as the pairing lasts. A `lan=1` link with a tailnet host is treated as a tailnet pairing. `.local` and single-label names are never accepted: anyone on the same network can answer for them. Any other host is an invalid link.
- On the phone: Settings → Mac Mirror → Pair. The owner scans the QR or pastes the line. Each vault slot has its own pairing. For the primary vault the token goes into the Keychain (service `app.sanctum.harbor`, account `token`, AfterFirstUnlockThisDeviceOnly) and the host into UserDefaults (`harbor.host`); another slot uses account `token.<slot>` and `harbor.host.<slot>` (likewise `harbor.name`, `harbor.lan`). Before plain HTTP goes to a `…ts.net` name, the phone resolves it and requires every address to be in 100.64.0.0/10 or fd7a:115c:a1e0::/48 (`TailnetNameCheck`).
- After 20 failed attempts in 10 minutes from one IP, Harbor waits 10 seconds before each answer to that IP.

## Request signatures
Every request carries three headers; there is no `Authorization` header, and Harbor ignores one if sent.

| Header | Value |
|---|---|
| `X-Harbor-Date` | Unix time in whole seconds (digits only). |
| `X-Harbor-Content-SHA256` | Lowercase hex SHA-256 of the request body. For a request without a body it may be omitted, which means the hash of nothing, `e3b0c442…b855`. |
| `X-Harbor-Sig` | Lowercase hex HMAC-SHA256, keyed with the UTF-8 bytes of the base64url token string, over `METHOD + "\n" + path + "\n" + date + "\n" + body-sha256`. |

`METHOD` is uppercase. `path` is the request target exactly as sent, still percent-encoded, without the query string. `date` is the `X-Harbor-Date` value and `body-sha256` the `X-Harbor-Content-SHA256` value, lowercase.

Harbor checks, in constant time, before it reads any body:
- the date is no more than **120 seconds** from its own clock, either way;
- the signature is right for this method, path, date and declared body hash;
- this (date, signature) pair hasn't been seen in the last **5 minutes** (the replay window is longer than twice the skew, so a pair can't come back once forgotten). If its memory of recent pairs is full, Harbor refuses rather than forgets.

It then holds the body to the declared hash: a PUT's `X-Sanctum-SHA256` must equal it (400 otherwise) and the stored file is checked against it (422 on a mismatch); a POST body that doesn't match is refused with 422 before it is parsed.

A refusal is 401 with `WWW-Authenticate: Harbor-HMAC-SHA256` and `X-Harbor-Error`, one of `unpaired`, `missing` (no or malformed signature headers, including a Bearer-only request), `clock`, `signature` or `replay`. The phone shows a clock message for `clock`. On `replay` it signs the request again (with a new date if needed) and retries once: URLSession may resend a request by itself after a dropped connection. The phone never sends the same (date, signature) pair twice; a repeat of an identical request in the same second moves to the next second. A non-tailnet peer gets 403.

Known answers (token `q8Jz1v0kT3m9Lw2xYb7cRd4eFg6hNs5u`, date `1700000000`), tested on both sides:
- `GET /v1/hello`, empty body → `100f90b60065123a5e2bb821ea76bf62f27506b605263f5b4efbf5fbd4ad733b`
- `PUT /v1/vaults/3f2504e0-4f89-41d3-9a0c-0305e82c3301/files/blobs%2Fab%2Fx.snc`, body `hello` (`2cf24dba…9824`) → `304b9bed2f810e939ab44e175b080b8f9b87d2aab5e6a24bd636f7d936d7d93e`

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
| PUT | `/v1/vaults/{vault}/files/{path}` | raw bytes, header `X-Sanctum-SHA256: <hex>`, equal to the signed `X-Harbor-Content-SHA256`. Harbor streams them to a temp file, checks the hash, `fsync`s, then renames atomically. → 204, 400 if the two hashes differ, or 422 on a hash mismatch. Maximum 8 GiB. |
| GET | `/v1/vaults/{vault}/files/{path}` | → raw bytes (`Content-Length`, `X-Sanctum-SHA256`) |
| DELETE | `/v1/vaults/{vault}/files/{path}` | → 204 |
| POST | `/v1/jobs` | Night shift. → `{"jobID":"uuid"}`. Body below. The phone sends its own `jobID` (lowercase UUID); a repeated id returns the existing job, so resending after a lost response never queues a second one. |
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
The phone makes each JPEG by scaling the photo with ImageIO and encoding a fresh JPEG from the pixels alone, so **EXIF, GPS, TIFF (camera make and model), IPTC and XMP metadata are stripped** before anything leaves the phone; orientation is applied to the pixels. A test (`NightShiftMetadataTests`) feeds in a JPEG with a location and checks none survives. These photos are plaintext, which is why this body must only travel inside the tailnet.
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
