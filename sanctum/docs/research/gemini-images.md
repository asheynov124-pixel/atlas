# Google Gemini API: image generation and editing, Imagen, video (research brief for Sanctum)

Researched 2026-12-21. Sources are the official Gemini API docs. Note that the
`ai.google.dev/gemini-api/docs/*` URLs now return **301 redirects to
`aistudio.google.com/docs/*`** (checked: `ai.google.dev/gemini-api/docs/image-generation`
-> `aistudio.google.com/docs/image-generation`). Every page also comes as Markdown
(`<page>.md`). The `generateContent` version of a page is at `<page>.md?generate-content=true`.
Index: https://aistudio.google.com/llms.txt

Anything marked **UNVERIFIED** comes from memory or inference and is not stated
in a primary source fetched today.

---

## 0. TL;DR: what changed vs. the brief's assumptions

| Brief assumed | Reality on 2026-12-21 | Source |
|---|---|---|
| `gemini-2.5-flash-image` / "Nano Banana Pro" preview ids | Current family: `gemini-nano-banana-3` (newest, released Dec 8 2026), `gemini-nano-banana-2.1`, `gemini-3.1-flash-image`, `gemini-3.1-flash-lite-image`, `gemini-3-pro-image` (GA, no `-preview`), `gemini-2.5-flash-image` (deprecated, shut down **Mar 15 2027**). `gemini-3-pro-image-preview` and `gemini-3.1-flash-image-preview` were **shut down Jun 25 2026**. | https://aistudio.google.com/docs/deprecations.md |
| Imagen 4 `:predict` | **Shut down Aug 17 2026** (`imagen-4.0-generate-001`, `-ultra-`, `-fast-`). Replacement: `gemini-nano-banana-3`. | https://aistudio.google.com/docs/imagen , https://aistudio.google.com/docs/models/imagen.md |
| Veo `predictLongRunning` + operation polling | **Veo is shut down in the Gemini API**: `veo-3.1-*-preview` on **Oct 22 2026**, `veo-3.0-*-001` and `veo-2.0-generate-001` on Jun 30 2026. Replacement: **Gemini Omni Flash** (`gemini-omni-1.2-flash`) on the **Interactions API**. | https://aistudio.google.com/docs/video , https://aistudio.google.com/docs/models/veo-3.1-generate-preview.md , https://aistudio.google.com/docs/deprecations.md |
| `generateContent` is the API | It still works ("legacy... remains fully supported"). The **Interactions API** (`POST /v1beta/interactions`) has been GA since June 2026 and is the recommended interface. New capabilities launch there first. | https://aistudio.google.com/docs/interactions |

**Recommendation for Sanctum (direct-from-iPhone, user's key in Keychain):**
- **Images:** use `generateContent` on **`v1beta`**:
  `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`.
  It is stateless, so nothing is stored server-side as an "Interaction" object. Several Nano Banana 3
  features need `v1beta`: transparency, upscale, SVG layering, hard masks and 8K.
- **Video:** `gemini-omni-1.2-flash` is reached only through the **Interactions API**.
  Send `"store": false` for privacy. The trade-off is that it disables `previous_interaction_id`
  editing, `background`, and `delivery: "uri"` (sections 4 and 5).
- **Default image model:** `gemini-nano-banana-3`. Use `gemini-3.1-flash-lite-image` for a cheap,
  fast "quick" mode (1K only).

---

## 1. Auth, hosts and versions

- Host: `https://generativelanguage.googleapis.com`
- Auth header: `x-goog-api-key: <KEY>`. The Omni examples also use the `?key=` query parameter.
  (https://aistudio.google.com/docs/image-generation.md?generate-content=true ,
  https://aistudio.google.com/docs/omni.md)
- `Content-Type: application/json`
- Interactions examples send `Api-Revision: 2026-05-20`. Some examples omit it. What the header does
  is **UNVERIFIED** (the API-versions page does not explain it). Send `Api-Revision: 2026-05-20` on
  Interactions calls. (https://aistudio.google.com/docs/image-generation.md ,
  https://aistudio.google.com/docs/background-execution.md)
- `v1` is stable. `v1beta` carries early features. **SDKs default to `v1` since Nov 2026.**
  The image guide mixes `v1` and `v1beta` URLs. Features documented as **`v1beta`-only**:
  `imageConfig.background`, `imageConfig.task` (UPSCALE / SVG_LAYERING), `Part.imageMetadata`
  (hard masks), and `imageSize: "8K"`.
  (https://aistudio.google.com/docs/api-versions.md ,
  https://aistudio.google.com/docs/image-generation.md?generate-content=true)
- **API keys:** since May 28 2026, new AI Studio keys are "authorization keys" bound to a service
  account. **Unrestricted standard keys are rejected.** A new auth key can return `401
  UNAUTHENTICATED` for up to about 1 minute after creation, so handle that in onboarding with
  "wait and retry". (https://aistudio.google.com/docs/api-key.md)
- Google's guidance says "Never expose keys client-side in production... run a backend proxy"
  (https://aistudio.google.com/docs/api-key.md). For Sanctum this is acceptable because each user
  brings their own key. The key is never shipped in the binary and is stored in Keychain. Show a
  short explainer in onboarding.
- **There is no free tier for image or video models.** Every Nano Banana and Omni model lists
  "Free Tier: Not available". The user needs a billing-enabled (paid) project. On the paid tier,
  "Used to improve our products: No". (https://aistudio.google.com/docs/pricing.md)

---

## 2. Image models (Nano Banana family)

Source: https://aistudio.google.com/docs/image-generation.md?generate-content=true (model
selection, features, limits), model cards at `https://aistudio.google.com/docs/models/<id>.md`,
and https://aistudio.google.com/docs/pricing.md.

| Model id | Marketing name | In/out token limit | Sizes | Thinking levels (default) | Search grounding | Status |
|---|---|---|---|---|---|---|
| `gemini-nano-banana-3` | Nano Banana 3 | 131,072 / 65,536 | 1K (default), 2K, 4K, 8K | minimal / medium / high (medium) | Web + Image search | Released Dec 8 2026, no shutdown announced |
| `gemini-nano-banana-2.1` | Nano Banana 2.1 | 131,072 / 32,768 | 1K, 2K, 4K | minimal / medium / high (medium) | Web + Image search | Released Oct 6 2026 |
| `gemini-3.1-flash-image` | Nano Banana 2 | 131,072 / 32,768 | 512, 1K, 2K, 4K | minimal / high (minimal) | Web + Image search | Released May 28 2026 (previous generation) |
| `gemini-3.1-flash-lite-image` | Nano Banana 2 Lite | 65,536 / 4,096 | **1K only** | minimal / high (minimal) | not supported | Released Jun 30 2026. Sub-2 s latency. Not optimized for multi-reference or multi-turn editing. SynthID + C2PA. |
| `gemini-3-pro-image` | Nano Banana Pro | 65,536 / 32,768 | 1K, 2K, 4K | thinking supported (levels not tabled) | Web search | Released May 28 2026 (GA). "Premium" choice for text-heavy and brand work. |
| `gemini-2.5-flash-image` | Nano Banana (legacy) | 65,536 / 32,768 | ~1K fixed per aspect ratio | not supported | not supported | **Deprecated, shutdown Mar 15 2027** -> `gemini-3.1-flash-lite-image` |

Inputs: Nano Banana 3 accepts **text + image + video**. Nano Banana 2.1, 3.1 Flash and 3.1 Flash Lite
accept **text + image + video + PDF** (corrected in verification: PDF is listed on all three model cards,
not only Flash Lite). Pro and 2.5 accept image + text. No model accepts audio input.

All outputs carry a **SynthID** watermark.

### Feature matrix (Nano Banana 3 only, all `v1beta`)
Source: https://aistudio.google.com/docs/image-generation.md?generate-content=true , https://aistudio.google.com/docs/models/gemini-nano-banana-3.md
- **Native alpha transparency:** `imageConfig.background`: `AUTO` (default) | `TRANSPARENT` | `OPAQUE`.
  `TRANSPARENT` with `image/jpeg` returns 400.
- **Layer decomposition:** 3 to 6 full-canvas PNG layers, selected by prompt.
- **Object segmentation:** transparent cutouts of one or more objects.
- **Dense perception:** instance masks, metric depth, surface normals.
- **Direct upsampling:** `imageConfig.task: "UPSCALE"` to 2K, 4K or 8K. Details in section 3.6.
- **Layered SVG:** `imageConfig.task: "SVG_LAYERING"` returns `image/svg+xml` plus a PNG preview.
- **Hard-mask editing:** `imageMetadata.referenceType: "BASE_IMAGE"` / `"MASK"`. Details in section 3.7.
- **New aspect ratios** 1:4, 4:1, 1:8, 8:1 (also on 2.1 and 3.1 Flash).

Sanctum ideas: subject cutout as a sticker or "lift subject", object erase via a painted hard mask,
an "Enhance to 4K" button via UPSCALE, and a depth map for a portrait-blur effect.

### Reference-image limits (max 14 total)
| Nano Banana 3, 2.1, 3.1 Flash | Gemini 3 Pro Image |
|---|---|
| up to 10 high-fidelity object images | up to 6 object images |
| up to 4 character images | up to 5 character images |
| n/a | up to 3 style references |

`gemini-2.5-flash-image` "works best with up to 3 images".
(https://aistudio.google.com/docs/image-generation.md?generate-content=true , #use-14-images and #limitations)

---

## 3. `generateContent` REST (recommended for images)

### 3.1 Text-to-image
```
POST https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent
x-goog-api-key: $KEY
Content-Type: application/json

{
  "contents": [{ "role": "user", "parts": [ { "text": "A misty alpine lake at dawn, 35mm film look" } ] }],
  "generationConfig": {
    "responseModalities": ["TEXT", "IMAGE"],
    "imageConfig": { "aspectRatio": "16:9", "imageSize": "2K" },
    "thinkingConfig": { "thinkingLevel": "MEDIUM" }
  }
}
```
- `responseModalities` defaults to text + image. Use `["IMAGE"]` to get images only.
- `imageConfig.aspectRatio`: `1:1, 1:4, 4:1, 1:8, 8:1, 2:3, 3:2, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9, 21:9`.
  If omitted, the output matches the input image or defaults to 1:1.
- `imageConfig.imageSize`: `512` (3.1 Flash only, no `K`; the guide says it is *not* supported on
  Nano Banana 3 or 2.1), `1K` (default), `2K`, `4K`, and `8K` (Nano Banana 3, `v1beta` only; the
  API reference's ImageConfig enum lists only `512`/`1K`/`2K`/`4K`, so 8K is guide-only). The `K` must
  be **uppercase**; `1k` is rejected.
- **Do not send `maxOutputTokens`** to image models. It is unsupported and can cause failed or
  incomplete responses.
- `thinkingConfig.thinkingLevel` and `includeThoughts: true` are optional. The API reference enum is
  `MINIMAL | LOW | MEDIUM | HIGH | XHIGH`, but image model cards list only `minimal`/`medium`/`high`
  (NB3, NB2.1) or `minimal`/`high` (3.1 Flash, 3.1 Flash Lite). Send only the levels the card lists;
  what other values do on image models is **UNVERIFIED**. Thinking is always on for
  Gemini 3 image models and cannot be disabled; `MINIMAL` gives the lowest latency. Thinking tokens
  are billed whether or not `includeThoughts` is set.
- Output MIME: Nano Banana 3 **defaults to `image/jpeg`** for opaque output when the MIME type is
  unset, and to PNG when the output is transparent. The API reference also lists
  `generationConfig.responseFormat.image.mimeType` (`IMAGE_JPEG` | `IMAGE_PNG`) and `delivery`
  (`INLINE` | `URI`). The API reference places `responseFormat` inside `generationConfig`
  (alongside `imageConfig`), so the reference-backed shape is
  `"generationConfig": {"responseFormat": {"image": {"mimeType": "IMAGE_PNG"}}}`. The guide itself only
  demonstrates PNG forcing on the Interactions API, so this shape is reference-backed but not shown in
  a working example: treat it as **UNVERIFIED in practice** and test it. Check `inlineData.mimeType` on every
  response before writing the file extension.

Sources: https://aistudio.google.com/docs/image-generation.md?generate-content=true (#aspect-ratios-and-image-size, #generate-4k-images, #thinking-process, #output-types, #limitations) and https://aistudio.google.com/api-reference/generate-content.md (ImageConfig and ResponseFormatConfig).

### 3.2 Image editing (text + image in, base64 `inline_data`)
```json
{
  "contents": [{
    "role": "user",
    "parts": [
      { "text": "Remove the person in the background and warm the color grade" },
      { "inline_data": { "mime_type": "image/jpeg", "data": "<BASE64>" } }
    ]
  }],
  "generationConfig": { "responseModalities": ["TEXT", "IMAGE"] }
}
```
Both snake_case (`inline_data` / `mime_type`) and camelCase (`inlineData` / `mimeType`) appear in
the official REST examples. Responses use camelCase.

Input MIME types: `image/png`, `image/jpeg`, `image/webp`, `image/heic`, `image/heif`. HEIC from
PhotoKit can be sent as-is.
(https://aistudio.google.com/docs/image-understanding.md#supported-formats)

Request size: the inline total is limited to **20 MB** according to the image-understanding page
(https://aistudio.google.com/docs/image-understanding.md#inline-image). The Files API page says to
use Files for requests over **100 MB** (https://aistudio.google.com/docs/files.md). These two pages
conflict. Plan on downscaling to about 4 MP or 2048 px long edge before sending, which keeps
requests comfortably under 20 MB, and use the Files API for anything larger.

### 3.3 Multi-turn editing (stateless chat)
Send the full history and include the model's previous image part:
```json
{
  "contents": [
    { "role": "user",  "parts": [{ "text": "Create a vibrant infographic..." }] },
    { "role": "model", "parts": [{ "inline_data": { "mime_type": "image/png", "data": "<PREVIOUS_IMAGE_DATA>" } }] },
    { "role": "user",  "parts": [{ "text": "Update this infographic to be in Spanish. Do not change any other elements." }] }
  ],
  "tools": [{ "google_search": {} }],
  "generationConfig": { "responseModalities": ["TEXT","IMAGE"], "imageConfig": { "aspectRatio": "16:9", "imageSize": "2K" } }
}
```
**Thought signatures (required when you replay history yourself):** every non-thought image part
in a response carries `thoughtSignature`. So does the first text part after the thoughts. "If you
receive a thought signature... pass it back exactly as received... Failure to circulate thought
signatures may cause the response to fail." Thought parts (`"thought": true`) have no signature.
In Swift, keep each model `Part` verbatim (including `thoughtSignature`) in the stored edit
history, drop parts marked `thought: true`, and resend the rest.
(https://aistudio.google.com/docs/image-generation.md?generate-content=true#thought-signatures)

### 3.4 Response parsing
```json
{
  "candidates": [{
    "content": { "role": "model", "parts": [
      { "inlineData": { "mimeType": "image/png", "data": "<b64>" }, "thought": true },
      { "text": "Here is your image...", "thoughtSignature": "<sig>" },
      { "inlineData": { "mimeType": "image/jpeg", "data": "<b64>" }, "thoughtSignature": "<sig>" }
    ]},
    "finishReason": "STOP"
  }],
  "promptFeedback": { "blockReason": "..." }
}
```
Official jq used throughout the guide:
`.candidates[0].content.parts[] | select((.thought // false | not) and .inlineData) | .inlineData`
Use **non-thought** parts only. Up to 2 interim "thought images" may come back. They are not
charged as output, and the last one matches the final image.

Block and error signals (https://aistudio.google.com/api-reference/generate-content.md):
- `promptFeedback.blockReason`: `SAFETY`, `OTHER`, `BLOCKLIST`, `PROHIBITED_CONTENT`, `IMAGE_SAFETY`.
- `finishReason` (image-specific): `IMAGE_SAFETY`, `IMAGE_PROHIBITED_CONTENT`, `IMAGE_OTHER`,
  `NO_IMAGE` ("expected to generate an image, but none was generated"), `IMAGE_RECITATION`.

Map each of these to a friendly UI message. The model "won't always follow the exact number of
image outputs" requested, so loop over parts and do not assume one image.

### 3.5 Grounding
Add `"tools": [{"google_search": {}}]`. Grounding with real-world images of people from web search
is not supported on NB3, 2.1 or 3.1 Flash. Pricing: 5,000 free searches per month (shared across
Gemini 3+), then $14 per 1,000, with a daily cap of 1,500.
(https://aistudio.google.com/docs/image-generation.md?generate-content=true#limitations , https://aistudio.google.com/docs/pricing.md)

### 3.6 Direct upsampling ("Enhance"), Nano Banana 3, `v1beta`
```json
{ "contents": [{ "parts": [ { "inlineData": { "mimeType": "image/jpeg", "data": "<b64>" } } ] }],
  "generationConfig": { "responseModalities": ["IMAGE"], "imageConfig": { "task": "UPSCALE", "imageSize": "4K" } } }
```
Rules:
- Send **images only**, 1 to 14 of them. Including text returns 400.
- **Do not set `aspectRatio`**; doing so returns 400.
- Each side must be 16 to 16,384 px, with at most 8192x8192 total pixels and an aspect ratio between 1:8 and 8:1.
- 8K needs at least a 2K-tier input, so for small images go 2K first and then 8K.
- Tools are not supported, and `thinkingLevel` is ignored.
- Use a timeout of **300 s or more** for 4K and 8K.
- If `imageSize` is omitted with `task: "UPSCALE"`, the API defaults to `"2K"` (not the usual `1K`).
- `"4K"` scales 4x for inputs up to 2,048 32x32 patches (512x512 -> 2048x2048) and 2x above that.

Billing: 1,120 input tokens per image. Output is billed at the actual decoded output tier, capped at
the requested tier (for example a 512x512 input with `"4K"` comes out 2048x2048 and bills at 2K).

(https://aistudio.google.com/docs/image-generation.md?generate-content=true#direct-upsampling-rules)

### 3.7 Hard-mask inpainting, Nano Banana 3, `v1beta`
```json
{ "contents": [{ "parts": [
   { "inlineData": { "mimeType": "image/png", "data": "<base>" }, "imageMetadata": { "referenceType": "BASE_IMAGE" } },
   { "inlineData": { "mimeType": "image/png", "data": "<mask>" }, "imageMetadata": { "referenceType": "MASK" } },
   { "text": "Replace the masked mug with a terracotta mug..." } ] }],
  "generationConfig": { "responseModalities": ["TEXT","IMAGE"], "thinkingConfig": {"thinkingLevel":"MEDIUM"}, "imageConfig": {"imageSize":"2K"} } }
```
Mask rules:
- The mask must be a PNG; JPEG returns 400.
- It must exactly match the **EXIF-oriented** size of the base image, so apply EXIF orientation
  before drawing the mask. This matters for iPhone JPEG and HEIC.
- White (> 127) means editable. At least one white pixel is required.
- The base image must be between 512x512 and the 2K budget, with an aspect ratio of at most 8:1.

(https://aistudio.google.com/docs/image-generation.md?generate-content=true#hard-mask-editing)

### 3.8 Transparency (sticker or cutout), Nano Banana 3, `v1beta`
`"imageConfig": { "background": "TRANSPARENT", "imageSize": "2K" }` returns a PNG with an alpha channel.
(https://aistudio.google.com/docs/image-generation.md?generate-content=true#native-alpha-transparency)

### 3.9 Timeouts and latency
- 4K and 8K output, `HIGH` thinking, and layer decompositions "can take several minutes", so use a
  client timeout of **300 s or more**. Set `URLSessionConfiguration.timeoutIntervalForRequest`
  accordingly. Image calls are synchronous; there is no polling for `generateContent`.
- Flash Lite targets under 2 s.

(https://aistudio.google.com/docs/image-generation.md?generate-content=true#limitations)

---

## 4. Interactions API equivalent (images): for reference, or if you later want stateful edits

```
POST https://generativelanguage.googleapis.com/v1beta/interactions
x-goog-api-key: $KEY
Content-Type: application/json
Api-Revision: 2026-05-20

{
  "model": "gemini-nano-banana-3",
  "input": [
    { "type": "text",  "text": "Make it golden hour" },
    { "type": "image", "mime_type": "image/jpeg", "data": "<BASE64>" }
  ],
  "response_format": { "type": "image", "aspect_ratio": "16:9", "image_size": "2K", "mime_type": "image/png" },
  "generation_config": { "thinking_level": "medium" },
  "store": false
}
```
- `response_format` can be an array, e.g. `[{"type":"text"},{"type":"image"}]`, to get both modalities.
- Transparency: `response_format.background`: `"auto"` | `"transparent"` | `"opaque"`.
- Upscale and SVG: `generation_config.image_config.task`: `"upscale"` | `"svg_layering"`.
- Response: `.steps[] | select(.type=="model_output") | .content[] | select(.type=="image") | .data`
  (base64). `output_image` and `output_text` are **SDK-only** convenience fields and are not present
  in raw REST responses.
- Multi-turn: `previous_interaction_id` (requires `store: true`). `tools`, `system_instruction` and
  `generation_config` must be re-sent on every turn.

**Privacy (important for a vault app):** Interactions are **stored by default** (`store=true`),
for 55 days on the paid tier (configurable to 7, 14, 28 or 55 days in AI Studio) and 1 day on the
free tier. They are visible in AI Studio Logs and can be deleted with
`DELETE /v1beta/interactions/{id}`. `store=false` disables `previous_interaction_id`,
`background=true`, and service-hosted `delivery:"uri"`.
(https://aistudio.google.com/docs/interactions , https://aistudio.google.com/docs/background-execution.md)

Retention and logging for plain `generateContent` calls (for example abuse monitoring) is
**UNVERIFIED**; see https://aistudio.google.com/docs/terms. Batch requests are **not** supported
on Interactions; use the Batch API with `generateContent`.

Sources: https://aistudio.google.com/docs/image-generation.md , https://aistudio.google.com/docs/interactions

---

## 5. Video: Gemini Omni Flash (replaces Veo)

Model: `gemini-omni-1.2-flash` (GA, released Nov 5 2026). `gemini-omni-1.1-flash` is deprecated
and routes to 1.2. **Interactions API only.**
(https://aistudio.google.com/docs/omni.md , https://aistudio.google.com/docs/models/gemini-omni-flash.md)

### 5.1 Request
```
POST https://generativelanguage.googleapis.com/v1beta/interactions
x-goog-api-key: $KEY
Content-Type: application/json

{
  "model": "gemini-omni-1.2-flash",
  "input": [
    { "type": "image", "mime_type": "image/jpeg", "data": "<BASE64>" },
    { "type": "text",  "text": "Slow dolly-in, gentle wind in her hair, warm sunset light" }
  ],
  "response_format": { "type": "video", "aspect_ratio": "9:16", "resolution": "720p", "duration": "8s" },
  "store": false
}
```
- `aspect_ratio`: `"16:9"` (default) or `"9:16"`. The Omni code samples annotate these as the only
  supported values ("Supported values: \"9:16\", \"16:9\""), so do not offer 1:1 or other ratios.
- `response_format` must include `"type": "video"` (every REST sample does).
- `resolution`: `360p` | `720p` (default) | `1080p` (upscaled) | `4k` (upscaled). Output is 24 fps
  with native audio.
- `duration`: whole seconds `"3s"`–`"15s"`, default 10 s. Over 15 s returns invalid-argument.
- **First and last frame:** two images plus a prompt. Duration must be 3–10 s.
- **Subject references:** up to 6 images, at most 3 per character and 2 characters.
- **Reference videos:** up to 3 videos of at most 3 s each for 3–10 s outputs, or 1 video for 11–15 s outputs.
- **Edit your own video:** the input video must be 15 s or less. Upload it with the Files API (`{"type":"video","uri": ...}`)
  or send it inline as base64. Editing and extending *uploaded* videos is **not available in the
  EEA, Switzerland or the UK**.
- **Extension:** adds 3–10 s per turn, up to 30 s total, and uses the last 10 s as context.
- **Task fallback:** `generation_config.video_config.task`: `text_to_video` | `image_to_video` |
  `reference_to_video` | `edit` | `extend`. Use it only if the prompt alone does not select the mode.
- Not supported: system instructions, temperature, top_p, negative prompts (put negatives in the
  prompt), audio inputs, YouTube sources, and multiple videos in one prompt. Uploading or editing
  images of "certain recognizable people" is not supported, and images of minors cannot be
  uploaded or edited in the EEA, Switzerland or the UK.

### 5.2 Response (synchronous examples; base64 inline)
```json
{
  "steps": [
    { "type": "user_input", "content": [ ... ] },
    { "type": "thought", "content": [ ... ] },
    { "type": "model_output", "content": [ { "type": "video", "mime_type": "video/mp4", "data": "<BASE64 MP4>" } ] }
  ],
  "id": "v1_...", "status": "completed", "model": "gemini-omni-1.2-flash", "object": "interaction"
}
```
`interaction.output_video` is SDK-only. With REST, read `steps`.

### 5.3 Large outputs: URI delivery and polling
Use `"response_format": {"type":"video","delivery":"uri"}` for videos over 4 MB. This "requires
`store=true`". The response contains `.../v1beta/files/<id>:download?alt=media`. Then:
1. Poll `GET https://generativelanguage.googleapis.com/v1beta/files/{FILE_ID}` until `.state == "ACTIVE"` (or `FAILED`).
   The sample uses a 5 s interval.
2. Download with `GET https://generativelanguage.googleapis.com/v1beta/files/{FILE_ID}:download?alt=media`.

The official shell sample reads `.output_video.uri`, but the same page says `output_video` is
SDK-only and shows the URI under `steps[].content[].uri`. Parse `steps` and fall back to
`output_video`. A later `GET /v1beta/interactions/{id}` returns inline base64 even if the interaction
was created with `delivery:"uri"`. Files expire after **48 h**.
(https://aistudio.google.com/docs/omni.md#retrieving-videos-with-an-uri , https://aistudio.google.com/docs/files.md)

### 5.4 Async and background
- The Omni examples are plain synchronous POSTs, so set a long `URLSession` timeout (**UNVERIFIED**
  latency; "times vary based on duration, resolution, and current API load").
- Omni's own best-practice note: "Set `background=false`, `store=false`..., and `stream=false` for
  faster, synchronous unary generation."
- `background: true` returns `status:"in_progress"`; poll `GET /v1beta/interactions/{id}` until
  `completed`, `failed` or `cancelled`. It requires `store=true`. Cancel with `POST /v1beta/interactions/{id}/cancel`.
  The background-execution page lists text models and agents only; **whether Omni supports
  `background:true` is UNVERIFIED**.
- With `background`, quota errors surface asynchronously as `status:"failed"` with
  `RESOURCE_EXHAUSTED` in `errors`.

(https://aistudio.google.com/docs/omni.md#best-practices , https://aistudio.google.com/docs/background-execution.md)

**Practical Sanctum approach:** send `store:false`, inline delivery, 720p, at most 10 s, and run it
in a `URLSession` background-capable upload/data task with a progress UI. Offer an "allow
cloud-side editing" toggle that switches to `store:true` (needed for `previous_interaction_id`
re-edits), and delete the interaction afterwards with `DELETE /v1beta/interactions/{id}`.

### 5.5 Legacy Veo / Imagen (do not build against)
- `POST .../models/imagen-4.0-*:predict` with `{"instances":[{"prompt":...}],"parameters":{"sampleCount":...}}`
  returned `predictions[].bytesBase64Encoded`. **Shut down Aug 17 2026.** This request shape is from
  memory and is **UNVERIFIED** now that the endpoint is gone.
- `POST .../models/veo-3.1-generate-preview:predictLongRunning`, then poll `GET .../{operation.name}`
  until `done`, then download `response.generateVideoResponse.generatedSamples[0].video.uri` with
  the key. **Shut down Oct 22 2026.** This shape is also from memory and **UNVERIFIED**.
- Veo 3.1 GA lives only on Google Cloud's "Gemini Enterprise Agent Platform"
  (https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/veo/3-1-generate). That
  needs GCP OAuth or a service account, so it is not a fit for a BYO-API-key iPhone app.

---

## 6. Pricing (paid tier, Standard; https://aistudio.google.com/docs/pricing.md)

| Model | Input / 1M | Output text+thinking / 1M | Image output / 1M | Per image |
|---|---|---|---|---|
| `gemini-nano-banana-3` | $1.50 | $7.50 | $30 | 1K $0.0336 · 2K $0.0504 · 4K $0.113 · 8K $0.3402 |
| `gemini-nano-banana-2.1` | $1.50 | $7.50 | $30 | 1K $0.0336 · 2K $0.0504 · 4K $0.113 |
| `gemini-3.1-flash-image` | $0.50 | $3 | $60 | 0.5K $0.045 · 1K $0.067 · 2K $0.101 · 4K $0.151 |
| `gemini-3.1-flash-lite-image` | $0.25 | $1.50 | $30 | 1K $0.0336 |
| `gemini-3-pro-image` | $2.00 (image input ≈ $0.0011) | $12 | $120 | 1K/2K $0.134 · 4K $0.24 |
| `gemini-2.5-flash-image` | $0.30 | ($2.50 text) | — | $0.039 |
| `gemini-omni-1.2-flash` | $1.50 | $9 | $12 (video) | ≈$0.07/s at 720p (10 s ≈ $0.70, 15 s ≈ $1.04); 360p $0.023/s; 1080p $0.104/s; 4K $0.209/s |

- Batch pricing is half (for example NB3 1K costs $0.0168).
- Nano Banana 3 per-image token counts are 1,120 (1K), 1,680 (2K), 3,780 (4K) and 11,340 (8K).
- Full per-aspect-ratio pixel and token tables are at
  https://aistudio.google.com/docs/image-generation.md?generate-content=true#aspect-ratios-and-image-size.
  For example, NB3 16:9 is 1344x756 at 1K, 2720x1530 at 2K, 5440x3060 at 4K and 10880x6120 at 8K.
  NB3 defines resolution tiers by pixel area rather than by edge length.
- Show a cost estimate in the Studio UI before each generation.

---

## 7. Files API (large inputs, video editing)
Resumable upload, two steps:
1. `POST https://generativelanguage.googleapis.com/upload/v1beta/files` with headers
   `x-goog-api-key`, `X-Goog-Upload-Protocol: resumable`, `X-Goog-Upload-Command: start`,
   `X-Goog-Upload-Header-Content-Length: N`, `X-Goog-Upload-Header-Content-Type: video/mp4` and
   body `{"file":{"display_name":"..."}}`. Read the `x-goog-upload-url` response header.
2. `POST <upload_url>` with `Content-Length: N`, `X-Goog-Upload-Offset: 0`,
   `X-Goog-Upload-Command: upload, finalize` and the raw bytes. The response JSON contains `.file.uri`.

Poll `GET /v1beta/files/{id}` until `state == ACTIVE`. Limits: 2 GB per file, 20 GB per project,
auto-deleted after 48 h, and can be deleted manually.

Privacy note: uploads leave the device and stay on Google for up to 48 h unless the app deletes
them. Call delete right after use.

(https://aistudio.google.com/docs/files.md)

---

## 8. Swift implementation notes (derived, not from docs)
- `struct Part: Codable { var text: String?; var inlineData: InlineData?; var thought: Bool?; var thoughtSignature: String?; var imageMetadata: ImageMetadata? }`.
  Use `JSONEncoder` with camelCase; the API accepts camelCase per the jq examples.
- Decode base64 off the main thread. 8K responses are about 66 MP, so stream the data to disk and
  encrypt it straight into the vault (do not keep plaintext in `tmp`).
- Normalize EXIF orientation and convert to sRGB before sending. Downscale to at most 2048 px for
  edits; use UPSCALE afterwards if needed.
- Retry on 429/503 with exponential backoff and jitter. On a 401 right after the key is added,
  wait about 60 s (auth-key activation).
- Model picker defaults: **NB3** (quality), **Flash Lite** (instant), **3 Pro Image** (text- and
  brand-heavy), **Omni** (video).

---

## Verification

Re-checked on 2026-12-21 against the live primary sources (fetched as Markdown with curl:
`https://aistudio.google.com/docs/<page>.md`, `.../api-reference/generate-content.md`, and the
model cards at `.../docs/models/<id>.md`). `ai.google.dev/gemini-api/docs/image-generation` still
returns `301` to `aistudio.google.com/docs/image-generation`.

### Confirmed (no change needed)
1. **Model ids and lifecycle dates** (https://aistudio.google.com/docs/deprecations.md):
   `gemini-nano-banana-3` (Dec 8 2026), `gemini-nano-banana-2.1` (Oct 6 2026),
   `gemini-3.1-flash-lite-image` (Jun 30 2026), `gemini-3.1-flash-image` and `gemini-3-pro-image`
   (May 28 2026), `gemini-2.5-flash-image` shutdown Mar 15 2027. `gemini-3.1-flash-image-preview` and
   `gemini-3-pro-image-preview` shut down Jun 25 2026. Imagen 4 `-generate-001` / `-ultra-` / `-fast-`
   shut down Aug 17 2026. `veo-3.1-*-preview` shut down Oct 22 2026, and `veo-3.0-*-001` and
   `veo-2.0-generate-001` on Jun 30 2026. `gemini-omni-1.2-flash` was released Nov 5 2026, and
   `gemini-omni-1.1-flash` routes to 1.2 since Dec 10 2026.
2. **Endpoint paths:** `POST /v1beta/models/{model}:generateContent`, `POST /v1beta/interactions`,
   `GET` / `DELETE /v1beta/interactions/{id}`, `POST /v1beta/interactions/{id}/cancel`,
   `POST /upload/v1beta/files`, `GET /v1beta/files/{id}` and `GET /v1beta/files/{id}:download?alt=media`.
   Sources: image-generation.md, background-execution.md, omni.md, files.md.
3. **`v1beta`-only features:** `imageConfig.background`, `imageConfig.task`, `Part.imageMetadata` and
   `"8K"` each state "require the `v1beta` API version". The SDKs default to `v1` since the Nov 2026
   releases (api-versions.md).
4. **Field names and enums** (generate-content API reference): `imageConfig.aspectRatio` (14
   ratios, as listed), `imageConfig.background` `AUTO|TRANSPARENT|OPAQUE`, `imageConfig.task`
   `UPSCALE|SVG_LAYERING`, `imageMetadata.referenceType` `BASE_IMAGE|MASK`,
   `responseFormat.image.mimeType` `IMAGE_JPEG|IMAGE_PNG`, `delivery` `INLINE|URI`, the
   `blockReason` values, and the `finishReason` values `IMAGE_SAFETY`, `IMAGE_PROHIBITED_CONTENT`,
   `IMAGE_OTHER`, `NO_IMAGE` and `IMAGE_RECITATION`.
5. **Header names:** `x-goog-api-key`. `Api-Revision: 2026-05-20` appears in the image and
   background-execution Interactions samples; the Omni samples use `?key=` and no `Api-Revision`.
   The Files resumable-upload headers (`X-Goog-Upload-Protocol/Command/Header-Content-Length/
   Header-Content-Type/Offset`, response header `x-goog-upload-url`) match files.md.
6. **Interactions image request and response shape:** `response_format` with `type`,
   `aspect_ratio`, `image_size`, `mime_type` and `background`;
   `generation_config.image_config.task: "upscale"`; and `generation_config.thinking_level`. Parse
   with `.steps[] | select(.type=="model_output") | .content[] | select(.type=="image") | .data`.
   `output_video` is stated as SDK-only (omni.md#rest-response-schema).
7. **Storage and privacy:** `store=true` is the default. Paid-tier retention is 55 days
   (configurable to 7, 14, 28 or 55); free-tier retention is 1 day. `store=false` is incompatible with
   `background` and `previous_interaction_id`, and service-hosted `delivery:"uri"` requires
   `store=true` (interactions.md, omni.md#best-practices).
8. **Omni parameters:** `resolution` `360p|720p|1080p|4k`; `duration` `"3s"`–`"15s"`, default 10 s;
   the `video_config.task` enum; the reference-image limits (6 images, at most 3 per character, 2
   characters); and the EEA/CH/UK restrictions. The Omni per-second prices match pricing.md
   (5,792 tokens/s at 720p ≈ $0.07/s).
9. **Upsampling and hard-mask rules** (16–16,384 px per side, at most 8192x8192, aspect between 1:8 and
   8:1, no text, no aspectRatio; mask must be a PNG at the EXIF-oriented size with white > 127; base
   image between 512x512 and the 2K budget) and **thought-signature** behavior match
   image-generation.md.
10. **NB3 pricing** ($0.0336 / $0.0504 / $0.113 / $0.3402 per 1K / 2K / 4K / 8K image) and
    **grounding** (5,000 free per month, then $14 per 1,000, with a 1,500 per day cap) match the model
    card. **API keys:** from May 28 2026, new keys are authorization keys, unrestricted standard keys
    are rejected, and activation can take up to about 1 minute with a `401` (api-key.md). Inline
    request limit 20 MB (image-understanding.md) and Files API threshold 100 MB (files.md): both
    quotes are accurate, so the conflict is real.

### Corrected in this pass
- **PDF input:** the brief said only Flash Lite accepts PDF. The `gemini-nano-banana-2.1` and
  `gemini-3.1-flash-image` model cards also list "Text, Image, Video, and PDF" (section 2).
- **Omni `aspect_ratio`:** the brief marked other values UNVERIFIED. The Omni samples state the
  supported values are only `"9:16"` and `"16:9"`. Section 5.1 now says this, and that
  `"type": "video"` is required.
- **`imageSize` enum:** added that the generate-content API reference lists only
  `512`/`1K`/`2K`/`4K` (8K appears only in the guide, `v1beta`), and that `512` is unsupported on
  NB3 and NB2.1 (section 3.1).
- **`thinkingLevel`:** added that the reference enum also has `LOW` and `XHIGH`, but image models
  document only `minimal`/`medium`/`high` (NB3, NB2.1) or `minimal`/`high` (3.1 Flash and Lite)
  (section 3.1).
- **Forcing PNG on generateContent:** the API reference shows `responseFormat` is a
  `GenerationConfig` field, so the suggested JSON path is reference-backed. It is still untested in
  any guide example (section 3.1).
- **Upscale:** added that `imageSize` defaults to `"2K"` under `task:"UPSCALE"`, the 4x/2x scaling
  rule, and that output billing is capped at the requested tier (section 3.6).

### Still UNVERIFIED after this pass
The meaning of `Api-Revision`, Omni support for `background:true`, retention for plain
`generateContent`, the legacy Imagen and Veo request shapes, and Omni latency.
