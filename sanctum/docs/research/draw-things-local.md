# Draw Things (local) and ComfyUI: HTTP backends for Sanctum

Research date: 2026-12-21. Scope: how the Sanctum iOS app (SwiftUI, no backend) can send image generation and touch-up jobs to **Draw Things** (Liu Liu's macOS/iOS app) running on the user's Mac. The phone reaches it over Wi-Fi or Tailscale. **ComfyUI** is covered as a second local backend.

## Sources and how sure each claim is

- **Primary (source code):** `drawthingsai/draw-things-community` (GPL-3.0), commit `770ec609685d437acaec1df8bd3b7d803fd5ffd7` (2026-12-18), read from a sparse clone. Files:
  - `Libraries/HTTPAPIServer/Sources/HTTPAPIServer.swift`: https://github.com/drawthingsai/draw-things-community/blob/main/Libraries/HTTPAPIServer/Sources/HTTPAPIServer.swift
  - `Libraries/HTTPAPIServer/Sources/ServerModels.swift`: https://github.com/drawthingsai/draw-things-community/blob/main/Libraries/HTTPAPIServer/Sources/ServerModels.swift
  - `Libraries/HTTPServer/Sources/HTTPServer.mm`: https://github.com/drawthingsai/draw-things-community/blob/main/Libraries/HTTPServer/Sources/HTTPServer.mm
  - `Libraries/Invocation/Sources/Parameters.swift`, `ParameterTypes.swift` and `Invocation.swift`: https://github.com/drawthingsai/draw-things-community/tree/main/Libraries/Invocation/Sources
  - `Apps/gRPCServerCLI/gRPCServerCLI.swift`: https://github.com/drawthingsai/draw-things-community/blob/main/Apps/gRPCServerCLI/gRPCServerCLI.swift
  - `Libraries/GRPC/Models/Sources/imageService/imageService.proto`: https://github.com/drawthingsai/draw-things-community/blob/main/Libraries/GRPC/Models/Sources/imageService/imageService.proto
  - `Libraries/GRPC/Server/Sources/ImageGenerationServiceImpl.swift` and `GRPCServerAdvertiser.swift`: https://github.com/drawthingsai/draw-things-community/tree/main/Libraries/GRPC/Server/Sources
- **Primary (official, non-code):** Draw Things wiki glossary: https://wiki.drawthings.ai/wiki/Glossary ; the changelog on the Downloads page: https://drawthings.ai/downloads ; the Server Offload page: https://wiki.drawthings.ai/wiki/Server_Offload
- **Community (secondary):** used only for the in-app settings UI, which is closed source:
  - https://vineethnk.in/blog/i-mistook-gpt-oss-for-an-image-generator (2026-04)
  - https://github.com/jakeblakeley/Krita-DrawThings-Bridge (CLAUDE.md, tested against app 1.20260716)
  - https://github.com/eaabak/framebop-studio/blob/main/docs/draw-things.md
  - https://note.com/minotake_lab/n/n32cf42d50fbe (2026-11)
- **ComfyUI (official):** https://docs.comfy.org/development/comfyui-server/comms_routes , https://docs.comfy.org/development/comfyui-server/api-examples , https://docs.comfy.org/development/comfyui-server/startup-flags , https://github.com/Comfy-Org/ComfyUI/blob/master/server.py
- **Apple (official):** NSAllowsLocalNetworking: https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowslocalnetworking ; TN3179 Local network privacy: https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy
- **Tailscale (official):** https://tailscale.com/docs/features/tailscale-serve , https://tailscale.com/kb/1313/serve-examples

Anything marked **UNVERIFIED** could not be confirmed from a primary source.

---

## 1. Draw Things HTTP API server

### 1.1 Turning it on (in-app UI; closed source, so community sources)

- Go to **Settings → Advanced** and scroll to **API Server**. The settings there are:
  - **Server Online** toggle
  - **Protocol**: `HTTP` or `gRPC`
  - **Port**
  - **IP**: "allow all connections" (reported as the default) or "127.0.0.1 (localhost only)"
  - **TLS**
  - **Bridge Mode**

  Sources: vineethnk.in (above) and note.com (above). The official glossary confirms the feature exists: "API Server: Lets your device act as a rendering hub … 'gRPC' and 'HTTP' available. Found in Settings." (https://wiki.drawthings.ai/wiki/Glossary). It also defines "Server Online: … Enable Server Online with the device intended to do the rendering." (same page).
- The server is **off by default** (vineethnk.in; framebop-studio).
- **Default ports:** HTTP **7860**, gRPC **7859**.
  - Community sources agree on HTTP 7860 (vineethnk.in; Krita bridge: "default ports (7859 gRPC, 7860 HTTP)").
  - The HTTP default is not in the open-source code (framebop-studio notes the same), so **HTTP 7860 is UNVERIFIED from primary source**.
  - gRPC 7859 is the default of `gRPCServerCLI` in source (`var port: Int = 7859`, gRPCServerCLI.swift). The in-app gRPC default may differ (one community page says 7888), so the in-app gRPC default is **UNVERIFIED**.
- **Bridge Mode** forwards API-server requests to Draw Things **Cloud Compute**. The changelog has "Add Bridge Mode for API server feature in-app" (https://drawthings.ai/downloads, 1.20251007/1.20251014). note.com says enabling it sends prompts and input images off the Mac. **Sanctum must tell the user to keep Bridge Mode OFF**, because the app promises "no one else but me".
- Which platforms can host the server: the API Server setting appears on the iPhone, iPad and Mac app (wiki Server Offload hub; glossary). In practice, Sanctum targets a Mac host.

### 1.2 Routes (primary: HTTPAPIServer.swift)

| Method | Path | Behaviour |
|---|---|---|
| `POST` | `/sdapi/v1/txt2img` | Text-to-image. `init_images` is rejected ("init_images is not supported for text-to-image"). Strength is forced to 1. |
| `POST` | `/sdapi/v1/img2img` | Image-to-image from **exactly one** image in `init_images`. If `init_images` is missing, empty, **or has 2+ items**, the server does not error: it silently falls back to the app's own canvas image and mask (`.prefersDefault`). Sanctum must always send exactly one. |
| `GET` | `/sdapi/v1/options` | Returns the app's current generation settings as one flat JSON object, with every parameter key. |
| `GET` | `/` | Same as `/sdapi/v1/options`. |

**Nothing else exists.** There is no `/sdapi/v1/sd-models`, `/samplers`, `/progress`, `/interrupt` or `/options` POST. vineethnk.in reports `sd-models` returns 404, and the Krita bridge reports "No progress, interrupt or model-list routes". The route table in source confirms both.

The server is **A1111-compatible in shape only**. It accepts a subset of A1111 key names as aliases (see 1.4) and returns `{"images":[...]}`. **It rejects any key it doesn't know** (see 1.5), so do not send a full A1111 payload.

### 1.3 Transport facts (primary)

- **Plain HTTP only.** The server is `httplib::Server` from cpp-httplib, not `httplib::SSLServer` (HTTPServer.mm). The HTTP code path has no TLS. Whether the in-app "TLS" toggle affects HTTP mode is **UNVERIFIED**; in source it only applies to gRPC. Plan for `http://` and treat TLS as absent.
- **Binding:** `HTTPAPIServer.bind(ip:port:)` calls `httplib bind_to_port(ip, port)`. The app passes the IP from the "IP" setting.
  - Community reports say the default "allow all connections" binds all interfaces, so the server can be reached on the LAN and on the Mac's Tailscale 100.x address. The exact address string the app passes (for example `0.0.0.0`) is **UNVERIFIED** because that code is closed.
  - LAN access is confirmed in practice by the drawthings-2-open-webui README example `DRAWTHINGS_BASE_URL=http://192.168.66.88:3819` (https://github.com/lpetflo/drawthings-2-open-webui).
- **No authentication on HTTP.** There is no auth or shared-secret check anywhere in HTTPAPIServer.swift. "Shared Secret" exists only for gRPC (see 2.3). Anyone who can reach the port can generate images.
- **One job at a time, no streaming.** Each POST runs `callbackQueue.sync { handleRequest(...) }`, and the response is sent only when generation finishes (HTTPAPIServer.swift).
  - The Krita bridge reports that an abandoned request keeps generating and later requests queue behind it.
  - **iOS implication:** set `URLSessionConfiguration.timeoutIntervalForRequest` (default 60 s) and `timeoutIntervalForResource` to several minutes or more. Show an indeterminate progress state. Do not retry while a request is still running.
- **Content type:** responses are `application/json`. Send requests with `Content-Type: application/json`.

### 1.4 Request fields (primary: Parameters.swift `allParameters()` and `decodeParameters`)

- The JSON key is the CLI flag with `-` replaced by `_`. Some keys have A1111 aliases (`additionalJsonKeys`).
- **Sending two aliases for the same parameter is an error** ("More than one key for … specified").
- **Omitted keys keep the app's current value.** This includes the **model**: a request runs on whatever is selected in the app unless you send `model` (framebop-studio; Krita bridge; consistent with `HTTPRequestParametersFromExistingConfiguration()` in source).

Core keys for Sanctum:

| Key (aliases) | Type | Range / values | Notes |
|---|---|---|---|
| `prompt` | string | | |
| `negative_prompt` | string | | |
| `model` | string | Model **file name** (e.g. what `GET /sdapi/v1/options` returns in `model`) or ModelZoo human-readable name | `Invocation.swift`: `ModelZoo.specificationForModel(model) ?? specificationForHumanReadableModel(model)`. Otherwise the error is `Unrecognized model name`; if files are absent, `Missing files for model`. |
| `width`, `height` | int | 128…8192 | Internally divided by 64 (`startWidth = width / 64`), so **use multiples of 64**. Otherwise the size is changed silently (`resizingOccurred`). |
| `seed` | int | -1…4294967295 | -1 = random (`Invocation.swift`: `seed == -1 ? UInt32(Int.random(in: range)) : …`). |
| `steps` | int | 1…150 | |
| `guidance_scale` (`cfg_scale`) | double | 0…50 | "Text Guidance" in the app UI (wiki glossary). Use about 1.0 for distilled FLUX-family models (community). |
| `sampler` (`sampler_name`, `sampler_index`) | string enum | Exact strings: `DPM++ 2M Karras`, `Euler a`, `DDIM`, `UniPC`, `DPM++ SDE Karras`, `PLMS`, `LCM`, `Euler A Substep`, `DPM++ SDE Substep`, `TCD`, `TCD Trailing`, `Euler A Trailing`, `DPM++ SDE Trailing`, `DPM++ 2M AYS`, `Euler A AYS`, `DPM++ SDE AYS`, `DPM++ 2M Trailing`, `DDIM Trailing`, `UniPC Trailing`, `UniPC AYS` | **Exact match required.** `Euler a` has a lowercase "a"; community docs that say "Euler A" or "Euler" would get a 422. |
| `strength` (`denoising_strength`) | double | 0…1 | img2img only; txt2img forces it to 1. At 1.0 the init image is effectively ignored (Krita bridge). |
| `batch_count` (`n_iter`) | int | 1…100 | |
| `batch_size` | int | 1…4 | |
| `seed_mode` | enum | `Legacy`, `Scale Alike`, `Torch CPU Compatible`, `NVIDIA GPU Compatible` | |
| `clip_skip` | int | 1…23 | |
| `shift` | double | 0.1…12 | Flow-matching models. |
| `hires_fix` (`enable_hr`), `hires_fix_width` (`firstphase_width`), `hires_fix_height` (`firstphase_height`), `hires_fix_strength` | bool / int / int / double | widths and heights 128…2048; strength 0…1 | |
| `upscaler`, `upscaler_scale` (`upscaler_scale_factor`, 0…4) | | | Upscaler file name from the models dir. Candidate for a "Touch-up → Upscale" feature. |
| `loras` | JSON array of `JSLoRA` | `{"file": string, "weight": number, "mode": "all"\|"base"\|"refiner"}` | Shape from `Libraries/Scripting/Sources/ScriptModels.swift` (`file`, `weight` required, `mode` optional). `file` is a file name: it may not contain `/` or `\`, and must already be downloaded (`Missing file: …`). |
| `controls` | JSON array of `JSControl` | `{file, weight, guidanceStart, guidanceEnd, noPrompt, globalAveragePooling, downSamplingRate, controlImportance, inputOverride, targetBlocks}` | Same file (`ScriptModels.swift`). Synthesized `Codable`, so every non-optional field must be present. Not useful over HTTP anyway, since HTTP cannot send hint images. |
| `restore_faces` | bool | | Special-cased in ServerModels.swift. Uses the first EverythingZoo face-restoration model. |
| `init_images` | `[string]` | **exactly 1** for img2img | See below. |

**`init_images` encoding (primary, ServerModels.swift):** decoded as `[Data]` by Swift's default `JSONDecoder` (`.base64` strategy, i.e. `Data(base64Encoded:)` with no options), so each item must be **plain base64 with no `data:image/png;base64,` prefix and no line breaks**. The prefix form is accepted by A1111 but would fail here. On iOS use `data.base64EncodedString()` with no options (not `.lineLength64Characters`).
- The image is decoded with `CGImageSourceCreateWithData`, so PNG, JPEG and HEIC should all work. HEIC is **UNVERIFIED** but uses the same ImageIO path.
- **The pixel size must equal the request `width`/`height` exactly.** On a mismatch the error is "init_images height doesn't match …". Resize or crop on-device to a multiple of 64 first, and send matching `width`/`height`.
- **No masks over HTTP.** A1111 mask keys such as `mask`, `init_mask` and `inpainting_fill` are rejected as unrecognized. (`mask_blur` and `mask_blur_outset` are valid numeric Draw Things parameters, 0…25 and -100…1000, but they do nothing without a mask.) When `init_images` is sent, the server sets `mask = .none` (HTTPAPIServer.swift). That alpha is discarded is from the Krita bridge and is **UNVERIFIED** in source. Inpainting is therefore **not possible** via HTTP; use gRPC or ComfyUI for it.

Many more keys exist (tiled diffusion/decoding, TeaCache, SOL attention, refiner, video `num_frames`/`fps`, `t5_text`, etc.). The full list is in `allParameters()`. **Safe practice** (used by framebop-studio): call `GET /sdapi/v1/options` first, then send only keys that are present in it.

**Four keys can never be sent**, even though `options` returns them: `compression_artifacts`, `compression_artifacts_quality`, `color_calibration` and `expand_prompt_to_json`. Their `additionalJsonKeys` alias repeats the primary key (Parameters.swift), so `decodeParameters` finds the same key twice and always throws "More than one key for … specified". Sanctum must use an allow-list of keys it actually sets, not "anything in `options`".

Minimal txt2img body:
```json
{ "prompt": "…", "negative_prompt": "", "width": 1024, "height": 1024,
  "steps": 8, "seed": -1, "guidance_scale": 1.0 }
```

**Do not echo the whole `options` object back.** Some values the server returns, such as `original_width: 0` and `tea_cache_end: -1`, fail validation with a 422 (Krita bridge; consistent with source, where `original_width` is 128…2048 and `tea_cache_end` is 0…1000, and every decoded parameter is range-checked by `validate()`). The four keys above fail too.

### 1.5 Responses (primary)

- **Success, 200:** `{"images": ["<base64>", ...]}` (`SuccessResponse { images: [Data] }`).
  - `Data` is JSON-encoded as base64, and the image bytes come from the app delegate. Community reports say they are PNG.
  - There are **no `parameters` or `info` fields**. Community docs that show them describe A1111, not Draw Things.
  - The actual seed used is **not returned**. If Sanctum wants reproducibility, it must send an explicit seed.
- **Error, 422:** `{"error":"HTTPException","detail":"<message>","body":"","errors":""}`. Every error is a 422, including invalid values, unknown keys (`Unrecognized keys: [...]`) and size mismatch. Show `detail` to the user.
- **Video:** the HTTP response carries only `images`. Whether a video model returns its frames as several images is **UNVERIFIED**. Treat HTTP as images only.

### 1.6 Connecting from iPhone (Wi-Fi or Tailscale)

- **ATS:** set `NSAppTransportSecurity → NSAllowsLocalNetworking = YES`. The Apple doc says: "In iOS 17, iPadOS 17, and macOS 14, ATS no longer allows connections to IP addresses by default. Add individual IP addresses and classless inter-domain routing (CIDR) ranges in the `NSExceptionDomains` dictionary." It also says the local networking key enables "unqualified domains, `.local` domains, and IP addresses" (Apple NSAllowsLocalNetworking doc).
  - Whether `NSAllowsLocalNetworking` alone covers Tailscale's CGNAT range (100.64.0.0/10) is **UNVERIFIED**. To be safe, also add an `NSExceptionDomains` entry for `100.64.0.0/10` with `NSExceptionAllowsInsecureHTTPLoads = YES`, as the doc's iOS 17 guidance suggests, and test on a device.
  - A plain-HTTP connection to a Tailscale **MagicDNS FQDN** (`mac.tailnet.ts.net`) is a qualified public-looking domain, so ATS would block `http://` to it. Use the 100.x IP over HTTP, or use HTTPS (next bullet).
- **Local network privacy:** add `NSLocalNetworkUsageDescription` to Info.plist. iOS 14+ shows a permission prompt on first LAN access (Apple TN3179).
  - If Sanctum browses Bonjour for Draw Things gRPC hosts, also declare `NSBonjourServices` with `_dt-grpc._tcp`. The service type is advertised by the gRPC server; the instance name is suffixed `_tls` or `_notls` (GRPCServerAdvertiser.swift).
  - The HTTP server is **not** Bonjour-advertised in source, so the user enters `host:port` by hand. Offer a "Scan" that probes `GET /sdapi/v1/options` on the user-entered host.
  - Whether connections to Tailscale 100.x addresses trigger the local-network prompt is **UNVERIFIED**.
- **HTTPS option for Tailscale:** on the Mac run `tailscale serve --bg 7860`. Tailscale terminates TLS with a valid `*.ts.net` certificate and proxies to `http://127.0.0.1:7860` (Tailscale Serve docs: `tailscale serve 3000` proxies to `http://127.0.0.1:3000`; `--bg` keeps it running after the terminal closes). Serve **requires HTTPS certificates to be enabled in the tailnet**; the CLI offers to enable them. Access-control rules apply to Serve. The phone then uses `https://<mac>.<tailnet>.ts.net/sdapi/v1/txt2img` with no ATS exception.
  - **This is the recommended "private + encrypted" setup.** Set Draw Things' IP to **localhost only** so the server is not exposed on the LAN unencrypted and unauthenticated.
  - Tailscale's docs warn that enabling HTTPS certificates publishes machine names to Certificate Transparency logs.
- **Health check:** `GET /sdapi/v1/options` answers quickly, even during a generation (Krita bridge). Use it for "Connected" status and to read the current `model`.

---

## 2. Draw Things gRPC (alternative; not recommended for v1)

- **Service** `ImageGenerationService` (imageService.proto) has these RPCs:
  - `GenerateImage(ImageGenerationRequest) returns (stream ImageGenerationResponse)`
  - `FilesExist`
  - `UploadFile(stream)`
  - `Echo`
  - `Pubkey`
  - `Hours`
- **The request is heavy to build natively:**
  - `configuration` is a **FlatBuffer** (`bytes configuration = 7`).
  - Images, masks and hints are addressed by **sha256** with `contents` as content-addressable storage.
  - Image and mask tensors are NNC tensors, optionally compressed `[.zip, .fpzip]`. Responses come back the same way: `generatedImages` are `previewTensor.data(using: codec)` tensor bytes, **not PNG** (ImageGenerationServiceImpl.swift).
  - Sanctum would need the FlatBuffer schema, grpc-swift, and an NNC tensor decoder.
- **What it offers over HTTP:**
  - streaming progress (`currentSignpost`, `previewImage`)
  - masks/inpainting (`mask`)
  - ControlNet hints
  - `generatedAudio`
  - chunked large responses
- **Transport:**
  - TLS uses a **self-signed certificate bundled in the binary** (`BinaryResources.server_crt_crt`), so iOS would need certificate pinning or a custom trust evaluation.
  - `--no-tls` gives an insecure server.
  - The CLI's default `--address 0.0.0.0` listens on the LAN (gRPCServerCLI.swift).
- **Shared secret:** sent as a **proto field** `sharedSecret` on each request, not as gRPC metadata. If it doesn't match, the server returns `ImageGenerationServiceError.sharedSecret` (ImageGenerationServiceImpl.swift line ~197). The changelog entry "gRPC server now introduced new option 'Shared Secret'" is on https://drawthings.ai/downloads.
- **Recommendation:** v1 uses HTTP. Consider gRPC later for inpainting and live previews. It is roughly a week of work for FlatBuffer + tensor codec + TLS pinning (estimate).

---

## 3. ComfyUI HTTP API (secondary local backend)

Official docs: https://docs.comfy.org/development/comfyui-server/comms_routes

- **Run it with:**
  - the default listen address `127.0.0.1:8188`
  - `--listen` (no value → `0.0.0.0,::`) or `--listen 0.0.0.0` for LAN
  - `--port N`
  - `--tls-keyfile`/`--tls-certfile` for **native HTTPS**
  - `--enable-cors-header`
  - `--max-upload-size` (default 100 MB)

  Source: https://docs.comfy.org/development/comfyui-server/startup-flags
- **There is no built-in auth on local ComfyUI.** Use `tailscale serve` or TLS plus the network boundary. **UNVERIFIED:** `server.py` has user/multi-user routes, but there is no API-key gate for `/prompt` in the local server docs.
- **Submit a job:** `POST /prompt` with this body:
  ```json
  {"prompt": { "<node_id>": {"class_type": "...", "inputs": {...}}, ... },
   "client_id": "<uuid>", "prompt_id": "<optional canonical lowercase uuid>"}
  ```
  - `prompt` is an **API-format workflow** (export it via "Save (API)" in the ComfyUI UI).
  - Success (200) returns `{"prompt_id", "number", "node_errors"}` (`number` = queue position). Validation failure returns **HTTP 400** with `{"error", "node_errors"}` (comms_routes; server.py).
  - If you supply `prompt_id`, it must be a UUID in canonical lowercase hyphenated form, or you get a 400 `invalid_prompt_id` ("prompt_id must be a valid UUID", server.py). On iOS, `UUID().uuidString` is **uppercase**, so send `UUID().uuidString.lowercased()` or omit the field.
- **Find out when it's done:**
  - **WebSocket:** `ws://host:8188/ws?clientId=<client_id>`. Wait for a `{"type":"executing","data":{"node":null,"prompt_id":<id>}}` message, which means done. Binary frames are previews, with an 8-byte header before the image bytes (api-examples; `websockets_api_example_ws_images.py` uses `out[8:]`).
  - **Polling:** `GET /history/{prompt_id}` returns `{ "<prompt_id>": { "prompt": [...], "outputs": { "<node_id>": { "images": [ {"filename","subfolder","type"} ] } } } }`. Before completion the object is empty `{}`; treat that as "not done" (server.py `get_history(prompt_id=...)`).
- **Download output:** `GET /view?filename=<f>&subfolder=<s>&type=<output|input|temp>` returns raw image bytes (api-examples; openapi.yaml).
- **Upload an input image (img2img/inpaint):** `POST /upload/image` as multipart, with fields `image` (file), optional `subfolder`, `type`, `overwrite`. The response includes `name` and `subfolder`. Reference that name in a `LoadImage` node. There is also `POST /upload/mask` (comms_routes; openapi.yaml).
- **Other useful routes:**
  - `GET /object_info` for the node catalog
  - `GET /models/{folder}` (e.g. `checkpoints`) for a model picker
  - `GET /system_stats`
  - `GET /queue`
  - `POST /interrupt` for a cancel button, which Draw Things HTTP lacks
  - `POST /free` to unload models

  Source: comms_routes.
- **Stability caveat:** Comfy's docs say the raw server API has "no compatibility guarantee across releases" (https://docs.comfy.org/development/deploy/self-hosting).
- **Fit for Sanctum:**
  - ComfyUI is the **power-user backend**: real masking/inpainting, ControlNet, cancel, progress.
  - Sanctum would ship a few bundled API-format workflow templates (txt2img, img2img, inpaint, upscale) and patch node inputs (prompt text, seed, size, `LoadImage` filename, denoise) before posting.
  - Its checkpoint names come from `GET /models/checkpoints`.

---

## 4. Recommended Sanctum integration (summary)

1. Add a `LocalBackend` protocol with two implementations:
   - `DrawThingsHTTPBackend`, using `/sdapi/v1/options`, `txt2img` and `img2img`
   - `ComfyUIBackend`, using `/prompt` + `/ws` or `/history` + `/view` + `/upload/image`
2. Settings screen:
   - Host (Tailscale IP, `*.ts.net` name, or a private LAN IP such as 192.168.1.20), Port (defaults 7860 and 8188), and an HTTP/HTTPS toggle. Not a `.local` or one-word name: anyone on the same Wi-Fi can answer for those, and the prompt and photo go over plain HTTP. (As built, Sanctum refuses them; see `docs/SECURITY.md`, "Studio computer addresses".)
   - A **Test connection** button that calls `GET /sdapi/v1/options` or `GET /system_stats`. It shows the current Draw Things model, plus a model picker for ComfyUI.
   - Inline setup help: "Settings → Advanced → API Server → Protocol: HTTP, Server Online: on, **Bridge Mode: off**". Recommend IP "localhost only" plus `tailscale serve --bg 7860` for encrypted remote access.
3. Draw Things request rules:
   - Send only an allow-list of keys Sanctum sets, each also present in `options`. Never send `compression_artifacts`, `compression_artifacts_quality`, `color_calibration` or `expand_prompt_to_json` (see 1.4).
   - Snap width/height to multiples of 64.
   - For img2img, resize the image to exactly width×height and send exactly one image as **raw base64 with no data-URI prefix and no line breaks**.
   - Use exact sampler strings.
   - Always send an explicit seed, and record it in Sanctum's edit history because the response has no metadata.
   - Use long timeouts and one in-flight job at a time. Keep the UI usable while waiting, and do not retry a running job.
4. Masked touch-ups (object removal, inpainting) go to ComfyUI, or to the cloud providers. Draw Things HTTP cannot take masks.
5. Info.plist entries:
   - `NSAllowsLocalNetworking = YES`, plus an `NSExceptionDomains` CIDR entry for `100.64.0.0/10` if Tailscale IPs are used over plain HTTP
   - `NSLocalNetworkUsageDescription`
   - `NSBonjourServices = ["_dt-grpc._tcp"]`, only if Bonjour discovery is added
6. Privacy: generated images arrive as bytes in the response. Write them straight into the encrypted vault and never to the Photos library or a temp file in plaintext.

## 5. Open items (UNVERIFIED)

- The in-app HTTP default port (7860 per community) and the in-app gRPC default (7859 vs 7888).
- The exact bind address that "allow all connections" uses.
- Whether the in-app "TLS" toggle has any effect in HTTP mode. Source suggests no.
- Video frame output over HTTP.
- HEIC acceptance in `init_images`.
- Whether Tailscale 100.x traffic triggers the iOS local-network prompt.
- Pricing: not applicable. Draw Things local generation is free; the app is free on the App Store, and Draw Things+ ($8.99/mo per one community source) only covers Cloud Compute, which Sanctum should avoid. The price is **UNVERIFIED** from an official page.

---

## Verification

Re-checked on 2026-12-21. For Draw Things, the source was a fresh sparse clone of `drawthingsai/draw-things-community` at the same commit, `770ec609685d437acaec1df8bd3b7d803fd5ffd7`. The other sources were the official Apple, ComfyUI and Tailscale pages and ComfyUI's `server.py`, `execution.py` and `script_examples/` on `master`.

### Confirmed against the primary source

1. **Routes.** HTTPAPIServer.swift registers exactly `POST /sdapi/v1/txt2img`, `POST /sdapi/v1/img2img`, `GET /` and `GET /sdapi/v1/options`. Both POSTs run inside `callbackQueue.sync`. The GETs do not, which explains why the health check answers during a generation.
2. **Transport.** HTTPServer.mm uses `httplib::Server`, not the SSL variant, and `bind_to_port(ip, port)`. No auth check exists anywhere in the HTTP path.
3. **Response shapes.** Success returns `SuccessResponse { images: [Data] }`. Every handler error is a 422 with the body `{error:"HTTPException", detail, body:"", errors:""}`.
4. **Unknown keys.** They fail with `Unrecognized keys: [...]`. Sending two aliases for one parameter fails with "More than one key for …". `restore_faces` and `init_images` are special-cased (ServerModels.swift).
5. **Key aliases.** All of these are verbatim in Parameters.swift: `cfg_scale`, `sampler_name`, `sampler_index`, `denoising_strength`, `n_iter`, `enable_hr`, `firstphase_width`, `firstphase_height`, `upscaler_scale_factor`.
6. **Ranges.** Confirmed in Parameters.swift: width and height 128…8192, seed -1…UInt32.max, steps 1…150, guidance 0…50, batch_count 1…100, batch_size 1…4, clip_skip 1…23, upscaler scale 0…4.
7. **Sampler and seed-mode strings.** All 20 sampler strings (including the lowercase `Euler a`) and all 4 seed-mode strings match `commandLineAbbreviation` in Parameters.swift exactly. The match is exact string equality (`EnumParameter.decode`).
8. **Model lookup.** It is `specificationForModel(model) ?? specificationForHumanReadableModel(model)`, with the errors "Unrecognized model name" and "Missing files for model". Width and height are divided by 64, with `resizingOccurred` detection (Invocation.swift).
9. **`init_images` decoding.** It is `[Data]` decoded with ImageIO. The pixel size must equal the request size ("init_images height doesn't match …"). With an image present, `mask = .none`. In txt2img, `init_images` is rejected and strength is forced to 1.
10. **gRPC.** These all match the cited files (imageService.proto, ImageGenerationServiceImpl.swift, GRPCServerAdvertiser.swift, gRPCServerCLI.swift):
    - the 6 RPCs
    - `bytes configuration = 7` (FlatBuffer)
    - `sharedSecret` as a proto field, checked at ImageGenerationServiceImpl.swift line 197
    - Bonjour `_dt-grpc._tcp.` with the `_tls` / `_notls` name suffix
    - CLI defaults `--address 0.0.0.0`, `--port 7859` and `--no-tls`
    - the self-signed `BinaryResources.server_crt_crt`
    - outputs as `data(using: codec)` with `[.zip, .fpzip]`
11. **ComfyUI.** Confirmed from startup-flags, comms_routes, server.py and the examples:
    - defaults `127.0.0.1:8188`
    - `--listen` with no value means `0.0.0.0,::`
    - `--max-upload-size` defaults to 100 MB
    - the WebSocket completion rule is `executing` with `node is None` and a matching `prompt_id`
    - binary frames carry an 8-byte header (`out[8:]`)
    - the routes `/history/{prompt_id}`, `/upload/image`, `/upload/mask`, `/view`, `/models/{folder}`, `/system_stats`, `/queue` and `/object_info`
12. **Apple.** The NSAllowsLocalNetworking text and the iOS 17 change are confirmed. **Tailscale:** Serve proxies a port to `http://127.0.0.1:<port>` and has a `--bg` flag.

### Corrected or added

1. **Unsendable keys (new, code-breaking).** `compression_artifacts`, `compression_artifacts_quality`, `color_calibration` and `expand_prompt_to_json` always fail with "More than one key". Each lists its own primary key as an alias. The earlier advice to "send only keys present in `options`" would therefore break if Sanctum forwarded these. Sections 1.4 and 4 now say to use an allow-list.
2. **img2img with 0 or 2+ images.** This does not error. It silently uses the app's canvas image and mask. The text previously implied that exactly one image was enforced.
3. **`mask_blur`.** It is not rejected. It is a valid numeric parameter (0…25), as is `mask_blur_outset`. Only A1111 mask-image keys are rejected. The claim that alpha is discarded is not in the source files read; it is now marked UNVERIFIED (Krita bridge only).
4. **`loras` / `controls` shapes.** These were UNVERIFIED and are now verified from `Libraries/Scripting/Sources/ScriptModels.swift`:
   - `JSLoRA` is `{file, weight, mode}`.
   - `JSControl` has the 10 listed fields.
   - LoRA file names may not contain `/` or `\`.
5. **Seed -1 means random.** This was UNVERIFIED and is now verified in Invocation.swift.
6. **Base64 must have no line breaks.** Swift's default `.base64` data decoding uses `Data(base64Encoded:)` without the ignore-unknown-characters option.
7. **Missing ranges added.** `shift` is 0.1…12. The hires-fix width and height are 128…2048. `original_width` (128…2048) and `tea_cache_end` (0…1000) back up the Krita "don't echo options" report.
8. **ATS for Tailscale IPs.** Apple's iOS 17 text points to `NSExceptionDomains` IP/CIDR entries. Whether `NSAllowsLocalNetworking` alone covers 100.64.0.0/10 is now marked UNVERIFIED, with a CIDR exception recommended.
9. **Tailscale Serve needs HTTPS certificates enabled in the tailnet.** This has been added.
10. **ComfyUI `/prompt`.**
    - Validation errors are HTTP **400**.
    - Success also includes `node_errors`.
    - A client-supplied `prompt_id` must be canonical **lowercase**. Swift's `UUID().uuidString` is uppercase, so lowercase it.

### Still UNVERIFIED (closed-source app UI)

- The in-app HTTP default port 7860 and the gRPC default.
- The address that "allow all connections" binds to.
- What the TLS toggle does in HTTP mode.
- Whether HEIC is accepted in `init_images`.
- Video frames over HTTP.
- Whether Tailscale traffic triggers the local-network prompt.
- Draw Things+ pricing.
- `tailscale serve --bg 7860` as one combined command: the flag and the port form are documented separately; the combination is standard CLI usage but not shown verbatim.
