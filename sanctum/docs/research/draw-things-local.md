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
| `POST` | `/sdapi/v1/img2img` | Image-to-image from **exactly one** image in `init_images`. With no `init_images`, the app's own canvas image and mask are used (`.prefersDefault`). |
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
| `seed` | int | -1…4294967295 | -1 = random (range from source; random semantics UNVERIFIED but standard). |
| `steps` | int | 1…150 | |
| `guidance_scale` (`cfg_scale`) | double | 0…50 | "Text Guidance" in the app UI (wiki glossary). Use about 1.0 for distilled FLUX-family models (community). |
| `sampler` (`sampler_name`, `sampler_index`) | string enum | Exact strings: `DPM++ 2M Karras`, `Euler a`, `DDIM`, `UniPC`, `DPM++ SDE Karras`, `PLMS`, `LCM`, `Euler A Substep`, `DPM++ SDE Substep`, `TCD`, `TCD Trailing`, `Euler A Trailing`, `DPM++ SDE Trailing`, `DPM++ 2M AYS`, `Euler A AYS`, `DPM++ SDE AYS`, `DPM++ 2M Trailing`, `DDIM Trailing`, `UniPC Trailing`, `UniPC AYS` | **Exact match required.** `Euler a` has a lowercase "a"; community docs that say "Euler A" or "Euler" would get a 422. |
| `strength` (`denoising_strength`) | double | 0…1 | img2img only; txt2img forces it to 1. At 1.0 the init image is effectively ignored (Krita bridge). |
| `batch_count` (`n_iter`) | int | 1…100 | |
| `batch_size` | int | 1…4 | |
| `seed_mode` | enum | `Legacy`, `Scale Alike`, `Torch CPU Compatible`, `NVIDIA GPU Compatible` | |
| `clip_skip` | int | 1…23 | |
| `shift` | double | | Flow-matching models. |
| `hires_fix` (`enable_hr`), `hires_fix_width` (`firstphase_width`), `hires_fix_height` (`firstphase_height`), `hires_fix_strength` | | | |
| `upscaler`, `upscaler_scale` (`upscaler_scale_factor`, 0…4) | | | Upscaler file name from the models dir. Candidate for a "Touch-up → Upscale" feature. |
| `loras` | JSON array of `JSLoRA` | | Exact object shape **UNVERIFIED** (type defined outside the files read). Read the shape from `GET /sdapi/v1/options`. |
| `controls` | JSON array of `JSControl` | | Same as `loras`. |
| `restore_faces` | bool | | Special-cased in ServerModels.swift. Uses the first EverythingZoo face-restoration model. |
| `init_images` | `[string]` | **exactly 1** for img2img | See below. |

**`init_images` encoding (primary, ServerModels.swift):** decoded as `[Data]` by Swift's default `JSONDecoder`, so each item must be **plain base64 with no `data:image/png;base64,` prefix**. The prefix form is accepted by A1111 but would fail here.
- The image is decoded with `CGImageSourceCreateWithData`, so PNG, JPEG and HEIC should all work. HEIC is **UNVERIFIED** but uses the same ImageIO path.
- **The pixel size must equal the request `width`/`height` exactly.** On a mismatch the error is "init_images height doesn't match …". Resize or crop on-device to a multiple of 64 first, and send matching `width`/`height`.
- **No masks over HTTP.** `mask`, `init_mask`, `mask_blur`-as-image and similar keys are rejected as unrecognized. When `init_images` is sent, the server sets `mask = .none` and discards alpha (ServerModels.swift; Krita bridge). Inpainting is therefore **not possible** via HTTP; use gRPC or ComfyUI for it.

Many more keys exist (tiled diffusion/decoding, TeaCache, SOL attention, refiner, video `num_frames`/`fps`, `t5_text`, etc.). The full list is in `allParameters()`. **Safe practice** (used by framebop-studio): call `GET /sdapi/v1/options` first, then send only keys that are present in it.

Minimal txt2img body:
```json
{ "prompt": "…", "negative_prompt": "", "width": 1024, "height": 1024,
  "steps": 8, "seed": -1, "guidance_scale": 1.0 }
```

**Do not echo the whole `options` object back.** Some values the server returns, such as `original_width: 0` and `tea_cache_end: -1`, fail validation with a 422 (Krita bridge).

### 1.5 Responses (primary)

- **Success, 200:** `{"images": ["<base64>", ...]}` (`SuccessResponse { images: [Data] }`).
  - `Data` is JSON-encoded as base64, and the image bytes come from the app delegate. Community reports say they are PNG.
  - There are **no `parameters` or `info` fields**. Community docs that show them describe A1111, not Draw Things.
  - The actual seed used is **not returned**. If Sanctum wants reproducibility, it must send an explicit seed.
- **Error, 422:** `{"error":"HTTPException","detail":"<message>","body":"","errors":""}`. Every error is a 422, including invalid values, unknown keys (`Unrecognized keys: [...]`) and size mismatch. Show `detail` to the user.
- **Video:** the HTTP response carries only `images`. Whether a video model returns its frames as several images is **UNVERIFIED**. Treat HTTP as images only.

### 1.6 Connecting from iPhone (Wi-Fi or Tailscale)

- **ATS:** set `NSAppTransportSecurity → NSAllowsLocalNetworking = YES`. On iOS 17+, ATS **no longer allows IP-address connections by default**, and this key re-enables "unqualified domains, `.local` domains, and IP addresses using IPv4 or IPv6" (Apple NSAllowsLocalNetworking doc).
  - A plain-HTTP connection to a Tailscale **MagicDNS FQDN** (`mac.tailnet.ts.net`) is a qualified public-looking domain, so ATS would block `http://` to it. Use the 100.x IP over HTTP, or use HTTPS (next bullet).
- **Local network privacy:** add `NSLocalNetworkUsageDescription` to Info.plist. iOS 14+ shows a permission prompt on first LAN access (Apple TN3179).
  - If Sanctum browses Bonjour for Draw Things gRPC hosts, also declare `NSBonjourServices` with `_dt-grpc._tcp`. The service type is advertised by the gRPC server; the instance name is suffixed `_tls` or `_notls` (GRPCServerAdvertiser.swift).
  - The HTTP server is **not** Bonjour-advertised in source, so the user enters `host:port` by hand. Offer a "Scan" that probes `GET /sdapi/v1/options` on the user-entered host.
  - Whether connections to Tailscale 100.x addresses trigger the local-network prompt is **UNVERIFIED**.
- **HTTPS option for Tailscale:** on the Mac run `tailscale serve --bg 7860`. Tailscale terminates TLS with a valid `*.ts.net` certificate and proxies to `http://127.0.0.1:7860` (Tailscale Serve docs). The phone then uses `https://<mac>.<tailnet>.ts.net/sdapi/v1/txt2img` with no ATS exception.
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
  - The response has `prompt_id` and `number` (queue position). On validation failure it has `error` and `node_errors` instead (comms_routes).
  - If you supply `prompt_id`, it must be a valid UUID ("prompt_id must be a valid UUID", server.py).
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
   - Host (IP, `.local`, or `*.ts.net`), Port (defaults 7860 and 8188), and an HTTP/HTTPS toggle.
   - A **Test connection** button that calls `GET /sdapi/v1/options` or `GET /system_stats`. It shows the current Draw Things model, plus a model picker for ComfyUI.
   - Inline setup help: "Settings → Advanced → API Server → Protocol: HTTP, Server Online: on, **Bridge Mode: off**". Recommend IP "localhost only" plus `tailscale serve --bg 7860` for encrypted remote access.
3. Draw Things request rules:
   - Send only keys found in `options`.
   - Snap width/height to multiples of 64.
   - For img2img, resize the image to exactly width×height and send it as **raw base64 with no data-URI prefix**.
   - Use exact sampler strings.
   - Always send an explicit seed, and record it in Sanctum's edit history because the response has no metadata.
   - Use long timeouts and one in-flight job at a time. Keep the UI usable while waiting, and do not retry a running job.
4. Masked touch-ups (object removal, inpainting) go to ComfyUI, or to the cloud providers. Draw Things HTTP cannot take masks.
5. Info.plist entries:
   - `NSAllowsLocalNetworking = YES`
   - `NSLocalNetworkUsageDescription`
   - `NSBonjourServices = ["_dt-grpc._tcp"]`, only if Bonjour discovery is added
6. Privacy: generated images arrive as bytes in the response. Write them straight into the encrypted vault and never to the Photos library or a temp file in plaintext.

## 5. Open items (UNVERIFIED)

- The in-app HTTP default port (7860 per community) and the in-app gRPC default (7859 vs 7888).
- The exact bind address that "allow all connections" uses.
- Whether the in-app "TLS" toggle has any effect in HTTP mode. Source suggests no.
- The JSON shapes of `loras` and `controls` objects.
- Video frame output over HTTP.
- HEIC acceptance in `init_images`.
- Whether Tailscale 100.x traffic triggers the iOS local-network prompt.
- Pricing: not applicable. Draw Things local generation is free; the app is free on the App Store, and Draw Things+ ($8.99/mo per one community source) only covers Cloud Compute, which Sanctum should avoid. The price is **UNVERIFIED** from an official page.
