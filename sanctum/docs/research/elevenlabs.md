# ElevenLabs API research brief for Sanctum (iOS, direct-from-device, user's own key)

Researched 2026-12-21 against elevenlabs.io/docs (pages fetched 2026-12-18 to 2026-12-21).
Every fact cites its source URL. Anything not confirmed from a primary ElevenLabs page is marked **UNVERIFIED**.

---

## 0. TL;DR for the app

| Sanctum feature | ElevenLabs endpoint | Sync/async | Response |
|---|---|---|---|
| Voiceover for a photo/slideshow | `POST /v1/text-to-speech/{voice_id}` | sync | raw audio bytes |
| Multi-voice / most expressive narration (Eleven v4) | `POST /v1/text-to-dialogue` | sync | raw audio bytes |
| Voice picker | `GET /v2/voices` | sync | JSON |
| Sound effects for clips | `POST /v1/sound-generation` | sync | raw audio bytes |
| Background music | `POST /v1/music` | sync | raw audio bytes |
| Captions for vault videos | `POST /v1/speech-to-text` (multipart) | sync (or webhook) | JSON with word timestamps |
| Voice changer on a video's audio | `POST /v1/voice-changer/{voice_id}` (multipart) | sync | raw audio bytes |
| **Image generation / edit** | `POST /v1/flows/image` then `GET /v1/flows/image/{id}` | **async, poll** | JSON with signed `content_url` |
| **Video generation (image-to-video)** | `POST /v1/flows/video` then `GET /v1/flows/video/{id}` | **async, poll** | JSON with signed `content_url` (MP4) |
| Upload reference media | `POST /v1/assets` (multipart) | sync | JSON `asset_id` |

**Image & Video: CONFIRMED.** ElevenLabs *does* offer public REST APIs for image and video generation (`/v1/flows/image`, `/v1/flows/video`), but they require a **Pro plan or above** (`402 paid_plan_required` otherwise), and the API key needs the Image & Video or Flows permission. ByteDance models are disabled by default for API use and need approval. Sources: https://elevenlabs.io/docs/eleven-api/guides/cookbooks/image-and-video , https://elevenlabs.io/docs/overview/capabilities/image-video , https://elevenlabs.io/blog/introducing-the-image-video-and-templates-apis (published 2026-09-26).

---

## 1. Base URL and authentication

- Base: `https://api.elevenlabs.io`. Regional servers also listed: `https://api.us.elevenlabs.io`, `https://api.eu.residency.elevenlabs.io`, `https://api.in.residency.elevenlabs.io`, `https://api.sg.residency.elevenlabs.io`. Source: https://elevenlabs.io/docs/api-reference/text-to-dialogue/convert , https://elevenlabs.io/docs/api-reference/flows/image/create
- Header: `xi-api-key: <KEY>` on every request. Source: https://elevenlabs.io/docs/api-reference/authentication
- Keys can be restricted by **scope** (endpoints), **credit quota**, and **IP allowlist** (non-allowlisted IP -> `403`). Source: https://elevenlabs.io/docs/api-reference/authentication
  - App note: recommend users create a dedicated key with only the scopes Sanctum uses and a credit quota cap; do NOT IP-allowlist (phone IP changes).
- The docs warn not to expose keys in client-side code (browsers, apps). Source: https://elevenlabs.io/docs/api-reference/authentication. Sanctum's design (user's own key in Keychain, on their own device) is the user's own key on their own device, so this is acceptable for a personal app, but surface the advice to scope/cap the key.
- Single-use tokens exist for some endpoints, e.g. STT accepts `?token=` created via `POST /v1/single-use-token/batch_scribe` (single use, expires after 15 minutes). Source: https://elevenlabs.io/docs/api-reference/speech-to-text/convert , https://elevenlabs.io/docs/api-reference/tokens/create (latter not fetched; **UNVERIFIED** detail).
- `enable_logging=false` query param = zero-retention mode; on text-to-dialogue the docs say it "may only be used by enterprise customers". Source: https://elevenlabs.io/docs/api-reference/text-to-dialogue/convert , https://elevenlabs.io/docs/api-reference/speech-to-text/convert
  - Privacy note for a vault app: by default, ElevenLabs retains request history. Tell the user that anything sent (transcribed audio, reference photos) leaves the device.

Errors: `422` validation error with `detail: [{loc, msg, type}]` (all endpoints). Sustained aggressive polling may return `429`; back off exponentially. Sources: https://elevenlabs.io/docs/api-reference/text-to-speech/convert , https://elevenlabs.io/docs/eleven-api/guides/cookbooks/image-and-video

---

## 2. Text to Speech

`POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}` , `Content-Type: application/json`
Source: https://elevenlabs.io/docs/api-reference/text-to-speech/convert

Query:
- `output_format` (default `mp3_44100_128`), formatted `codec_samplerate_bitrate`. MP3 192 kbps needs Creator tier+; PCM/WAV at 44.1 kHz needs Pro tier+.
- Allowed values on **TTS** (verified on the TTS page): `alaw_8000`, `mp3_22050_32`, `mp3_24000_48`, `mp3_44100_128`, `mp3_44100_192`, `mp3_44100_32`, `mp3_44100_64`, `mp3_44100_96`, `opus_48000_32|64|96|128|192`, `pcm_8000|16000|22050|24000|32000|44100|48000`, `ulaw_8000`, `wav_16000|22050|24000|32000|44100`. **TTS does NOT accept `wav_8000` or `wav_48000`**; those two exist only on text-to-dialogue and voice-changer. Do not share one Swift enum across endpoints without per-endpoint validation. Sources: https://elevenlabs.io/docs/api-reference/text-to-speech/convert , https://elevenlabs.io/docs/api-reference/text-to-dialogue/convert , https://elevenlabs.io/docs/api-reference/speech-to-speech/convert

Body:
- `text` (string, required)
- `model_id` (string, default `eleven_multilingual_v2`)
- `language_code` (ISO 639-1, optional; not supported for multilingual_v2)
- `voice_settings` { `stability` (0.5), `similarity_boost` (0.75), `style` (0), `use_speaker_boost` (true), `speed` (1.0), `clone_strength` (PVC + v4 only) }
- `pronunciation_dictionary_locators` (up to 3), `seed` (0..4294967295), `previous_text`, `next_text`, `previous_request_ids`, `next_request_ids`, `use_pvc_as_ivc`, `apply_text_normalization` (`auto|on|off`), `audio_effects` (filter/distance/reverb/noise bed/pan; reverb or pan -> stereo, rejected with 400 for ulaw/alaw/pcm)

Response: `200` = the audio file bytes ("File download"). Write `Data` straight to disk with the extension matching `output_format`.

Example:
```http
POST /v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb?output_format=mp3_44100_128
xi-api-key: ...
Content-Type: application/json

{"text":"The first move is what sets everything in motion.","model_id":"eleven_multilingual_v2"}
```

### Model ids (TTS family)
Source: https://elevenlabs.io/docs/overview/models

| model_id | Notes | Char limit |
|---|---|---|
| `eleven_v4` | Most expressive. Docs: "Eleven v4 is available via the **Text to Dialogue API**." | 100,000 (models page) / 10,000 max request (pricing FAQ). **Conflicting; treat 10,000 per request as the safe limit.** |
| `eleven_v4_turbo` | ~100 ms, via Text to Dialogue **websocket** | n/a |
| `eleven_v3` | Expressive, audio tags; works on TTS and Text to Dialogue | 5,000 |
| `eleven_v3_conversational` | realtime (~165 ms) | n/a |
| `eleven_multilingual_v2` | Stable long-form, 29 languages, TTS default | 10,000 |
| `eleven_flash_v2_5` | Fast/cheap, 32 languages | 40,000 |
| `eleven_flash_v2` | English only | 30,000 |
| deprecated: `eleven_turbo_v2_5`, `eleven_turbo_v2` | use Flash | |

Pricing FAQ limits: "10,000 characters for Eleven v4 and Multilingual v2, 5,000 for Eleven v3, and 40,000 for Flash and Turbo v2.5." Source: https://elevenlabs.io/pricing/api

Whether `eleven_v4` is accepted on `/v1/text-to-speech/{voice_id}` (not just text-to-dialogue): **UNVERIFIED**. The docs only say it is available via Text to Dialogue. App recommendation: use `/v1/text-to-dialogue` with a single input for v4 narration, `/v1/text-to-speech` with `eleven_v3` / `eleven_multilingual_v2` / `eleven_flash_v2_5` otherwise. You can also call `GET /v1/models` and check `can_do_text_to_speech` (referenced in the `model_id` field description).

### Text to Dialogue (multi-voice, Eleven v4)
`POST https://api.elevenlabs.io/v1/text-to-dialogue` , JSON. Source: https://elevenlabs.io/docs/api-reference/text-to-dialogue/convert
- `inputs` (required): list of `{ "text", "voice_id" }`; max 10 unique voice IDs; keep total chars <= 2,000 per request for reliability.
- `model_id` (default `eleven_v3`), `language_code`, `settings` { `stability`, `similarity`, `clone_strength` }, `previous_text` / `future_text` (<=100 chars), `previous_request_ids` (<=3), `pronunciation_dictionary_locators`, `seed`, `audio_effects`.
- Query `output_format` (enum above), `enable_logging`.
- Response: audio file bytes. Supports audio tags like `[giggling]`, `[curious]` in text.
- Stream variant exists: https://elevenlabs.io/docs/api-reference/text-to-dialogue/stream (not fetched).

---

## 3. List voices

`GET https://api.elevenlabs.io/v2/voices` Source: https://elevenlabs.io/docs/api-reference/voices/search
Query: `next_page_token`, `page_size` (default 10, max 100), `search` (name/description/labels/category), `sort` (`created_at_unix` | `name`), `sort_direction` (`asc|desc`), `voice_type`, `category`, `include_total_count` (default true; costs performance, set false), `voice_ids` (up to 100), `high_quality`, plus filters seen in the example: `accent`, `age`, `gender`, `language`, `use_cases`.
Response:
```json
{ "voices": [ { "voice_id": "...", "name": "...", "category": "generated", "labels": {...}, "preview_url": "...", "verified_languages": [{"language","model_id","accent","locale","preview_url"}], ... } ],
  "has_more": true, "total_count": 42, "next_page_token": "..." }
```
Paginate with `has_more` + `next_page_token`. `preview_url` lets the app audition voices without spending credits (`preview_url` appears in `verified_languages`; top-level `preview_url` on VoiceResponseModel is **UNVERIFIED** from the excerpt).
Note: Free plan cannot use Voice Library voices via API (third-party source https://aitoolcodes.com/guides/elevenlabs-api-pricing/ , **UNVERIFIED**).

---

## 4. Sound effects

`POST https://api.elevenlabs.io/v1/sound-generation` , JSON. Source: https://elevenlabs.io/docs/api-reference/text-to-sound-effects/convert
- `text` (required)
- `loop` (bool, default false)
- `duration_seconds` (0.5 to 30; null = model picks). The capabilities page says 0.1 to 30 s (https://elevenlabs.io/docs/overview/capabilities/sound-effects). **Conflict; clamp to 0.5..30.**
- `prompt_influence` (0..1, default 0.3)
- `model_id`: `eleven_text_to_sound_v2` (default, deprecated, removed 2027-03-01) | `eleven_text_to_sound_v3` (use this). Source: https://elevenlabs.io/docs/overview/models
- Query `output_format` (default `mp3_44100_128`).
- Response: audio bytes. MP3 for all; WAV 48 kHz for non-looping effects. Source: https://elevenlabs.io/docs/overview/capabilities/sound-effects

---

## 5. Music

`POST https://api.elevenlabs.io/v1/music` , JSON. Source: https://elevenlabs.io/docs/api-reference/music/compose
- `prompt` (string) XOR `composition_plan` (object)
- `music_length_ms`: 3,000 to 600,000 (prompt mode only). Pricing page says "5 minute duration limit" (https://elevenlabs.io/pricing/api); **conflict, clamp to <= 300,000 ms to be safe**.
- `model_id`: `music_v1` (default, deprecated per models page) | `music_v2` | `music_v2_5`. Use `music_v2_5`.
- `seed`, `respect_sections_durations` (v1 only), `store_for_inpainting`, `sign_with_c2pa` (mp3 only; nice for provenance).
- `composition_plan` for v2/v2.5: `{ "chunks": [ { "text": "[Verse 1] ...", "duration_ms": 3000..120000, "positive_styles"?, "negative_styles": [...] } ] }` (style field names partly from excerpt; `positive_styles` name is **UNVERIFIED**).
- Query `output_format` default `auto` (mp3_44100_128 for v1, mp3_48000_192 for v2).
- Response: audio bytes. Can take a long time for long songs: use a long `URLSession` timeout (e.g. 300 s+; exact latency **UNVERIFIED**).

---

## 6. Speech to Text (Scribe) for captioning vault videos

`POST https://api.elevenlabs.io/v1/speech-to-text` , `multipart/form-data`. Source: https://elevenlabs.io/docs/api-reference/speech-to-text/convert
- `model_id` (required): `scribe_v3` (current best, batch), `scribe_v2`, `scribe_v2_medical`; `scribe_v1` deprecated. Source: https://elevenlabs.io/docs/overview/models
- `file` (any major audio OR video format, >= 100 ms, < 5.0 GB) XOR `cloud_storage_url`. You can upload the video file directly; extracting audio on-device first (AVAssetExportSession to m4a) is faster and smaller.
- `language_code` (ISO-639-1/3, optional; auto-detect otherwise)
- `timestamps_granularity`: `word` | `character` (also `none`, **UNVERIFIED**)
- `diarize` (bool), `num_speakers` (max 32), `diarization_threshold`, `infer_speaker_names`
- `tag_audio_events` (laughter, applause), `no_verbatim`, `keyterms` (up to 1,000 on v3), `numbers_format`, `entity_detection` / `entity_redaction`
- `additional_formats`: list of export options; variants include `srt`, `segmented_json`, `txt`, `docx`, `html`, `pdf`. The exact request object shape (`{"format":"srt","max_characters_per_line":42,...}`) is from a third-party skill file (https://github.com/calesthio/generative-media-skills/blob/main/skills/providers/speech-to-text/elevenlabs-scribe/SKILL.md), **UNVERIFIED**. Models page confirms "Export to additional formats such as SRT, DOCX and PDF" (https://elevenlabs.io/docs/overview/models).
- `webhook` (bool) -> returns early (202) and delivers via workspace webhook. Not useful for a no-backend iOS app; use synchronous mode.
- `file_format`: `pcm_s16le_16` (16-bit, 16 kHz mono LE, lower latency) | `other`.
- Query: `enable_logging`, `token` (single-use token).

Response 200 (`SpeechToTextChunkResponseModel`), source: https://elevenlabs.io/docs/api-reference/speech-to-text/get
```json
{
  "language_code": "en", "language_probability": 0.98, "text": "Hello world!",
  "words": [
    {"text":"Hello","start":0,"end":0.5,"type":"word","speaker_id":"speaker_1","logprob":-0.124,
     "characters":[{"text":"H","start":0,"end":0.1}]},
    {"text":" ","start":0.5,"end":0.5,"type":"spacing","speaker_id":"speaker_1","logprob":0}
  ],
  "additional_formats": [{"requested_format":"srt","file_extension":"srt","content_type":"...","is_base64_encoded":false,"content":"..."}],
  "transcription_id": "...", "speaker_names": {"speaker_0":"Dana Kim"}
}
```
`words[].type` is `word` | `spacing` | `audio_event`. Multichannel returns `{ "transcripts": [ ... ] }`. Retrieve later with `GET /v1/speech-to-text/transcripts/{transcription_id}`.
App plan: build captions on-device from `words` (group into ~42-char, <= 2-line cues), keep the JSON as source of truth, optionally burn in with AVFoundation. Realtime alternative: `wss://api.elevenlabs.io/v1/speech-to-text/realtime` with `model_id=scribe_v3_live` (https://elevenlabs.io/docs/overview/models).

---

## 7. Voice changer (speech to speech)

`POST https://api.elevenlabs.io/v1/voice-changer/{voice_id}` , multipart. Source: https://elevenlabs.io/docs/api-reference/speech-to-speech/convert
(Older docs and SDKs call this `/v1/speech-to-speech/{voice_id}`; whether that legacy path still works is **UNVERIFIED**. SDK method is `speech_to_speech.convert`.)
- `audio` (file, required)
- `model_id`: `eleven_voice_changer_v2` (newest, speech AND singing, renders 48 kHz). If omitted the default is `eleven_english_sts_v2` (deprecated). **Always send `eleven_voice_changer_v2`.** Source: https://elevenlabs.io/docs/capabilities/voice-changer , https://elevenlabs.io/docs/eleven-api/guides/cookbooks/voice-changer
- `voice_settings` (JSON string), `remove_background_noise` (bool), `seed`, `file_format`
- v2-only: `voice_changer_mode` (`speech` | `singing`), `pitch_shift_semitones`, `accent_strength` (0..1), `melody_strength` (0..1), `cadence_strength` (0..1; changes duration), `target_accent`
- Query `output_format` (default `mp3_44100_128`; request `wav_48000` for native 48 kHz).
- Response: audio bytes. Uploads matching copyrighted music -> `400` `copyrighted_material_detected`.
App flow: extract audio track from a vault video -> send -> remux returned audio onto the original video with AVMutableComposition (note `cadence_strength` > 0 breaks sync).

Related (not fetched in detail): Voice Isolator ($0.12/min, files up to 500 MB / 1 h) for cleaning video audio (https://elevenlabs.io/pricing/api); Eleven Lipsync `eleven_lipsync_v1` outputs MP4 up to 4K, works on video only (https://elevenlabs.io/docs/overview/models) — endpoint details **UNVERIFIED**.

---

## 8. Image & Video generation (CONFIRMED public REST API)

Requirements: **Pro plan or above**, else `402 paid_plan_required`; API key needs Image & Video or Flows permission. Free plan users can only generate images in-app (3/day); API needs Pro. ByteDance models disabled by default for API; need approval. Sources: https://elevenlabs.io/docs/eleven-api/guides/cookbooks/image-and-video , https://elevenlabs.io/docs/overview/capabilities/image-video

### 8.1 Create image
`POST https://api.elevenlabs.io/v1/flows/image` , JSON (discriminated by `model_id`). Source: https://elevenlabs.io/docs/api-reference/flows/image/create

| model_id | refs | aspect_ratio | resolution | extras |
|---|---|---|---|---|
| `gpt-image-2` | up to 10 + `mask` | auto,1:1,4:5,5:4,3:4,4:3,2:3,3:2,1:2,2:1,9:16,16:9,21:9,1:3,3:1 (default 16:9) | 1K,2K,4K (default 1K) | `quality` low/medium/high |
| `gpt-image-2.5-flare`, `gpt-image-2.5-sunburst`, `gpt-image-2.6-flare`, `gpt-image-2.6-sunburst` | up to 10 + `mask` | same 15 | 1K,2K,4K | `quality` low..max (default high), `background` transparent/opaque/auto |
| `gemini-2.5-flash-image` (Nano Banana) | up to 5 | auto,1:1,2:3,3:2,3:4,4:3,4:5,5:4,9:16,16:9,21:9 | n/a | |
| `gemini-3-pro-image` | up to 10 | same 11 | 1K,2K,4K (default 1K) | |
| `gemini-3.1-flash-image` | up to 14 | above + 1:4,4:1,1:8,8:1 | 512,1K,2K,4K | |
| `gemini-3.1-flash-lite-image` | up to 14 | same 11 | 1K | |
| `bytedance-seedream-5-lite` | up to 10 | auto,1:1,3:4,16:9,4:3,9:16 | 2K,3K | `seed` |
| `bytedance-seedream-5-pro` | up to 10 | same | 1K,2K | `seed` |
| deprecated: `gpt-image-1`, `gpt-image-1.5` | | | | |

Common fields: `prompt` (required), `images` (list of ImageReference), `mask` (transparent areas = editable region of first image; OpenAI models), `webhook` (omit for polling). Docs also mention Runway Gen-4 Image and others in the overview (https://elevenlabs.io/docs/overview/capabilities/image-video); their API ids were not confirmed (**UNVERIFIED**).

**This is the touch-up/edit path**: send the vault photo as an `inline_base64` reference + an instruction prompt (e.g. "Replace the background with a softly lit studio backdrop"), optionally with a `mask` for inpainting. Source: https://elevenlabs.io/docs/eleven-api/guides/how-to/image-and-video/references

### 8.2 Create video
`POST https://api.elevenlabs.io/v1/flows/video` , JSON. Sources: https://elevenlabs.io/docs/api-reference/flows/video/create , https://elevenlabs.io/docs/eleven-api/guides/cookbooks/image-and-video

| model_id | inputs | controls |
|---|---|---|
| `veo-3.1-generate-001` | `start_frame`, `end_frame`, up to 3 `images` with a `role` | `duration_secs` 4/6/8, `aspect_ratio` 16:9/9:16, `resolution` 720p/1080p/4K, `generate_audio` |
| `veo-3.1-fast-generate-001` | same | same |
| `bytedance-seedance-v2` | `start_frame`, `end_frame`, <=9 `images`, <=3 `videos`, <=3 `audios` | `duration_secs` 4..15 (default 5), aspect auto/21:9/16:9/4:3/1:1/3:4/9:16, `resolution` 480p/720p/1080p/4k (default 720p), `generate_audio` (default true), `seed` |
| `bytedance-seedance-v2-fast`, `bytedance-seedance-v2-mini` | same | 4..15 s, 480p/720p |
| `bytedance-seedance-v2.5` | <=30 images, 10 videos, 10 audios | 4..30 s, 480p/720p |
| `creatify-aurora` (lip-sync) | `image` + `audio` both required | 480p/720p, `guidance_scale`, `audio_guidance_scale` |

Constraints: `end_frame` requires `start_frame`; for Seedance, `images`/`videos`/`audios` cannot be combined with `start_frame`/`end_frame`. Invalid combos are rejected at create time and not charged. Output is MP4.
**This is "animate a vault photo"**: `start_frame` = the photo (inline_base64), prompt = motion description.

### 8.3 Create response, polling, result
- Create returns only `{"id":"JWr5N6X9ZTqf8jD2LmQb","status":"pending"}`.
- Poll `GET https://api.elevenlabs.io/v1/flows/image/{generation_id}` or `GET https://api.elevenlabs.io/v1/flows/video/{generation_id}`.
- Statuses: `pending` -> `generating` -> `completed` | `failed`.
- Completed: `{"id","status":"completed","content_url":"https://storage.googleapis.com/generations/...","content_mime_type":"image/png"}`. `content_url` is a **signed URL, expires ~1 hour**; download immediately into the encrypted vault (plain GET, no `xi-api-key` needed on the signed URL — the docs' examples fetch it without headers).
- Failed: `{"status":"failed","failure_reason": "timeout|model_error|moderated|invalid_parameters|dependency_failed|charging_failed|internal_error","error_message":"..."}`. Failed generations are not charged.
- Polling guidance: images no more than every **2 s** (most finish in a few seconds); video no more than every **10 s** (expect minutes); back off doubling to ~60 s; set a ceiling.
- List: `GET /v1/flows/image?cursor=&page_size=30&status=&model_id=` -> `{generations, next_cursor, has_more}`; only API-created generations appear.
- Webhook delivery (`webhook: {"type":"all"}` or `{"type":"ids","ids":[...]}`) needs a public HTTPS endpoint; not applicable to a backend-less iOS app — **use polling, omit `webhook`**.
Sources: https://elevenlabs.io/docs/api-reference/flows/image/get , https://elevenlabs.io/docs/api-reference/flows/image/list , https://elevenlabs.io/docs/eleven-api/guides/cookbooks/image-and-video , https://elevenlabs.io/docs/eleven-api/guides/how-to/image-and-video/webhooks

App tip: iOS may suspend the app during multi-minute video polls. Persist generation ids and resume polling on foreground (the GET returns a fresh `content_url` each time).

### 8.4 References and assets
Source: https://elevenlabs.io/docs/eleven-api/guides/how-to/image-and-video/references , https://elevenlabs.io/docs/api-reference/assets/create
- ImageReference variants:
  - `{"type":"inline_base64","content_base64":"...","mime_type":"image/jpeg"}` — up to **25 MB decoded**; ephemeral (may be deleted after the generation). Image MIME: jpeg, png, webp, **heic, heif** (iPhone photos can be sent as-is). Audio: mpeg, wav. Video: mp4, quicktime, webm.
  - `{"type":"asset","asset_id":"..."}` — from `POST /v1/assets` (multipart fields `asset` + `name`) -> `{asset_id,name,mime_type,created_at_unix,content_url}`; persists until deleted; Pro storage 11 GB. Also `GET /v1/assets`, `GET /v1/assets/{id}`, `DELETE /v1/assets/{id}`.
  - `{"type":"generation","generation_id":"..."}` — chain an image generation into a video without waiting (server queues it).
- No arbitrary-URL reference type is documented.
- Privacy: for Sanctum prefer `inline_base64` (ephemeral) over `assets` (persistent on ElevenLabs storage).

### 8.5 Image & Video pricing
Charged in credits; depends on model, resolution, duration and inputs; same cost as in the app, where it's shown before submit. No per-model dollar table found in the API docs. Source: https://elevenlabs.io/docs/eleven-api/guides/cookbooks/image-and-video. **Exact per-generation prices UNVERIFIED.**

---

## 9. Pricing (API, list prices)
Source: https://elevenlabs.io/pricing/api (fetched 2026-12-19)

| Product | Price |
|---|---|
| TTS v4, v3, Multilingual v2 | $0.08 / 1K chars |
| TTS v4 Turbo, v3 Conversational, Flash/Turbo | $0.04 / 1K chars |
| STT Scribe v3 / v2 / v2 Medical (batch) | $0.20 / hour (+$0.05/h keyterms, +$0.066/h transcript editing) |
| STT Scribe v3 Live / v2 Realtime | $0.22 / hour |
| Music | $0.15 / minute (+$1.50 per finetune) |
| Sound Effects | $0.12 / minute |
| Voice Changer | $0.12 / minute |
| Voice Isolator | $0.12 / minute |
| Eleven Lipsync | $3.30 / min up to 1080p, $4.95 / min 4K |
| Dubbing v2.5/v2 | $2.20 / min |

Plans: Free $0, Starter $6, Creator $22, Pro $99, Scale $299, Business $990 per month; included API usage scales with plan (e.g. Creator includes 275k v4 chars). Pay-as-you-go top-ups from $5 exist. Sources: https://elevenlabs.io/pricing/api , https://elevenlabs.io/docs/overview/administration/pay-as-you-go
**Image & Video needs Pro ($99/mo)** for API use.

---

## 10. Implementation notes for Sanctum (Swift)

1. One `ElevenLabsClient` actor; inject `xi-api-key` from Keychain; base URL configurable (regional servers).
2. Audio endpoints return raw bytes: check `HTTPURLResponse.statusCode == 200` and `Content-Type` (audio/*); on non-200 decode `{detail:[...]}` JSON.
3. Multipart (STT, voice changer, assets): hand-build `multipart/form-data` with `URLSession.upload(for:fromFile:)` for large video files (background-capable).
4. Async media: `POST` -> store `id` in the vault DB -> poll with backoff -> download `content_url` -> encrypt to vault -> discard.
5. Gate the Image/Video features behind a capability check: on `402 paid_plan_required`, show "Requires ElevenLabs Pro" instead of an error.
6. Defaults: TTS `eleven_multilingual_v2` (or v3 for tags), SFX `eleven_text_to_sound_v3`, Music `music_v2_5`, STT `scribe_v3`, Voice Changer `eleven_voice_changer_v2`, image `gemini-3-pro-image` or `gpt-image-2`, video `veo-3.1-fast-generate-001`.
7. Usage visibility: ElevenLabs has a usage/subscription endpoint (`GET /v1/user/subscription`, **UNVERIFIED** in this pass) to show remaining credits in Settings.

## UNVERIFIED summary
- `eleven_v4` support on `/v1/text-to-speech/{voice_id}` (docs only say Text to Dialogue).
- v4 character limit (100,000 on models page vs 10,000 max request in pricing FAQ).
- SFX min duration (0.5 s API ref vs 0.1 s capabilities page).
- Music max length (600,000 ms API ref vs "5 minute" pricing page).
- Exact `additional_formats` request object shape for STT SRT export.
- Whether legacy `/v1/speech-to-speech/{voice_id}` still works.
- Per-generation credit prices for Image & Video models; Runway/other image model API ids.
- Lipsync API endpoint details; `GET /v1/user/subscription` shape.
