// Speech to text. One adapter per service; each returns timed segments, with
// speaker letters when the service provides them. Long audio is cut into
// pieces sized for the service, and finished pieces are saved so a run that
// times out continues where it stopped.
import { providerById } from '../shared/providers.js';
import type { Segment } from '../shared/types.js';
import { call, ProviderError, StillWorking } from './errors.js';
import { readFile, splitAudio, type Piece } from './media.js';
import type { Engine } from './settings.js';

export interface SttResult {
  segments: Segment[];
  language: string | null;
}

export interface SttJob {
  provider: string;
  model: string;
  pieces: Record<number, SttResult>;
  remote?: string;
}

export interface SttContext {
  durationSec: number;
  language: string;
  deadline: number;
  job: SttJob | null;
  saveJob: (job: SttJob) => Promise<void>;
}

/** Longest piece each service is sent, in seconds. */
function pieceLength(e: Engine): number {
  switch (e.provider) {
    case 'deepgram':
    case 'assemblyai':
    case 'elevenlabs':
      return 6 * 3600;
    case 'google':
      return 15 * 60;
    case 'gateway':
      return 15 * 60;
    default:
      return 20 * 60;
  }
}

export async function transcribe(e: Engine, path: string, ctx: SttContext): Promise<SttResult> {
  if (process.env.EARSHOT_MOCK === '1') return mock(ctx.durationSec);
  const job: SttJob =
    ctx.job && ctx.job.provider === e.provider && ctx.job.model === e.model ? ctx.job : { provider: e.provider, model: e.model, pieces: {} };
  const pieces = await splitAudio(path, pieceLength(e), ctx.durationSec);
  const todo = pieces.map((p, i) => ({ p, i })).filter(({ i }) => !job.pieces[i]);
  // A few at a time: fast, without tripping rate limits.
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const { p, i } = todo[next++];
      if (Date.now() > ctx.deadline) throw new StillWorking();
      const r = await one(e, p, ctx, job, pieces.length === 1);
      job.pieces[i] = {
        segments: r.segments.map((g) => ({ ...g, s: round(g.s + p.offset), e: round(g.e + p.offset) })),
        language: r.language,
      };
      await ctx.saveJob(job);
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, todo.length) }, worker));
  const done = pieces.map((_, i) => job.pieces[i]);
  return {
    segments: tidy(done.flatMap((d) => d.segments)),
    language: done.find((d) => d.language)?.language ?? null,
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

async function one(e: Engine, p: Piece, ctx: SttContext, job: SttJob, whole: boolean): Promise<SttResult> {
  switch (e.provider) {
    case 'gateway':
      return gateway(e, p, ctx);
    case 'deepgram':
      return deepgram(e, p, ctx);
    case 'assemblyai':
      return assembly(e, p, ctx, job, whole);
    case 'elevenlabs':
      return elevenlabs(e, p, ctx);
    case 'google':
      return gemini(e, p, ctx);
    case 'openai':
    case 'groq':
    case 'mistral':
      return openaiLike(e, p, ctx);
    default:
      throw new ProviderError(`${providerById(e.provider)?.name ?? e.provider} cannot transcribe.`);
  }
}

/** Quick check that a key and model work: transcribes 1.5 s of silence. */
export async function testStt(e: Engine, sample: Buffer, dir: string): Promise<void> {
  const { writeFile } = await import('node:fs/promises');
  const path = `${dir}/silence.mp3`;
  await writeFile(path, sample);
  await one(e, { path, offset: 0 }, { durationSec: 1.5, language: '', deadline: Date.now() + 60_000, job: null, saveJob: async () => {} }, { provider: e.provider, model: e.model, pieces: {} }, true);
}

// ---- adapters --------------------------------------------------------------

async function gateway(e: Engine, p: Piece, ctx: SttContext): Promise<SttResult> {
  const audio = await readFile(p.path);
  const res = await call('Vercel AI Gateway', 'https://ai-gateway.vercel.sh/v4/ai/transcription-model', {
    method: 'POST',
    model: e.model,
    headers: {
      authorization: `Bearer ${e.key}`,
      'content-type': 'application/json',
      'ai-gateway-protocol-version': '0.0.1',
      'ai-transcription-model-specification-version': '4',
      'ai-model-id': e.model,
      'ai-gateway-auth-method': e.source === 'platform' ? 'oidc' : 'api-key',
    },
    body: JSON.stringify({ audio: audio.toString('base64'), mediaType: 'audio/mpeg' }),
  });
  const j = (await res.json()) as {
    text?: string;
    segments?: { text: string; startSecond: number; endSecond: number }[];
    language?: string;
    durationInSeconds?: number;
  };
  const segs = (j.segments ?? []).filter((s) => s.text?.trim()).map((s) => ({ s: s.startSecond, e: s.endSecond, t: s.text.trim() }));
  return {
    segments: segs.length ? segs : spread(j.text ?? '', j.durationInSeconds ?? pieceSeconds(ctx, p)),
    language: j.language ?? null,
  };
}

async function deepgram(e: Engine, p: Piece, ctx: SttContext): Promise<SttResult> {
  const params = new URLSearchParams({ model: e.model || 'nova-3', smart_format: 'true', punctuate: 'true', diarize: 'true', utterances: 'true' });
  if (ctx.language) params.set('language', ctx.language);
  else params.set('detect_language', 'true');
  const res = await call('Deepgram', `https://api.deepgram.com/v1/listen?${params}`, {
    method: 'POST',
    model: e.model,
    headers: { authorization: `Token ${e.key}`, 'content-type': 'audio/mpeg' },
    body: new Uint8Array(await readFile(p.path)),
  });
  const j = (await res.json()) as {
    results?: {
      utterances?: { start: number; end: number; transcript: string; speaker?: number }[];
      channels?: { detected_language?: string; alternatives?: { transcript?: string }[] }[];
    };
    metadata?: { duration?: number };
  };
  const utts = j.results?.utterances ?? [];
  const segs: Segment[] = utts.filter((u) => u.transcript.trim()).map((u) => ({ s: u.start, e: u.end, t: u.transcript.trim(), spk: letter(u.speaker) }));
  const text = j.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? '';
  return {
    segments: segs.length ? segs : spread(text, j.metadata?.duration ?? pieceSeconds(ctx, p)),
    language: j.results?.channels?.[0]?.detected_language ?? (ctx.language || null),
  };
}

async function assembly(e: Engine, p: Piece, ctx: SttContext, job: SttJob, whole: boolean): Promise<SttResult> {
  const auth = { authorization: e.key };
  let id = whole ? job.remote : undefined;
  if (!id) {
    const up = await call('AssemblyAI', 'https://api.assemblyai.com/v2/upload', {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/octet-stream' },
      body: new Uint8Array(await readFile(p.path)),
    });
    const { upload_url } = (await up.json()) as { upload_url: string };
    const body: Record<string, unknown> = { audio_url: upload_url, speaker_labels: true, punctuate: true, format_text: true };
    if (e.model && e.model !== 'best') body.speech_model = e.model;
    if (ctx.language) body.language_code = ctx.language;
    else body.language_detection = true;
    const created = await call('AssemblyAI', 'https://api.assemblyai.com/v2/transcript', {
      method: 'POST',
      model: e.model,
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    id = ((await created.json()) as { id: string }).id;
    if (whole) {
      job.remote = id;
      await ctx.saveJob(job);
    }
  }
  for (;;) {
    const res = await call('AssemblyAI', `https://api.assemblyai.com/v2/transcript/${id}`, { headers: auth, timeoutMs: 30_000 });
    const j = (await res.json()) as {
      status: string;
      error?: string;
      text?: string;
      language_code?: string;
      audio_duration?: number;
      utterances?: { speaker: string; start: number; end: number; text: string }[];
    };
    if (j.status === 'completed') {
      const segs = (j.utterances ?? []).filter((u) => u.text.trim()).map((u) => ({ s: u.start / 1000, e: u.end / 1000, t: u.text.trim(), spk: u.speaker }));
      return { segments: segs.length ? segs : spread(j.text ?? '', j.audio_duration ?? pieceSeconds(ctx, p)), language: j.language_code ?? null };
    }
    if (j.status === 'error') {
      job.remote = undefined;
      throw new ProviderError(`AssemblyAI could not transcribe this: ${j.error ?? 'unknown error'}`);
    }
    if (Date.now() > ctx.deadline) throw new StillWorking();
    await new Promise((r) => setTimeout(r, 3000));
  }
}

async function elevenlabs(e: Engine, p: Piece, ctx: SttContext): Promise<SttResult> {
  const form = new FormData();
  form.append('model_id', e.model || 'scribe_v2');
  form.append('file', new Blob([new Uint8Array(await readFile(p.path))], { type: 'audio/mpeg' }), 'audio.mp3');
  form.append('diarize', 'true');
  form.append('tag_audio_events', 'false');
  form.append('timestamps_granularity', 'word');
  if (ctx.language) form.append('language_code', ctx.language);
  const res = await call('ElevenLabs', 'https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST',
    model: e.model,
    headers: { 'xi-api-key': e.key },
    body: form,
  });
  const j = (await res.json()) as {
    language_code?: string;
    text?: string;
    words?: { text: string; start: number; end: number; type?: string; speaker_id?: string }[];
  };
  const words = (j.words ?? []).filter((w) => w.type !== 'audio_event');
  const segs = groupWords(words.map((w) => ({ t: w.text, s: w.start, e: w.end, spk: w.speaker_id, space: w.type === 'spacing' })));
  return { segments: segs.length ? segs : spread(j.text ?? '', pieceSeconds(ctx, p)), language: j.language_code ?? null };
}

async function gemini(e: Engine, p: Piece, ctx: SttContext): Promise<SttResult> {
  const audio = await readFile(p.path);
  const prompt = [
    'Transcribe this audio word for word. Do not summarize, skip, correct or translate anything.',
    'Return a JSON array of utterances in order. Each has: start and end as "MM:SS" from the start of this clip;',
    'speaker as a capital letter (A, B, C...) given in order of first speaking, keeping the same letter for the same voice; and text.',
    'Start a new utterance when the speaker changes or after about 30 seconds.',
    ctx.language ? `The audio is in ${ctx.language}.` : '',
    'If there is no speech, return [].',
  ].join(' ');
  const res = await call('Google Gemini', `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(e.model)}:generateContent`, {
    method: 'POST',
    model: e.model,
    headers: { 'x-goog-api-key': e.key, 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'audio/mp3', data: audio.toString('base64') } }, { text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: { start: { type: 'STRING' }, end: { type: 'STRING' }, speaker: { type: 'STRING' }, text: { type: 'STRING' } },
            required: ['start', 'speaker', 'text'],
          },
        },
      },
    }),
  });
  const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const raw = j.candidates?.[0]?.content?.parts?.map((x) => x.text ?? '').join('') ?? '[]';
  let rows: { start: string; end?: string; speaker?: string; text: string }[] = [];
  try {
    rows = JSON.parse(raw);
  } catch {
    throw new ProviderError('Gemini returned a transcript that could not be read. Try again or use another service.');
  }
  const len = pieceSeconds(ctx, p);
  const segs = rows
    .filter((r) => r.text?.trim())
    .map((r, i, all) => {
      const s = mmss(r.start);
      const next = all[i + 1] ? mmss(all[i + 1].start) : len;
      const e2 = r.end ? mmss(r.end) : next;
      return { s, e: Math.max(e2, s + 0.5), t: r.text.trim(), spk: r.speaker?.trim().toUpperCase().slice(0, 2) || undefined };
    });
  return { segments: segs, language: ctx.language || null };
}

async function openaiLike(e: Engine, p: Piece, ctx: SttContext): Promise<SttResult> {
  const name = providerById(e.provider)?.name ?? e.provider;
  const base = providerById(e.provider)?.baseUrl;
  const model = e.model;
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(await readFile(p.path))], { type: 'audio/mpeg' }), 'audio.mp3');
  form.append('model', model);
  if (ctx.language) form.append('language', ctx.language);
  const diarize = /diarize/.test(model);
  const verbose = !diarize && (/whisper|voxtral/.test(model) || e.provider !== 'openai');
  if (diarize) {
    form.append('response_format', 'diarized_json');
    form.append('chunking_strategy', 'auto');
  } else if (e.provider === 'mistral') {
    form.append('timestamp_granularities', 'segment');
  } else if (verbose) {
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'segment');
  } else {
    form.append('response_format', 'json');
  }
  const res = await call(name, `${base}/audio/transcriptions`, { method: 'POST', model, headers: { authorization: `Bearer ${e.key}` }, body: form });
  const j = (await res.json()) as { text?: string; language?: string; duration?: number; segments?: { start: number; end: number; text: string; speaker?: string }[] };
  const raw = j.segments ?? [];
  const speakers = new Map<string, string>();
  const segs = raw
    .filter((s) => s.text?.trim())
    .map((s) => ({
      s: s.start,
      e: s.end,
      t: s.text.trim(),
      spk: s.speaker !== undefined ? (speakers.get(s.speaker) ?? (speakers.set(s.speaker, letter(speakers.size)!), speakers.get(s.speaker))) : undefined,
    }));
  return {
    segments: segs.length ? (diarize ? segs : mergeShort(segs)) : spread(j.text ?? '', j.duration ?? pieceSeconds(ctx, p)),
    language: normLang(j.language) ?? (ctx.language || null),
  };
}

// ---- helpers ---------------------------------------------------------------

function pieceSeconds(ctx: SttContext, p: Piece): number {
  return Math.max(1, Math.min(ctx.durationSec - p.offset, 6 * 3600));
}

function letter(n: number | undefined): string | undefined {
  if (n === undefined || n === null) return undefined;
  return n < 26 ? String.fromCharCode(65 + n) : `S${n + 1}`;
}

function mmss(v: string): number {
  const parts = String(v).trim().split(':').map(Number);
  if (parts.some((x) => Number.isNaN(x))) return 0;
  return parts.reduce((acc, x) => acc * 60 + x, 0);
}

const LANG_NAMES: Record<string, string> = { english: 'en', spanish: 'es', french: 'fr', german: 'de', italian: 'it', portuguese: 'pt', bulgarian: 'bg', russian: 'ru', chinese: 'zh', japanese: 'ja', korean: 'ko' };
function normLang(l?: string): string | null {
  if (!l) return null;
  const low = l.toLowerCase();
  return LANG_NAMES[low] ?? (low.length <= 3 ? low : null);
}

/** Spreads plain text over a duration, one segment per sentence or two. */
export function spread(text: string, seconds: number): Segment[] {
  const sentences = text.replace(/\s+/g, ' ').trim().match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) ?? [];
  const chunks: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if ((cur + s).length > 240 && cur) {
      chunks.push(cur.trim());
      cur = '';
    }
    cur += s;
  }
  if (cur.trim()) chunks.push(cur.trim());
  const total = chunks.reduce((a, c) => a + c.length, 0) || 1;
  let t = 0;
  return chunks.map((c) => {
    const d = (c.length / total) * seconds;
    const g = { s: round(t), e: round(t + d), t: c };
    t += d;
    return g;
  });
}

/** Whisper returns many short lines; join them into readable paragraphs. */
function mergeShort(segs: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const g of segs) {
    const last = out.at(-1);
    if (last && !g.spk && !last.spk && g.s - last.e < 1.5 && last.t.length + g.t.length < 260 && last.e - last.s < 25) {
      last.t = `${last.t} ${g.t}`;
      last.e = g.e;
    } else out.push({ ...g });
  }
  return out;
}

interface Word {
  t: string;
  s: number;
  e: number;
  spk?: string;
  space?: boolean;
}

/** Words to segments: break on a new speaker, a long pause, or a long run. */
export function groupWords(words: Word[]): Segment[] {
  const speakers = new Map<string, string>();
  const name = (raw?: string) => {
    if (raw === undefined) return undefined;
    if (!speakers.has(raw)) speakers.set(raw, letter(speakers.size)!);
    return speakers.get(raw);
  };
  const out: Segment[] = [];
  let cur: Segment | null = null;
  for (const w of words) {
    if (w.space) {
      if (cur) cur.t += w.t;
      continue;
    }
    const spk = name(w.spk);
    const brk =
      !cur ||
      cur.spk !== spk ||
      w.s - cur.e > 1.5 ||
      (cur.e - cur.s > 25 && /[.!?]["')\]]?\s*$/.test(cur.t)) ||
      cur.e - cur.s > 45;
    if (brk) {
      if (cur) out.push(cur);
      cur = { s: w.s, e: w.e, t: w.t, spk };
    } else {
      cur!.t += cur!.t.endsWith(' ') || /^[,.!?;:]/.test(w.t) ? w.t : ` ${w.t}`;
      cur!.e = w.e;
    }
  }
  if (cur) out.push(cur);
  return out.map((g) => ({ ...g, t: g.t.replace(/\s+/g, ' ').trim() })).filter((g) => g.t);
}

/** Drops empty lines and keeps times in order. */
function tidy(segs: Segment[]): Segment[] {
  return segs
    .filter((g) => g.t.trim())
    .sort((a, b) => a.s - b.s)
    .map((g) => (g.spk ? g : { s: g.s, e: g.e, t: g.t }));
}

function mock(durationSec: number): SttResult {
  const lines = [
    ['A', 'Thanks for coming in. Before we start, everything we discuss today is confidential and covered by privilege.'],
    ['B', 'Understood. The accident happened on March 3rd, around 5:30 in the evening, on Route 22 in Union.'],
    ['A', 'Tell me what you remember about the moments right before the collision.'],
    ['B', 'I was stopped at the light. The other driver came up behind me and never slowed down. I think he was on his phone.'],
    ['A', 'Did anyone else see it happen?'],
    ['B', 'A woman in the next lane gave me her number. Her name is Dana Ruiz. I still have it in my phone.'],
    ['A', 'Good. Have you seen a doctor since then?'],
    ['B', 'I went to urgent care that night, and I have physical therapy twice a week now for my neck.'],
    ['A', 'Has the other insurance company contacted you?'],
    ['B', 'An adjuster called last week and asked for a recorded statement. I told her I wanted to talk to a lawyer first.'],
    ['A', 'That was the right call. Do not give them a statement. I will send a letter of representation tomorrow.'],
    ['B', 'Okay. What happens next?'],
    ['A', 'We collect the police report, your medical records and the witness statement, then we decide on a demand by the end of the month.'],
  ];
  const step = Math.max(2, Math.min(8, durationSec / lines.length));
  const segs: Segment[] = [];
  for (let i = 0, t = 0; t < Math.max(durationSec, 4) - 0.5 && i < 400; i++, t += step) {
    const [spk, text] = lines[i % lines.length];
    segs.push({ s: round(t), e: round(Math.min(t + step, Math.max(durationSec, 4))), t: text, spk });
  }
  return { segments: segs, language: 'en' };
}
