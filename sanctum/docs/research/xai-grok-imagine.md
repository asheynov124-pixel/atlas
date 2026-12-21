# xAI "Grok Imagine" API: image generation, image editing, video generation

Research brief for Sanctum, a native iOS SwiftUI app that calls the provider directly from the iPhone with the user's own API key stored in Keychain.
Researched 2026-12-21. Sources are the official docs, fetched as raw Markdown (`<page>.md`) from `docs.grok.com`. xAI's docs now live at **docs.grok.com**, branded "SpaceXSI Docs"; the article metadata shows the Imagine pages were last modified 2026-12-16.

Facts not confirmed from a primary source are marked **UNVERIFIED**.

---

## 0. TL;DR for implementation

| Item | Value | Source |
|---|---|---|
| Base URL (inference) | `https://api.grok.com` (paths under `/v1/...`) | https://docs.grok.com/developers/rest-api-reference/inference |
| Auth header | `Authorization: Bearer <XAI_API_KEY>` | same |
| Content type | `application/json` for **all** image/video requests. Edits are JSON, not multipart. | https://docs.grok.com/developers/model-capabilities/images/editing |
| Image model (current) | `grok-imagine-image-2.0` ($0.04/image) | https://docs.grok.com/developers/models |
| Image model (cheap, legacy 1.0) | `grok-imagine-image` ($0.02/image) | https://docs.grok.com/developers/models |
| Video models | `grok-imagine-video-1.5` ($0.08/s), `grok-imagine-video-1.5-lite` ($0.02/s), `grok-imagine-video` ($0.05/s; the only one that supports video **edit** and **extend**) | https://docs.grok.com/developers/models , https://docs.grok.com/developers/model-capabilities/video/overview |
| Image generate | `POST /v1/images/generations`, synchronous by default | https://docs.grok.com/developers/rest-api-reference/inference/images |
| Image edit | `POST /v1/images/edits`, synchronous by default, 1–5 source images | same |
| Deferred image poll | `GET /v1/images/{request_id}` | same |
| Video generate | `POST /v1/videos/generations` returns `{request_id}`, always async | https://docs.grok.com/developers/rest-api-reference/inference/videos |
| Video edit / extend | `POST /v1/videos/edits`, `POST /v1/videos/extensions` | same |
| Video poll | `GET /v1/videos/{request_id}` returns `status` `pending`/`done`/`failed`, plus `progress` 0–100 | same |
| Key check | `GET /v1/api-key` | https://docs.grok.com/developers/rest-api-reference/inference/other |
| Do NOT use | `https://us.api.grok.com/v1`: it serves no image or video APIs | https://docs.grok.com/developers/advanced-api-usage/regions |

`grok-2-image` no longer appears anywhere in the current docs (models, pricing, rate-limits, release notes or legacy pages). Treat it as gone. Do not ship it as a model id. Inferred from its absence: **UNVERIFIED** whether the slug still resolves.

---

## 1. Hosts, auth, keys

- Base URLs: inference (images, videos, files, models) is `https://api.grok.com`, authenticated with `Authorization: Bearer <API key>`. Management APIs are at `https://management-api.x.ai` and use a separate management key that the app does not need. Source: https://docs.grok.com/developers/rest-api-reference/inference
- "The Grok API is compatible with the OpenAI REST API." Source: same page.
- Legacy host `https://api.x.ai/v1/...`: the official marketing page https://grok.com/product/api/imagine still shows `curl https://api.x.ai/v1/images/generations ...`. A live probe on 2026-12-21 of `GET https://api.x.ai/v1/models` without credentials returned HTTP 401 `{"code":"unauthenticated:no-credentials",...}`, so the host is alive. **UNVERIFIED** that it is a full long-term alias; use `api.grok.com` as the default and make the base URL a constant.
- API keys are created at `https://console.x.ai/team/default/api-keys`. Source: https://docs.grok.com/developers/rest-api-reference/inference
- **Validate a pasted key** with `GET /v1/api-key`. It returns `api_key_blocked`, `api_key_disabled`, `api_key_id`, `name`, `redacted_api_key`, `team_blocked`, `team_id`, `user_id`, `create_time`, `modify_time`, `modified_by` and an `acls` array of strings (plural: `acls`, e.g. `"api-key:model:*"`). Source: https://docs.grok.com/developers/rest-api-reference/inference/other
- Regional: `https://us.api.grok.com/v1` "currently serves two models, `grok-4.7` and `grok-4.6`, and none of the image generation or video generation APIs." Source: https://docs.grok.com/developers/advanced-api-usage/regions
- The image and video models are available in us-east-1 and us-west-2. Source: https://docs.grok.com/developers/models/grok-imagine-image-2.0 (and the per-model video pages).

### HTTP errors (synchronous)
Source: https://docs.grok.com/developers/debugging

| Code | Meaning |
|---|---|
| 400 | Invalid argument, or an **incorrect API key** (note that a bad key can come back as 400, not 401) |
| 401 | Missing or invalid Authorization header |
| 403 | Key or team lacks permission, or is blocked |
| 404 | Model not found, or bad URL |
| 422 | A field in the POST body has an invalid format |
| 429 | Rate limit, or a "ramp limit" after a sudden traffic increase |

Video docs: "Authentication errors, missing models, and rate limits are returned synchronously as standard API errors before a video job is created". Source: https://docs.grok.com/developers/model-capabilities/video/generation

---

## 2. Image generation: `POST /v1/images/generations`

Sources: https://docs.grok.com/developers/model-capabilities/images/generation and https://docs.grok.com/developers/rest-api-reference/inference/images

### Request JSON fields
| Field | Type / values | Notes |
|---|---|---|
| `model` | string | `grok-imagine-image-2.0` (recommended), or `grok-imagine-image` |
| `prompt` | string | Required in practice. The `grok-imagine-image` model object shows `max_prompt_length: 1024` (https://docs.grok.com/developers/rest-api-reference/inference/models). The limit for 2.0 is **UNVERIFIED**; read it from `GET /v1/image-generation-models/{id}`. |
| `n` | int `1`–`10`, default `1` | Multiple variations in one call |
| `aspect_ratio` | `"1:1" "3:4" "4:3" "9:16" "16:9" "2:3" "3:2" "9:19.5" "19.5:9" "9:20" "20:9" "1:2" "2:1" "21:9" "5:2" "auto"` | Default `auto` (the model picks). The guide lists `19.5:9`/`9:19.5` as matching modern iPhone displays. |
| `resolution` | `"1k"` (default), `"2k"`; the REST schema also lists `"1.5k"` | The guide documents only 1k and 2k. Treat `1.5k` as **UNVERIFIED** in practice. |
| `quality` | `"low"`, `"medium"`, `"auto"` (default) | Only on `grok-imagine-image-2.0`. `auto` currently serves `low` for generation and `medium` for edits, and you are billed at the served quality. This field is in the guide but missing from the REST schema. The pricing matrix schema mentions `"high"`; **UNVERIFIED** whether requests accept `high`. |
| `response_format` | `"url"` (default) or `"b64_json"` | Use `b64_json` for Sanctum (see privacy notes below) |
| `deferred` | bool | Returns `{request_id}` immediately. Poll `GET /v1/images/{request_id}`. Only `response_format: "url"` is allowed in this mode. Results are kept 24 h. |
| `storage_options` | `{filename (req), expires_after (3600–2592000 s), public_url (bool or object)}` | Saves the output to xAI Files storage. **Sanctum should NOT use this** (it keeps a copy on xAI's servers). |
| `output.upload_urls` | string[] (length must equal `n`) | xAI PUTs each image to your pre-signed URLs. Not needed for an on-device app. |
| `user` | string | End-user id for abuse monitoring (optional) |

### Response (synchronous)
```json
{
  "data": [
    { "url": "https://imgen.x.ai/...jpg", "mime_type": "image/jpeg" }
    // or with response_format=b64_json:
    // { "b64_json": "<base64, NO data: prefix>", "mime_type": "image/jpeg" }
  ],
  "usage": { "cost_in_usd_ticks": 400000000, "input_tokens": ..., "output_tokens": ..., "total_tokens": ... }
}
```
- `data[].b64_json` is base64 "without the data-URI prefix". `data[].mime_type` can be `image/png`, `image/jpeg` or `image/webp`. Outputs are JPEG unless the requested quality produces PNG. Source: https://docs.grok.com/developers/rest-api-reference/inference/images
- `usage.cost_in_usd_ticks`: 1 USD cent is 100,000,000 ticks, so $1 is 10,000,000,000 ticks. Use it to show a per-generation cost in the UI. Source: same.
- Hosted URLs are "temporary, so download or process promptly". Source: https://docs.grok.com/developers/model-capabilities/images/generation. They are ephemeral and served on `imgen.x.ai`. Source: https://docs.grok.com/developers/model-capabilities/imagine/files
- Moderation: SDKs expose `respect_moderation`. If it is false, the image was filtered. Source: https://docs.grok.com/developers/model-capabilities/images/generation. For REST, the per-image moderation field is not in the image schema (it does exist for video). **UNVERIFIED** how a filtered image appears in the REST response, so handle a missing `url`/`b64_json` gracefully.
- The `usage` token breakdown mentions a "prompt-rewriting (upsampler) LLM": prompts are rewritten server-side. Source: https://docs.grok.com/developers/rest-api-reference/inference/images

### Deferred polling (images)
`GET /v1/images/{request_id}` returns:
- HTTP **202** `{"request_id","status":"pending"}`
- HTTP **200** `{"request_id","status":"done","data":[{"url":...,"mime_type":...}],"usage":{...}}`
- Deferred results are stored server-side and "retained for 24 hours" (https://docs.grok.com/developers/model-capabilities/images/generation). Under ZDR, `output.upload_urls` is "required for deferred image requests" (https://docs.grok.com/developers/faq/security). Sanctum should therefore **not** use `deferred`.
- HTTP **200** `{"status":"failed","error":{"code","message"}}`. A failure is returned in the body, not as an HTTP error.

Error codes: `invalid_argument`, `permission_denied`, `failed_precondition`, `service_unavailable`, `internal_error`. Source: https://docs.grok.com/developers/rest-api-reference/inference/images and https://docs.grok.com/developers/model-capabilities/images/generation

### Example
```bash
curl -X POST https://api.grok.com/v1/images/generations \
  -H "Authorization: Bearer $XAI_API_KEY" -H "Content-Type: application/json" \
  -d '{"model":"grok-imagine-image-2.0","prompt":"...","aspect_ratio":"3:2",
       "resolution":"2k","quality":"medium","response_format":"b64_json","n":1}'
```
Source: https://docs.grok.com/developers/model-capabilities/images/prompting-guide

---

## 3. Image editing: `POST /v1/images/edits`

Sources: https://docs.grok.com/developers/model-capabilities/images/editing , https://docs.grok.com/developers/model-capabilities/images/multi-image-editing , https://docs.grok.com/developers/rest-api-reference/inference/images

- The request is **JSON**. "The OpenAI SDK's `images.edit()` method is not supported for image editing because it uses `multipart/form-data`, while the Grok API requires `application/json`."
- Fields: the same as generation (`model`, `n`, `aspect_ratio`, `resolution`, `quality`, `response_format`, `deferred`, `storage_options`, `output`, `user`), plus:
  - `prompt` (string, **required**)
  - `image`: `{ "url": "<https URL or data:image/...;base64,...>" }` or `{ "file_id": "..." }`. These are mutually exclusive. JPEG, PNG or WebP. `url` "Also accepts `image_url` for compatibility". The official curl example also sends `"type": "image_url"` inside the object.
  - `images`: an array of the same objects, for multi-reference edits. It is **mutually exclusive with `image`**. Refer to the images in the prompt as `<IMAGE_0>`, `<IMAGE_1>`, and so on.
- Limit: **up to 5 source images** per edit (raised from 3 in August 2026). Source: https://docs.grok.com/developers/release-notes
- Output aspect ratio follows the **first input image** unless `aspect_ratio` is set. Source: https://docs.grok.com/developers/model-capabilities/images/multi-image-editing
- Multi-turn editing: feed each output back in as the next input. Source: https://docs.grok.com/developers/model-capabilities/images/editing
- Billing: "Image edits are billed for both the input image and the generated output image." Source: https://docs.grok.com/developers/model-capabilities/imagine. The input charge is "$0.01 per input image on edits". Source: https://docs.grok.com/developers/migration/imagine-image-quality-nov-2
- Default quality for edits under `auto` is `medium`. Source: https://docs.grok.com/developers/model-capabilities/images/generation
- No mask/inpainting field exists in the schema. Edits are prompt-driven only. (Inferred from the full REST schema; no mask parameter is documented.)

Sanctum (on-device photo) example body:
```json
{
  "model": "grok-imagine-image-2.0",
  "prompt": "Remove the person in the background; keep everything else identical",
  "image": { "url": "data:image/jpeg;base64,/9j/4AAQ..." },
  "quality": "medium",
  "response_format": "b64_json"
}
```

### Input image limits
- The general "Image input models" limits are 25 MiB max per image; JPEG, PNG, WebP (and ICO); minimum 8 px per side and 512 px total; URLs must be `https://`, public, and download within 5 s. Source: https://docs.grok.com/developers/models. That section is written for image-understanding inputs; **UNVERIFIED** that the same caps apply to `/v1/images/edits`. Recommendation: downscale to ≤ 2048 px long edge and re-encode to JPEG at about 0.85 quality before base64 encoding. HEIC must be converted, since only JPEG, PNG and WebP are accepted. Source: https://docs.grok.com/developers/rest-api-reference/inference/images
- Max JSON body size: **UNVERIFIED** (not documented).

---

## 4. Video generation: `POST /v1/videos/generations` (async)

Sources: https://docs.grok.com/developers/model-capabilities/video/generation , https://docs.grok.com/developers/model-capabilities/video/overview , https://docs.grok.com/developers/rest-api-reference/inference/videos

### Models and capabilities (from the overview table)
| Capability | `grok-imagine-video-1.5` | `grok-imagine-video-1.5-lite` | `grok-imagine-video` |
|---|---|---|---|
| Text-to-video | up to 1080p native | up to 1080p (upscaled from 720p) | up to 720p |
| Image-to-video | up to 1080p native | up to 1080p (upscaled) | up to 720p |
| Reference images | up to 14 images, 15 s, 720p | no | up to 7 images, 10 s, 720p |
| Voice references (`reference_audios`) | up to 3 | no | no |
| First/last frame, keyframes | yes (≤4 keyframes) | no | no |
| Video edit | no | no | yes (source ≤ 8.7 s) |
| Video extension | no | no | yes (adds 2–10 s) |
| Duration | 1–15 s | 1–15 s | 1–15 s |
| Resolution | 480p, 720p, 1080p | 480p, 720p, 1080p | 480p, 720p |
| Aspect ratio | 1:1, 16:9, 9:16, 4:3, 3:4, 3:2, 2:3, 21:9, 5:2 | same | same |
| Audio | native, lip-synced speech | native, lip-synced speech | generated audio |

xAI recommends `-1.5-lite` for simple videos and `-1.5` for references, voices, pinned frames or native 1080p. Source: https://docs.grok.com/developers/model-capabilities/video/overview. `grok-imagine-video-1.5` aliases: `grok-imagine-video-1.5-preview`, `grok-imagine-video-1.5-2026-05-30`. Source: https://docs.grok.com/developers/models/grok-imagine-video-1.5

### Request JSON fields
| Field | Notes |
|---|---|
| `model` | one of the three above |
| `prompt` | Required for text-to-video. The guide says it is **optional** for any request that includes `image`, `reference_images`, `last_frame` or `keyframes`. (The REST schema text still says it is required for reference-to-video; send a prompt with references to be safe.) |
| `duration` | int 1–15, default **8** (reference-to-video on `grok-imagine-video` maxes at 10). Also accepts `seconds`, and number or string values. |
| `aspect_ratio` | `"1:1" "16:9" "9:16" "4:3" "3:4" "3:2" "2:3" "21:9" "5:2"`, default `16:9`. **Ignored for image-to-video**: output matches the input image. |
| `resolution` | `"480p"` (default), `"720p"`, `"1080p"`. Reference-to-video is capped at 720p. |
| `image` | `{url}` (https URL or base64 data URL, JPEG/PNG/WebP) or `{file_id}`. The **first frame** for image-to-video. |
| `last_frame` | same shape; 1.5 only; pins the last frame (pass the same image as `image` to make a loop). Documented in the guide and overview; it is **not listed in the REST schema** (same as `generate_audio`). |
| `keyframes` | ≤4 entries of `{ "image": {url or file_id}, "timestamp_s": <0 < t < duration> }`, on a 1/3-second grid; 1.5 only |
| `reference_images` | array of `{url or file_id}`; refer to them as `<IMAGE_0>…` in the prompt. If `image` is also set, `image` takes `<IMAGE_0>` and the references start at `<IMAGE_1>`. |
| `reference_audios` | ≤3 entries of `{ "voice_id": "eve" }` (preset TTS voices, case-insensitive; an unknown id returns 400 with the list) or `{ "url": ... }` (custom audio is for trusted partners only). Refer to them as `<AUDIO_0>…`. |
| `generate_audio` | `false` gives a silent video (audio is on by default). This is in the guide; it is not listed in the REST schema. |
| `storage_options`, `output.upload_url` | Persist to xAI Files, or have xAI PUT the MP4 (`Content-Type: video/mp4`) to your pre-signed URL |
| `user` | optional end-user id |

The mode is chosen by which fields are present: `prompt` only is text-to-video; `prompt` + `image` is image-to-video; `reference_images`/`reference_audios`/`last_frame`/`keyframes` make it reference-to-video. Classic `grok-imagine-video` rejects `last_frame` and `keyframes`, and rejects combining `image` with references. Source: https://docs.grok.com/developers/model-capabilities/video/generation

Text-to-video on 1.5 and 1.5-lite runs as text-to-image, then image-to-video internally. The intermediate frame is not returned. Source: same.

### Start response
```json
{ "request_id": "d97415a1-5796-b7ec-379f-4e6819e08fdf" }
```

### Poll: `GET /v1/videos/{request_id}`
- `status`: `"pending"` | `"done"` | `"failed"`. The video *extension* guide's polling loops also check for `"expired"` (https://docs.grok.com/developers/model-capabilities/video/extension); **UNVERIFIED** as a formal enum value, but handle it. The HTTP status of a pending video poll is not documented (images use 202), so accept both 200 and 202 as non-errors.
- `progress`: an int 0–99 while pending, 100 when done, omitted when failed. Use it for a progress ring.
- `video`: `{ url, duration, respect_moderation, file_output?, storage_error? }`. If `respect_moderation` is false, the url is empty.
- `model`, `usage.cost_in_usd_ticks`
- `error`: `{code, message}` with code in `invalid_argument | permission_denied | failed_precondition | service_unavailable | internal_error`. Moderation blocks come back as `invalid_argument`.

Done example:
```json
{
  "status": "done",
  "video": { "url": "https://vidgen.x.ai/xai-vidgen-bucket/xai-video-{request_id}.mp4",
             "duration": 6, "respect_moderation": true },
  "model": "grok-imagine-video"
}
```
Failed example: `{"status":"failed","error":{"code":"invalid_argument","message":"Prompt cannot be empty. Please provide a prompt."}}`

Sources: https://docs.grok.com/developers/rest-api-reference/inference/videos , https://docs.grok.com/developers/model-capabilities/video/generation

**Polling guidance:**
- A job "typically takes up to several minutes". The official SDK defaults are a 10-minute timeout, polling every 1 s (Python) or 5 s (AI SDK). Recommendation: poll every 3–5 s with backoff and a 10-min cap.
- Persist the `request_id` so the app can resume after it is backgrounded.
- The output is an MP4 on the ephemeral `vidgen.x.ai`, so download it to the encrypted vault immediately ("download/process it promptly"). **UNVERIFIED**: exact URL lifetime.

Source: https://docs.grok.com/developers/model-capabilities/video/generation

### Video edit: `POST /v1/videos/edits` (`grok-imagine-video` only)
- Body: `{ "model":"grok-imagine-video", "prompt": "...", "video": {"url": "<https or base64 data URL, .mp4>"} | {"file_id": ...} }`
- Source must be `.mp4` (H.264, H.265 or AV1) and ≤ 8.7 s. The output keeps the source's duration and aspect ratio, capped at 720p.
- `duration`, `aspect_ratio` and `resolution` are not supported.
- Poll with the same `GET /v1/videos/{id}`.

Sources: https://docs.grok.com/developers/model-capabilities/video/editing , https://docs.grok.com/developers/rest-api-reference/inference/videos

### Video extension: `POST /v1/videos/extensions` (`grok-imagine-video` only)
- Body: `{ "model":"grok-imagine-video", "prompt":"what happens next", "duration": 2-10 (default 6), "video": {...} }`
- Source is an MP4 of 2–15 s. `duration` is the **added** length, and the result contains original plus extension.
- Output is capped at 720p.

Sources: https://docs.grok.com/developers/model-capabilities/video/extension , https://docs.grok.com/developers/rest-api-reference/inference/videos

---

## 5. Pricing

Sources: https://docs.grok.com/developers/pricing , https://docs.grok.com/developers/models , https://docs.grok.com/developers/model-capabilities/imagine

| Model | Listed price |
|---|---|
| `grok-imagine-image` | $0.02 / image |
| `grok-imagine-image-2.0` | $0.04 / image (1K, low). 2K low is $0.06. Edits add $0.01 per **input** image. (The low-tier figures are from https://docs.grok.com/developers/migration/imagine-image-quality-nov-2.) |
| `grok-imagine-video` | $0.050 / s |
| `grok-imagine-video-1.5` | $0.080 / s ("from"; it varies by resolution) |
| `grok-imagine-video-1.5-lite` | $0.020 / s ("from") |

- Video: "per-second pricing where both duration and resolution affect the total cost." The per-resolution table is **not published** in the docs Markdown (**UNVERIFIED**). The official landing page demo shows "720p · 6 s · $0.84" for video, which implies about $0.14/s at 720p on 1.5 (marketing UI, **UNVERIFIED**). It also lists "$0.01 / img" as the video input-image price. Source: https://grok.com/product/api/imagine
- `medium` image quality price: **UNVERIFIED**. Fetch it live. `GET /v1/image-generation-models/{model_id}` returns `image_price` and a `pricing[]` matrix of `{quality, resolution, price_per_image}`, where `price_per_image` is in 1/100,000,000 of a USD cent. Source: https://docs.grok.com/developers/rest-api-reference/inference/models. Caveats from the same page: `image_price` is described as "USD cents", but the example value is `200000000`, which only makes sense in ticks (= $0.02); parse both fields as ticks and sanity-check. The schema also says medium is the default when `quality` is unset, which contradicts the guide's `auto` default. `GET /v1/video-generation-models/{id}` returns **no price fields** (only id, aliases, modalities, version), so video cost can only be estimated client-side from the flat per-second list price and then read exactly from `usage.cost_in_usd_ticks`.
- After each call, show the exact charge from `usage.cost_in_usd_ticks`.
- The batch discount does not apply to image or video. Priority processing is not available for image or video. Source: https://docs.grok.com/developers/pricing

## 6. Rate limits
Source: https://docs.grok.com/developers/rate-limits , plus the per-model pages

| Model | RPS by tier (T0 → T4) |
|---|---|
| `grok-imagine-image`, `grok-imagine-image-2.0` | 6, 12, 25, 50, 100 |
| `grok-imagine-video`, `-1.5`, `-1.5-lite` | 10, 20, 39, 79, 158 |

Tiers come from cumulative spend since 2026-01-01 ($0, $50, $250, $1k, $5k). The page also says "Rate limit tiers apply to text and voice models. For increases to image & video model limits, contact sales", which sits oddly next to the tiered image/video rows; plan for the T0 values (6 RPS image, 10 RPS video). "Ramp limits" return 429 after a sudden usage spike: the JSON body has `"code": "slow_down"` and the response carries a `retry-after` header; "wait at least the number of seconds in the `retry-after` header before retrying" (confirmed, https://docs.grok.com/developers/rate-limits#ramp-limits). Other 429s are the team's own limit or model capacity, and the message says which.

## 7. Deprecations and model ids history
- `grok-imagine-image-pro` redirected to `grok-imagine-image-quality` on 2026-05-15. Source: https://docs.grok.com/developers/migration/may-15-retirement
- `grok-imagine-image-quality` (and therefore `-pro`) has been served by `grok-imagine-image-2.0` at `quality: "low"` since **2026-11-02**. The slug still resolves. Source: https://docs.grok.com/developers/migration/imagine-image-quality-nov-2 , https://docs.grok.com/developers/release-notes
- `grok-imagine-image` (1.0) is unaffected and still listed. `grok-2-image` is absent from all current docs (see the TL;DR).
- Recommendation: hard-code `grok-imagine-image-2.0`, `grok-imagine-video-1.5`, `grok-imagine-video-1.5-lite` and `grok-imagine-video`, and optionally refresh the list from `GET /v1/image-generation-models` and `GET /v1/video-generation-models`. Source: https://docs.grok.com/developers/rest-api-reference/inference/models

## 8. Privacy notes for a private vault (important)
Source: https://docs.grok.com/developers/faq/security , https://docs.grok.com/developers/model-capabilities/imagine/files

- By default "all API requests and responses are stored on our servers (encrypted at rest) for 30 days for auditing… SpaceXSI does not train on this data". The user's private photo **leaves the device and is retained by xAI for 30 days**. Show this in a consent sheet before the first cloud edit.
- Zero Data Retention (ZDR) is a team-level, self-serve toggle in the Console. Under ZDR there are no Files or `file_id` inputs and no stored outputs. For images, use base64 (`b64_json`) or `output.upload_urls`. For **video you must supply `output.upload_url`**: xAI PUTs the MP4 there and stores nothing. A pure on-device app has no upload bucket, so **video generation is effectively unavailable to a ZDR team without a pre-signed URL** (design implication; it follows from the doc text).
- Pass inputs as base64 data URIs, not `file_id` or `storage_options`, so nothing is written to the xAI Files store.
- Request `response_format: "b64_json"` for images so the bytes come back inline. **UNVERIFIED** whether the ephemeral `imgen.x.ai` copy is also created when b64 is requested.
- Videos always come back as an ephemeral `vidgen.x.ai` URL (unless `output.upload_url` is used). Download it with the URLSession background transfer, then move it into the encrypted container right away.
- Don't send PII in `user`. If it is used at all, send a hashed opaque id. The Security FAQ now names `safety_identifier` as "the documented field going forward" (legacy `user` still accepted), but lists it only for Chat Completions, Responses, deferred chat, Batch and gRPC; the image and video REST schemas still show only `user`. Simplest for Sanctum: send neither. Source: https://docs.grok.com/developers/faq/security

## 9. Swift implementation sketch

```swift
enum XAI {
    static let base = URL(string: "https://api.grok.com/v1")!
}

struct XAIImageRequest: Encodable {
    var model = "grok-imagine-image-2.0"
    var prompt: String
    var n: Int? = 1
    var aspect_ratio: String? = nil      // "auto", "1:1", "9:19.5", ...
    var resolution: String? = nil        // "1k" | "2k"
    var quality: String? = nil           // "low" | "medium" | "auto"
    var response_format = "b64_json"
}
struct XAIImageRef: Codable { var url: String?; var file_id: String? } // url = "data:image/jpeg;base64,..."
struct XAIEditRequest: Encodable {
    var model = "grok-imagine-image-2.0"
    var prompt: String
    var image: XAIImageRef? = nil        // XOR images
    var images: [XAIImageRef]? = nil     // ≤5, prompt refs <IMAGE_0>…
    var aspect_ratio: String? = nil
    var resolution: String? = nil
    var quality: String? = nil
    var response_format = "b64_json"
}
struct XAIImageResponse: Decodable {
    struct Item: Decodable { let url: String?; let b64_json: String?; let mime_type: String? }
    struct Usage: Decodable { let cost_in_usd_ticks: Int? }
    let data: [Item]; let usage: Usage?
}

struct XAIVideoRequest: Encodable {
    var model = "grok-imagine-video-1.5-lite"
    var prompt: String?
    var image: XAIImageRef? = nil        // image-to-video first frame
    var last_frame: XAIImageRef? = nil   // 1.5 only
    var duration: Int? = 6               // 1...15
    var aspect_ratio: String? = nil      // ignored when image is set
    var resolution: String? = "720p"     // 480p | 720p | 1080p
    var generate_audio: Bool? = nil
}
struct XAIVideoStart: Decodable { let request_id: String }
struct XAIVideoPoll: Decodable {
    struct Video: Decodable { let url: String?; let duration: Int?; let respect_moderation: Bool? }
    struct Err: Decodable { let code: String; let message: String }
    struct Usage: Decodable { let cost_in_usd_ticks: Int? }
    let status: String          // pending | done | failed (| expired)
    let progress: Int?
    let video: Video?
    let error: Err?
    let model: String?
    let usage: Usage?
}
// headers: "Authorization: Bearer \(keychainKey)", "Content-Type: application/json"
// ticks -> USD: Double(ticks) / 10_000_000_000
```

Use a `URLSession` with `timeoutIntervalForRequest` of about 120 s for synchronous image calls: 2K, medium quality and n>1 can take a while. Request latency is **UNVERIFIED** and not documented. Do **not** use `deferred: true` in Sanctum: it forces `response_format: "url"`, keeps the result on xAI's servers for 24 h, and needs `output.upload_urls` under ZDR. For several images, send `n` (1–10) in one synchronous call, or run a few calls concurrently within the RPS limit.

## 10. Open questions / UNVERIFIED summary
1. Whether `api.x.ai` is a permanent alias of `api.grok.com` (it responds 401 without a key; the docs use `api.grok.com`).
2. The exact per-resolution video price table and the `medium` image price. Fetch them from the `/v1/image-generation-models/{id}` pricing matrix at runtime.
3. Whether `quality: "high"` and `resolution: "1.5k"` are accepted on requests (they appear only in the schema).
4. The maximum request body and image size for edits and image-to-video data URIs (the 25 MiB figure is from the image-understanding section).
5. The lifetime of the ephemeral `imgen.x.ai` and `vidgen.x.ai` URLs, and whether a `b64_json` response still creates a hosted copy.
6. `"expired"` as a video status value (it appears only in the video-extension guide's polling loops).
7. How a moderated image appears in the REST image response (no `respect_moderation` field in the REST image schema).
8. The marketing page shows a `"size":"2K"` field (https://grok.com/product/api/imagine). The docs and schema use `resolution: "2k"`; follow the docs.

---

## Verification

Re-checked on 2026-12-21 by a second pass. Each claim was checked against a fresh fetch of the raw doc Markdown from `docs.grok.com`, plus an unauthenticated live probe of both hosts.

### Confirmed (no change needed)
| # | Claim | Primary source |
|---|---|---|
| 1 | Inference base URL `https://api.grok.com`, auth `Authorization: Bearer <API key>`. Management APIs are on `management-api.x.ai`. Live probe: `GET https://api.grok.com/v1/models` and `GET https://api.x.ai/v1/models` both return 401 `unauthenticated:no-credentials` without a key, so both hosts are up. | https://docs.grok.com/developers/rest-api-reference/inference |
| 2 | `https://us.api.grok.com/v1` serves only `grok-4.7` and `grok-4.6`, and no image or video APIs. | https://docs.grok.com/developers/advanced-api-usage/regions |
| 3 | Paths: `POST /v1/images/generations`, `POST /v1/images/edits`, `GET /v1/images/{request_id}` (202 while pending; a failure is a 200 body), `POST /v1/videos/generations`, `POST /v1/videos/edits`, `POST /v1/videos/extensions`, `GET /v1/videos/{request_id}`, `GET /v1/api-key`. | https://docs.grok.com/developers/rest-api-reference/inference/images , .../videos , .../other |
| 4 | Image request fields: `aspect_ratio` enum (16 values including `9:19.5` and `auto`), `resolution` `1k`/`2k`/`1.5k`, `response_format` `url`/`b64_json`, `image` XOR `images` with `{url}` or `{file_id}`, `prompt` required on edits, `n` 1–10. Response: `data[].b64_json` (no data-URI prefix), `mime_type`, `usage.cost_in_usd_ticks` (1 cent = 1e8 ticks). `quality` (`low`/`medium`/`auto`, 2.0 only) is in the guide and absent from the REST schema. | same, plus https://docs.grok.com/developers/model-capabilities/images/generation |
| 5 | Edits must be JSON; the OpenAI SDK's multipart `images.edit()` is not supported. Up to 5 source images (raised from 3 in the August 2026 release notes). Output aspect follows the first image. | https://docs.grok.com/developers/model-capabilities/images/editing , .../multi-image-editing , https://docs.grok.com/developers/release-notes |
| 6 | Model ids and prices: `grok-imagine-image` $0.02, `grok-imagine-image-2.0` $0.04, `grok-imagine-video` $0.050/s, `grok-imagine-video-1.5` $0.080/s, `grok-imagine-video-1.5-lite` $0.020/s. 1.5 aliases are `grok-imagine-video-1.5-preview` and `grok-imagine-video-1.5-2026-05-30`. The 2.0 low tier is $0.04 at 1K and $0.06 at 2K, plus $0.01 per input image on edits. `grok-imagine-image-quality` and `-pro` have been served by 2.0 `low` since 2026-11-02. | https://docs.grok.com/developers/models , .../models/grok-imagine-video-1.5 , .../migration/imagine-image-quality-nov-2 |
| 7 | Video capability matrix (references 14/7, voices 3, first/last frame and ≤4 keyframes on 1.5 only, edit only on `grok-imagine-video` with a source ≤ 8.7 s, extension adds 2–10 s with default 6 on a 2–15 s source, all capped at 720p). Video defaults: `duration` 8, `resolution` 480p, `aspect_ratio` 16:9. `generate_audio: false` gives a silent video. Poll fields: `status`, `progress`, `video.{url,duration,respect_moderation}`. Error codes are as listed, and moderation blocks map to `invalid_argument`. | https://docs.grok.com/developers/model-capabilities/video/overview , .../video/generation , .../video/editing , .../video/extension , https://docs.grok.com/developers/rest-api-reference/inference/videos |
| 8 | `reference_audios[].voice_id` is a preset TTS voice (e.g. `eve`), case-insensitive; an unknown id returns 400 with the list of voices. Prompt tags are `<IMAGE_n>` and `<AUDIO_n>`. If `image` is set, it takes `<IMAGE_0>`. | https://docs.grok.com/developers/model-capabilities/video/reference-to-video |
| 9 | Rate-limit RPS by tier: image 6/12/25/50/100, video 10/20/39/79/158. | https://docs.grok.com/developers/rate-limits |
| 10 | 30-day default retention with no training on the data. ZDR is a team-level Console setting (team admin; stored Files and Collections must be deleted first). Under ZDR, video needs `output.upload_url`. A bad key can return 400. | https://docs.grok.com/developers/faq/security , https://docs.grok.com/developers/debugging |

### Corrected in this pass
1. **`GET /v1/api-key` field name.** The brief said `acl`; the schema field is **`acls`** (array of strings). A Swift `Codable` keyed on `acl` would fail to decode. The full field list has been added.
2. **Video `prompt` requirement.** The brief said it was required for reference-to-video. The guide says it is required only for text-to-video and optional whenever `image`, `reference_images`, `last_frame` or `keyframes` is present. The REST schema text disagrees; that conflict is now noted.
3. **`last_frame` is not in the REST schema.** It is documented only in the guide and the overview, the same as `generate_audio`. This is now annotated.
4. **`"expired"` source.** The value appears in the video **extension** guide's loops, not the generation guide. The attribution has been fixed, and a note added to accept HTTP 200 and 202 when polling video.
5. **Retry-After is documented, not UNVERIFIED.** A ramp-limit 429 carries `"code": "slow_down"` and a `retry-after` header (December 2026 release note and the rate-limits page). Also noted: the page says tiers apply to text and voice, and image/video increases go through sales.
6. **Video pricing endpoint.** The brief pointed to `GET /v1/video-generation-models` for prices; it returns **no price fields**. Also flagged: `image_price` is documented as "USD cents", but its example value (200000000) is in ticks. And the models schema's statement that "medium is the default quality" contradicts the guide's `auto` default.
7. **`deferred: true` recommendation removed.** Deferred image results are kept server-side for 24 h, are URL-only, and require `output.upload_urls` under ZDR. All three conflict with Sanctum's privacy model. Use `n` or concurrent synchronous calls instead.
8. **Deferred "done" body.** It includes `request_id` (a required field in the schema).
9. **`user` vs `safety_identifier`.** Added that `safety_identifier` is now the documented end-user field, but only for text endpoints. The image and video schemas still list `user`.

### Still UNVERIFIED after this pass
These are unchanged from section 10: the per-resolution video price table (the overview says it is on the Models page, but that page lists only flat "from" prices), the lifetimes of the ephemeral `imgen.x.ai` and `vidgen.x.ai` URLs, whether a `b64_json` response also creates a hosted copy (the Files page says the ephemeral URL is "always returned by default"), maximum body and image size for edits, whether `quality: "high"` and `resolution: "1.5k"` are accepted, and how a moderated image appears in REST.
