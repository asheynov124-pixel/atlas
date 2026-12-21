# Studio providers

Each provider turns a `StudioRequest` into `[StudioOutput]` (bytes plus the right `UTType`), using the
user's own key or their own computer. Facts come from the briefs in `docs/research/`. Where a brief's
Verification section disagrees with its body, the Verification section wins.

`StudioProviders.all(for: slot)` is ordered on-device (none), then your computer, then cloud:
Draw Things, ComfyUI, Grok Imagine, OpenAI, Gemini, ElevenLabs. Every provider is built for the open vault's
slot: Draw Things and ComfyUI read that slot's addresses (`LocalBackendSettings` is per slot) and the cloud
providers that slot's API keys (`APIKeyStore` is per slot), so a vault can't change where, or under whose account,
another vault's prompts and photos go.

## Files

| File | What it holds |
|---|---|
| `ProviderContracts.swift` | Shared contract. Stubs filled in: `APIKeyStore` (per slot, injectable `StudioKeySecretStore`), `LocalBackendSettings` (per slot), `StudioProviders.all(for:)`. |
| `StudioKeychain.swift` | Generic-password Keychain helper. Service `app.sanctum.studio`, account = provider id for the primary vault and `<provider id>.<slot>` for another, `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`, never synced. |
| `StudioHTTP.swift` | Ephemeral `URLSession`s (no cache, no cookies). `.standard` 120 s request / 600 s resource; `.long` 600 s / 900 s for long synchronous calls. JSON and multipart builders. `ownComputer: true` (Draw Things, ComfyUI) uses separate sessions that ignore any HTTP proxy and checks that a `…ts.net` name resolves to a Tailscale address before plain HTTP goes to it. A non-2xx answer becomes `StudioError.http` with the provider's own message. Logs only the service name and status, never keys, prompts or bodies. Cancellation maps to `.cancelled`. |
| `StudioMultipart.swift` | `multipart/form-data` builder. |
| `StudioPolling.swift` | Poll loop: every 5 s by default, progress callback, `StudioError.timedOut` after 10 minutes. |
| `StudioMedia.swift` | Type sniffing (png, jpeg, gif, webp, heic, mp4, mov, mp3, wav), base64, output builders. Input photos are always re-encoded upright through ImageIO, which also drops GPS and other metadata before anything is sent. |
| `StudioProviderSupport.swift` | Key lookup, prompt checks, clamps, fan-out (one call per image where a model returns one image), local address parsing (`StudioLocalURL`: plain http only to Tailscale or private addresses, https also to an internet name; never `.local`, one-word names or a public IP). |
| One file per provider | See below. Each starts with a comment block citing its brief. |

## Providers

### Draw Things (`drawthings`, your computer, no key). Brief: `draw-things-local.md` §1
- `POST /sdapi/v1/txt2img` and `POST /sdapi/v1/img2img` against `LocalBackendSettings.drawThingsBaseURL(for: slot)`.
  `DrawThingsProvider.probe(baseURL:)` calls `GET /sdapi/v1/options` with a 6 s timeout.
- Only an allow-list of keys is sent: `prompt`, `negative_prompt`, `model`, `width`, `height`, `seed`,
  `strength`, `batch_count`, `init_images`. The four keys that always fail are never sent.
- Model id `current` leaves `model` out, so Draw Things uses the model chosen in the app.
- The seed is always explicit (random when none is given), because the answer carries no seed.
- img2img sends one PNG, raw base64, cropped to exactly the request size (about 1 MP in the photo's
  shape, multiples of 64). Strength defaults to 0.6.
- Verified: routes, allow-list behaviour, 422 `{detail}` errors, `init_images` rules, no auth, plain HTTP.
- Assumed: default port 7860 (community sources only), PNG output (community sources).

### ComfyUI (`comfyui`, your computer, no key). Brief: `draw-things-local.md` §3
- Built-in text-to-image graph: CheckpointLoaderSimple → CLIPTextEncode ×2 → EmptyLatentImage →
  KSampler (20 steps, cfg 7, euler/normal) → VAEDecode → SaveImage (prefix `Sanctum`).
- `POST /prompt` with a lowercase `client_id`, poll `GET /history/{id}` every 2 s, then `GET /view`.
  On cancel, a best-effort `POST /interrupt`.
- Checkpoint: the request's model id, else UserDefaults `studio.comfy.checkpoint`, else the first entry
  of `GET /object_info/CheckpointLoaderSimple` (falling back to `GET /models/checkpoints`).
- Verified: routes, the 400 on validation errors, `{}` from `/history` until done, lowercase UUIDs.
- Assumed: `status.status_str == "error"` in `/history` (read defensively); both list and `COMBO`
  shapes of the checkpoint input are parsed. ComfyUI makes no compatibility promise for this API.

### Grok Imagine (`xai`, cloud). Brief: `xai-grok-imagine.md`
- `https://api.grok.com/v1`, Bearer key. `POST images/generations` and `images/edits` (JSON,
  `b64_json`, `image` or `images` up to 5). Video: `POST videos/generations`, poll `GET videos/{id}`
  every 5 s, download from the vidgen host without the key.
- Verified: paths, fields, model ids, the poll fields, JSON-only edits.
- Assumed: `expired` as a status, how a moderated image looks (an empty result is reported as
  filtered). `quality` is not sent (absent from the REST schema).

### OpenAI (`openai`, cloud). Brief: `openai-images.md`
- `https://api.openai.com/v1`, Bearer key. `POST images/generations` (JSON) and `POST images/edits`
  (multipart `image[]`, 1–16, not stored). `quality` is always sent (`medium`).
- The composer's exact size is tried first; on a 400 it retries once with the standard size.
- **No video:** the brief records that Sora was shut down on 2026-09-24.
- Assumed: HEIC input (not relevant: inputs are re-encoded to JPEG or PNG).

### Gemini (`gemini`, cloud). Brief: `gemini-images.md`
- Images: `POST /v1beta/models/{model}:generateContent`, header `x-goog-api-key`, `imageSize` `1K`.
  The count is not honoured by the model, so one call per image (up to 3 at once).
  Block and finish reasons become readable messages.
- **Video uses Gemini Omni Flash, not Veo.** The brief records that Imagen and Veo were shut down in the
  Gemini API. Video is `POST /v1beta/interactions` with `store: false`, which answers synchronously
  (no polling). A returned file URI is downloaded with the key only when it is on
  `generativelanguage.googleapis.com`.
- Assumed: the meaning of the `Api-Revision` header (sent as the brief suggests), Omni latency.

### ElevenLabs (`elevenlabs`, cloud). Brief: `elevenlabs.md`
- Header `xi-api-key`. Speech: `POST /v1/text-to-speech/{voice}`. `eleven_v4` goes to
  `POST /v1/text-to-dialogue`, the only place the docs list it. Sound effects:
  `POST /v1/sound-generation` (0.5–30 s). Music: `POST /v1/music` with `music_v2_5` sent explicitly
  (3–300 s). Output is MP3 (`UTType.mp3`, kind `.audio`).
- `voices()`: `GET /v2/voices`, 100 per page, up to 5 pages. Without a chosen voice, the first one is used.
- Image and video: `POST /v1/flows/image|video`, poll every 3 s (images) or 10 s (video), download the
  signed `content_url` without the key. Photos go as ephemeral `inline_base64`, never as stored assets.
  A 402 becomes "needs a paid plan (image and video need Pro)".
- Verified: every path, field and limit above; the Pro plan requirement; the poll statuses.
- Assumed: text-to-video on Veo with no start frame (offered; the server decides), music latency.

## Polling and timeouts
- Video and flow jobs poll every 5 s unless the brief sets a floor (ElevenLabs: 3 s for images, 10 s
  for video; ComfyUI: 2 s), and give up after 10 minutes with `StudioError.timedOut`.
- Long synchronous calls (OpenAI, Gemini, Draw Things, ComfyUI, ElevenLabs music) use the `.long`
  session, because a 120 s request timeout would cut them off. This is a deliberate exception to the
  120 s rule.

## What the app target must provide (outside this folder)
- Info.plist `NSAppTransportSecurity`: `NSAllowsLocalNetworking = YES`, plus an `NSExceptionDomains`
  entry for `100.64.0.0/10` with `NSExceptionAllowsInsecureHTTPLoads = YES`, for Tailscale addresses
  over plain HTTP. Whether the first key alone covers Tailscale is unverified.
- Info.plist `NSLocalNetworkUsageDescription`.
- Settings UI writes `LocalBackendSettings.setDrawThingsBaseURL(_:for:)` and `setComfyBaseURL(_:for:)` for the
  open vault's slot (the primary keeps `studio.drawthings.url` / `studio.comfy.url`, another slot adds `.<slot>`),
  and shows `StudioLocalURL.problem(_:defaultPort:)` under an address it refuses. The ComfyUI checkpoint is read
  from `studio.comfy.checkpoint` (primary) or `studio.comfy.checkpoint.<slot>`. Setup help should say: Draw Things API Server on,
  protocol HTTP, **Bridge Mode off** (it sends prompts and photos to Draw Things' cloud).
