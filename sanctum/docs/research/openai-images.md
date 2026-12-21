# OpenAI Image Generation / Editing + Video — Research Brief for Sanctum (iOS, direct-from-device)

Researched 2026-12-21. Primary sources: developers.openai.com (current home of the API docs; platform.openai.com links redirect there).
Anything not confirmed from an OpenAI primary page is marked **UNVERIFIED**.

---

## 0. TL;DR (what changed vs. the original brief)

| Topic | Status as of 2026-12-21 | Source |
|---|---|---|
| `gpt-image-1` | **Shut down Oct 23, 2026.** Do not use. | https://developers.openai.com/api/docs/deprecations |
| `gpt-image-1.5`, `gpt-image-1-mini`, `chatgpt-image-latest` | **Shut down Dec 1, 2026.** | https://developers.openai.com/api/docs/deprecations |
| `gpt-image-2`, `gpt-image-2-2026-04-21` | Deprecated, **shutdown Feb 10, 2027** | https://developers.openai.com/api/docs/deprecations |
| `gpt-image-2.5-sunburst`, `gpt-image-2.5-flare` (+ `-2026-09-08` snapshots) | Active (still listed) | https://developers.openai.com/api/reference/resources/images/methods/generate |
| **`gpt-image-2.6-sunburst`** (detail/precise edits) and **`gpt-image-2.6-flare`** (fast) | **Latest; recommended replacements.** Images API only (not Responses, not Batch). | https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst , https://developers.openai.com/api/docs/models/gpt-image-2.6-flare |
| `dall-e-2`, `dall-e-3` | Retired May 12, 2026 | https://developers.openai.com/api/docs/deprecations |
| **Sora 2 / Videos API (`/v1/videos`)** | **Shut down Sep 24, 2026. "No one-to-one replacement."** OpenAI offers NO video generation API today. | https://developers.openai.com/api/docs/deprecations , https://developers.openai.com/api/reference/resources/videos/methods/create |
| `input_fidelity` | Only meaningful on (now-retired) `gpt-image-1.5`/`1-mini`; **omit for gpt-image-2 and later**. | https://developers.openai.com/api/reference/resources/images/methods/edit |

**Recommendation for Sanctum:** default `gpt-image-2.6-flare` for interactive generate/edit ("playground"), `gpt-image-2.6-sunburst` for "Final / Retouch" mode. Keep model IDs in a remote-config-free, user-editable list in Settings (models are churning every few months). Drop Sora entirely; route video to other providers (Grok Imagine, etc.).

---

## 1. Auth & transport (applies to every call)

- Base URL: `https://api.openai.com/v1`
- Header: `Authorization: Bearer <OPENAI_API_KEY>` (user's own key from Keychain).
  Source: curl examples at https://developers.openai.com/api/reference/resources/images/methods/generate
- Optional org/project headers (`OpenAI-Organization`, `OpenAI-Project`): **UNVERIFIED on these pages** (standard OpenAI headers, not re-checked).
- Latency: "Complex prompts may take up to 2 minutes to process." → set `URLSessionConfiguration.timeoutIntervalForRequest` ≥ 180 s, or use streaming.
  Source: https://developers.openai.com/api/docs/guides/image-generation (Limitations)
- Rate limits: per usage tier, see account limits page; not published on model page.
  Source: https://developers.openai.com/api/docs/models/gpt-image-2.6-flare
- Privacy note for a "private vault" app: Images endpoint has 30-day abuse monitoring, ZDR-eligible with limitations — **UNVERIFIED** (only seen on secondary site lowob.com; primary "your-data" guide not fetched). Guide does confirm ZDR behavior for edits (ignores `store`/`previous_request_id`, see §3.5). Surface a clear "this photo leaves your device" warning in UI.

---

## 2. Generate — `POST /v1/images/generations`

Source for all fields: https://developers.openai.com/api/reference/resources/images/methods/generate

Content-Type: `application/json`

| Field | Type / values | Notes |
|---|---|---|
| `model` | string. Current: `gpt-image-2.6-flare`, `gpt-image-2.6-sunburst`, `gpt-image-2.5-flare[-2026-09-08]`, `gpt-image-2.5-sunburst[-2026-09-08]`, `gpt-image-2` (deprecated) | "Specify a model explicitly." |
| `prompt` | string, max **32,000 chars** | required |
| `background` | `transparent` \| `opaque` \| `auto` (default) | `transparent` requires `output_format` `png` or `webp` |
| `complexity` | `low` \| `medium` \| `high` | Planning effort, independent of quality. Omitted → both 2.6 models use `high`. No separate fee. (guide) |
| `quality` | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `auto` (default) | `xhigh`/`max` only on 2.5/2.6 Sunburst & Flare |
| `size` | `auto` (default), `1024x1024`, `1536x1024`, `1024x1536`, or custom `WIDTHxHEIGHT` | see constraints below |
| `n` | 1–10 (default 1) | |
| `output_format` | `png` (default) \| `webp` \| `jpeg` \| `gif` \| `svg` | jpeg is faster than png (guide). gif/svg need preview/project access |
| `output_compression` | 0–100 (default 100) | webp/jpeg only |
| `moderation` | `low` \| `auto` (default) | |
| `stream` | bool (default false) | SSE, see §2.3 |
| `partial_images` | 0–3 (default 0) | streaming only |
| `frame_count` | 2–16 (default 9) | `output_format=gif` only; no streaming/mask/compression |
| `frame_duration_ms` | ≥ 20 (default 200) | gif only |
| `svg` | `{ model, reasoning: { effort } }` | svg only, n=1, no streaming |
| `safety_identifier` | string ≤128 | hash of a stable user id; replaces deprecated `user` |
| `response_format`, `style` | legacy | **Unsupported for GPT image models** — always base64 |

### 2.1 Size constraints (2.5 / 2.6)
Source: https://developers.openai.com/api/docs/guides/image-generation (Size and quality options)
- Width & height multiples of **16**; aspect ratio between **1:3 and 3:1**; max edge **3840 px**.
- Total pixels **655,360 – 8,294,400** (≈ 4K). For 2.5, > `2560x1440` is experimental.
- Recommended: `1024x1024`, `1536x1024`, `1024x1536`. Useful iPhone-ish presets: `1536x864` (16:9 example from docs), `1088x1920`-style portrait (must satisfy /16 rule; e.g. `1152x2048`, `2160x3840`).
  - Note: `1024x1024` = 1,048,576 px (ok); `1024x576` would be 589,824 px → below the 655,360 minimum, so tiny custom sizes are rejected.

### 2.2 Response shape (non-streaming)
```json
{
  "created": 1713833628,
  "background": "opaque",
  "data": [ { "b64_json": "<base64 image bytes>" } ],
  "model": "gpt-image-2.6-flare",
  "output_format": "png",
  "quality": "medium",
  "size": "1024x1024",
  "usage": {
    "input_tokens": 50, "output_tokens": 50, "total_tokens": 100,
    "input_tokens_details": { "text_tokens": 10, "image_tokens": 40 },
    "output_tokens_details": { "image_tokens": 0, "text_tokens": 0 }
  }
}
```
- Image bytes = `Data(base64Encoded: data[i].b64_json)`. **No URL is returned** for GPT image models (`url` unsupported). `revised_prompt` not returned by GPT image models.
- `usage` is the source of truth for cost → store per-asset cost in local metadata.
Source: https://developers.openai.com/api/reference/resources/images/methods/generate

### 2.3 Streaming (SSE)
Set `"stream": true` (+ optional `"partial_images": 1..3`). Events:
```
event: image_generation.partial_image
data: {"type":"image_generation.partial_image","b64_json":"...","partial_image_index":0}

event: image_generation.completed
data: {"type":"image_generation.completed","b64_json":"...","usage":{...}}
```
The final image may arrive before all partials. Partial images add tokens (≈100 each — **UNVERIFIED**, secondary source leanopstech.com). Great UX for a "developing photo" reveal.
Source: https://developers.openai.com/api/reference/resources/images/methods/generate

### 2.4 Minimal curl
```bash
curl https://api.openai.com/v1/images/generations \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $OPENAI_API_KEY" \
  -d '{"model":"gpt-image-2.6-flare","prompt":"A cute baby sea otter","n":1,"size":"1024x1024"}'
```

---

## 3. Edit — `POST /v1/images/edits`

Source for all fields: https://developers.openai.com/api/reference/resources/images/methods/edit

Two accepted encodings:
1. **multipart/form-data** (SDKs + curl examples): fields `model`, `prompt`, `image` (single) or `image[]` (repeated, up to 16), `mask` (file), `markup` (file), `quality`, `size`, `stream`, etc.
2. **application/json**: `images: [{ "image_url": "<https URL or data:image/png;base64,...>" } | { "file_id": "file-..." }]`, `mask: { image_url | file_id }`, `markup: { image_url | file_id }`.
   - `image_url` max length **20,971,520 chars** (≈15 MB binary as base64 data URL).

For an iOS app with no backend, **JSON + base64 data URLs** is simplest (no Files API upload, no public URL); use multipart for large originals.

| Field | Notes |
|---|---|
| `images` / `image[]` | 1–16 inputs. First image is the edit target; others are references. |
| `prompt` | 1–32,000 chars, required |
| `model` | default `gpt-image-2.6-sunburst` |
| `mask` | applies to first image. Must be **same format and size** as the image, **< 50 MB**, and **contain an alpha channel** (transparent = area to change). "Masking with GPT Image is entirely prompt-based… may not follow its exact shape with complete precision." (guide) |
| `markup` | NEW (2.5/2.6): transparent PNG overlay (circles/arrows drawn by the user) matching the first image's dimensions; **cannot combine with `mask`**. First image and markup each ≤ **16,777,216 px**; markup file ≤ 50 MB. No extra fee. Perfect for a "draw on photo + describe change" touch-up tool. (guide) |
| `input_fidelity` | `high`/`low`; only on gpt-image-1.5 (high/low) and 1-mini (low). **"For `gpt-image-2`, omit this parameter."** gpt-image-2+ always processes inputs at high fidelity (higher input-token cost). |
| `background`, `quality`, `size`, `n` (1–10), `output_format`, `output_compression`, `moderation`, `stream`, `partial_images`, `complexity`, `frame_count`, `frame_duration_ms`, `svg`, `safety_identifier` | same semantics as generate. `size` enum here: `auto`/`1024x1024`/`1536x1024`/`1024x1536` or custom string. |

Response: identical `ImagesResponse` (`data[].b64_json`, `usage`, ...). Streaming events are `image_edit.partial_image` / `image_edit.completed`.

### 3.1 Multipart curl (from docs)
```bash
curl -X POST https://api.openai.com/v1/images/edits \
  -H "Authorization: Bearer $OPENAI_API_KEY" \
  -F "model=gpt-image-2.6-flare" \
  -F "image[]=@body-lotion.png" -F "image[]=@bath-bomb.png" \
  -F 'prompt=Create a lovely gift basket with these four items in it'
```
### 3.2 Markup curl (from guide)
```bash
curl https://api.openai.com/v1/images/edits \
  -H "Authorization: Bearer $OPENAI_API_KEY" \
  -F model=gpt-image-2.6-flare -F quality=medium \
  -F 'image=@kitchen.webp;type=image/webp' \
  -F 'markup=@overlay.png;type=image/png' \
  -F 'prompt=Recolor the vase inside the red circle to cobalt blue. Keep everything else unchanged. Remove the red circle.'
```
Source: https://developers.openai.com/api/docs/guides/image-generation
### 3.3 JSON with mask (from reference)
```json
{ "images":[{"file_id":"file-abc123"}], "mask":{"file_id":"file-mask123"},
  "prompt":"Replace the background with a snowy mountain scene",
  "model":"gpt-image-2.6-flare", "output_format":"png" }
```
### 3.4 Input formats
- Docs examples use PNG and WebP; edit-state section allows PNG/JPEG/WebP outputs. Accepted **input** formats list (and whether HEIC is accepted): **UNVERIFIED** → always transcode HEIC → JPEG/PNG on device before upload (and strip EXIF/GPS for privacy).
### 3.5 Stable multi-turn edits (new)
- `"store": true` on an edit saves it; follow-ups reference it via `previous_request_id` (field name seen in guide text; full schema **UNVERIFIED** — not in the reference page fetched).
- Under ZDR: API ignores `store`/`previous_request_id`; instead send latest image + its `encrypted_edit_state` each turn. Requirements: `n=1`, PNG/JPEG/WebP, no streaming/partials, no mask/markup, same org/project/region.
Source: https://developers.openai.com/api/docs/guides/image-generation (Stable multi-turn edits)
- For Sanctum (privacy-first): simplest is stateless — send the current local image each turn; don't use `store`.

---

## 4. Pricing (tokens, not per-image)

Primary: https://developers.openai.com/api/docs/models/gpt-image-2.6-flare and https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst

| Meter (2.6 Sunburst & Flare, identical; 2.5 same rates) | USD / 1M tokens |
|---|---|
| Text input | $5.00 (cached $1.25) |
| Image input | $8.00 (cached $2.00) |
| Image output | $30.00 |

- Guide: "Equal token rates don't mean equal cost per image… Use the response's `usage`." Complexity has no separate fee; markup no extra fee.
- Batch: 2.6 model pages list Batch **Not supported**.
- Approximate per-image output cost at 1024x1024 for 2.6 (measured by third parties, **UNVERIFIED**, from leanopstech.com / blog.laozhang.ai): low ≈ $0.025 (≈824 tok), medium ≈ $0.043 (≈1,449), high ≈ $0.053 (≈1,756), xhigh ≈ $0.094 (≈3,122), max ≈ $0.21 (≈7,024). 1536x1024 low ≈ $0.020. Omitting `quality` can let Flare pick a costly level → **always send explicit `quality`** and show an estimate before running.
- Edits additionally bill image input tokens ($8/M); gpt-image-2+ always uses high fidelity for inputs.

---

## 5. Responses API image tool (brief)

Source: https://developers.openai.com/api/docs/guides/tools-image-generation
- `POST /v1/responses` with a mainline model (examples use `gpt-6.2-astra` / `gpt-6.3-astra`) and `tools: [{ "type": "image_generation", "model": "gpt-image-2.5-sunburst", "quality": ..., "size": ..., "background": ..., "partial_images": 2, "action": "auto|generate|edit", "input_image_mask": { "file_id": ... } }]`.
- Output: `response.output[]` item with `type: "image_generation_call"`, `.result` = base64 image. Force with `tool_choice: {"type":"image_generation"}`. Multi-turn: pass prior `{ "type":"image_generation_call", "id": ... }` or `previous_response_id`.
- Streaming event: `response.image_generation_call.partial_image` with `partial_image_b64`, `partial_image_index`.
- **2.6 models are NOT supported on `/v1/responses`** (model page) — tool supports 2.5 Sunburst/Flare and gpt-image-2. Also bills the mainline model's tokens. Useful only for a conversational "prompt assistant" mode; Sanctum should use the Images API directly.

---

## 6. Video — Sora 2 / `/v1/videos` (HISTORICAL — DO NOT BUILD)

**The Sora 2 models and Videos API were shut down on September 24, 2026; no one-to-one replacement.** The Sora app/web was discontinued April 26, 2026.
Sources: https://developers.openai.com/api/docs/deprecations , https://developers.openai.com/api/reference/resources/videos/methods/create , https://help.openai.com/en/articles/20001152-what-to-know-about-the-sora-discontinuation

Former shape (for reference only — useful as a template for other async video providers):
- `POST /v1/videos` (JSON or multipart): `prompt` (≤32k), `model` (`sora-2`|`sora-2-pro`|snapshots), `seconds` (`"4"`|`"8"`|`"12"`; guide later mentions 16/20), `size` (`720x1280`,`1280x720`,`1024x1792`,`1792x1024`; pro also 1080p), `input_reference` `{image_url|file_id}`.
- Returns Video object `{ id: "video_...", object:"video", status: queued|in_progress|completed|failed, progress, seconds, size, model, created_at, completed_at, expires_at, error }`.
- Poll `GET /v1/videos/{id}` every 10–20 s with backoff (or webhooks); then `GET /v1/videos/{id}/content?variant=video|thumbnail|spritesheet` streams MP4 bytes.
- Former pricing: sora-2 $0.10/s (720p); sora-2-pro $0.30/s (720p), $0.50/s (1024x1792), $0.70/s (1080p). Source: https://developers.openai.com/api/docs/models/sora-2-pro
- Any future OpenAI video API: **UNVERIFIED / none found** as of 2026-12-21.

---

## 7. Implementation notes for Sanctum (Swift)

1. `OpenAIImageProvider` conforming to a generic `ImageProvider` protocol: `generate(prompt:size:quality:background:format:n:)`, `edit(images:[Data], mask:Data?, markup:Data?, prompt:...)`, both returning `[Data]` + `usage`.
2. Decode `b64_json` off the main thread; write directly into the encrypted vault store (never to the shared Photos library unless user exports).
3. Use JSON + `data:image/png;base64,` for inputs ≤ ~15 MB; otherwise multipart (`image[]`). Downscale originals so long edge ≤ 3840 and pixels ≤ 16,777,216 (markup limit) before upload.
4. Mask/markup canvas (PencilKit): export mask as RGBA PNG at the **exact pixel size** of the source with alpha=0 in the edit region; export markup as transparent PNG overlay same size. Never send both.
5. Use SSE streaming (`URLSession.bytes(for:)`, parse `event:`/`data:` lines) for progressive reveal; fall back to non-streaming for gif/svg.
6. Validate custom sizes client-side (/16, 1:3–3:1, 655,360–8,294,400 px).
7. Always send explicit `quality` + `model`; show cost estimate; record `usage` per job.
8. Send `safety_identifier` = SHA-256 of a random per-install UUID (no personal info).
9. Error handling: moderation rejections and 4xx return OpenAI error JSON — exact error codes for image moderation **UNVERIFIED**; surface message text.
10. Hide/disable any model whose shutdown date has passed (gpt-image-2 after 2027-02-10).
