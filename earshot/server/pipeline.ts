// What happens after a recording is finished, one stage at a time:
// download (links only) -> prepare -> transcribe -> title -> document -> done.
//
// Each stage saves its result before the next begins, and a lease stops two
// machines working on the same note. If a run is cut short (Vercel stops a
// function after five minutes), the lease expires and the next poll from the
// app, or the run's own hand-off call, picks up at the saved stage.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { recommendPrompt, titlePrompt } from '../shared/prompts.js';
import { TEMPLATES } from '../shared/templates/index.js';
import type { Recommendation, Segment, Stage } from '../shared/types.js';
import { sha256 } from './crypto.js';
import { createDoc, claim, writeDoc } from './docs.js';
import { StillWorking } from './errors.js';
import { getSetting, now, q, type Row } from './db.js';
import { complete } from './llm.js';
import { cleanup, MAX_PART, playbackFile, prepareAudio, putPart, workDir } from './media.js';
import { allTemplates, noteRow, promptNote, searchText } from './notes.js';
import { getSettings, llmEngine, sttEngine } from './settings.js';
import { transcribe, type SttJob } from './stt.js';

const LEASE_MS = 290_000;
const BUDGET_MS = 240_000;

type Keep = (p: Promise<unknown>) => void;

let origin: string | null = null;
export const noteOrigin = (req: Request) => {
  try {
    origin = new URL(req.url).origin;
  } catch {
    /* ignore */
  }
};

/** Starts processing if the note needs it and no one else is on it. */
export async function kick(noteId: string, keep?: Keep): Promise<boolean> {
  const t = Date.now();
  const r = await q.run(
    `UPDATE es_notes SET lease_until = ? WHERE id = ? AND status = 'processing' AND lease_until < ?`,
    t + LEASE_MS,
    noteId,
    t,
  );
  if (r.rowsAffected !== 1) return false;
  const job = run(noteId, t + BUDGET_MS);
  keep?.(job);
  return true;
}

async function setStage(id: string, stage: Stage, extra: Record<string, unknown> = {}) {
  const cols = Object.keys(extra);
  await q.run(
    `UPDATE es_notes SET stage = ?, updated_at = ?${cols.map((c) => `, ${c} = ?`).join('')} WHERE id = ?`,
    stage,
    now(),
    ...cols.map((c) => extra[c]),
    id,
  );
}

async function run(id: string, deadline: number): Promise<void> {
  try {
    for (;;) {
      const n = await noteRow(id);
      if (n.status !== 'processing') return;
      if (Date.now() > deadline) throw new StillWorking();
      const stage = (n.stage ?? 'prepare') as Stage;
      switch (stage) {
        case 'download':
          await download(n);
          await setStage(id, 'prepare');
          break;
        case 'prepare': {
          const { durationSec, bytes } = await prepareAudio(id, Number(n.src_parts ?? 0));
          await setStage(id, 'transcribe', { duration_sec: durationSec, audio_bytes: bytes });
          break;
        }
        case 'transcribe':
          await doTranscribe(n, deadline);
          await setStage(id, 'title', { job: null });
          break;
        case 'title':
          await doTitle(n);
          await setStage(id, 'document');
          break;
        case 'document':
          await doDocument(n);
          await q.run(`UPDATE es_notes SET status = 'ready', stage = 'done', error = NULL, lease_until = 0, updated_at = ? WHERE id = ?`, now(), id);
          return;
        default:
          await q.run(`UPDATE es_notes SET status = 'ready', stage = 'done', lease_until = 0 WHERE id = ?`, id);
          return;
      }
    }
  } catch (err) {
    if (err instanceof StillWorking) {
      await q.run('UPDATE es_notes SET lease_until = 0 WHERE id = ?', id);
      await handOff(id);
      return;
    }
    const message = (err as Error).message || 'Something went wrong.';
    console.error(`[earshot] note ${id} failed:`, message);
    await q.run(`UPDATE es_notes SET status = 'error', error = ?, lease_until = 0, updated_at = ? WHERE id = ?`, message, now(), id).catch(() => undefined);
  }
}

/** Starts a fresh function run to continue, so work goes on with the app closed. */
async function handOff(id: string) {
  if (!origin) return;
  try {
    await fetch(`${origin}/api/internal/continue/${id}`, {
      method: 'POST',
      headers: { 'x-earshot-internal': await internalToken() },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    /* the next poll from the app will continue it */
  }
}

export async function internalToken(): Promise<string> {
  const k = process.env.EARSHOT_SECRET ?? (await getSetting<string>('master_key')) ?? '';
  return sha256(`continue:${k}`);
}

// ---- stages ---------------------------------------------------------------------

async function doTranscribe(n: Row, deadline: number) {
  const engine = await sttEngine(n.stt_override);
  const dir = await workDir(n.id);
  try {
    const path = await playbackFile(n.id, dir);
    let job: SttJob | null = null;
    try {
      job = n.job ? (JSON.parse(n.job) as SttJob) : null;
    } catch {
      job = null;
    }
    const r = await transcribe(engine, path, {
      durationSec: Number(n.duration_sec ?? 0),
      language: n.language ?? '',
      deadline,
      job,
      saveJob: async (j) => {
        await q.run('UPDATE es_notes SET job = ?, lease_until = ? WHERE id = ?', JSON.stringify(j), Date.now() + LEASE_MS, n.id);
      },
    });
    if (!r.segments.length) throw new Error('No speech was found in this recording. If people were talking, try another transcription service in Settings, then choose Transcribe again.');
    await q.run(
      'UPDATE es_notes SET segments = ?, search_text = ?, engine = ?, language = COALESCE(?, language), updated_at = ? WHERE id = ?',
      JSON.stringify(r.segments),
      searchText(r.segments),
      `${engine.provider}:${engine.model}`,
      r.language,
      now(),
      n.id,
    );
  } finally {
    await cleanup(dir);
  }
}

async function doTitle(n: Row) {
  const s = await getSettings();
  if (!s.autoTitle || String(n.title ?? '').trim()) return;
  const fresh = await noteRow(n.id);
  try {
    const engine = await llmEngine();
    const p = titlePrompt(promptNote(fresh));
    const raw = await complete(engine, p.system, [{ role: 'user', content: p.user }], { maxTokens: 60 });
    const title = raw.split('\n')[0].replace(/^["'#*\s]+|["'*.\s]+$/g, '').slice(0, 90);
    if (title) await q.run('UPDATE es_notes SET title = ? WHERE id = ? AND title = ?', title, n.id, '');
  } catch (err) {
    console.warn('[earshot] title failed:', (err as Error).message);
  }
}

async function doDocument(n: Row) {
  const choice = String(n.auto_template ?? '');
  if (!choice) return;
  const existing = await q.get('SELECT id, status FROM es_docs WHERE note_id = ? ORDER BY created_at LIMIT 1', n.id);
  if (existing) {
    if (existing.status === 'writing' && (await claim(existing.id))) await writeDoc(existing.id);
    return;
  }
  let templateId = choice;
  if (choice === 'auto') {
    try {
      templateId = (await recommend(n.id))[0]?.id ?? 'summary';
    } catch {
      templateId = 'summary';
    }
  }
  const doc = await createDoc(n.id, templateId);
  if (await claim(doc.id)) await writeDoc(doc.id);
}

export async function recommend(noteId: string): Promise<Recommendation[]> {
  const n = await noteRow(noteId);
  const pn = promptNote(n);
  if (!pn.segments.length) return [];
  const catalog = await allTemplates();
  const engine = await llmEngine();
  const p = recommendPrompt(pn, catalog);
  const raw = await complete(engine, p.system, [{ role: 'user', content: p.user }], { maxTokens: 400 });
  const m = /\{[\s\S]*\}/.exec(raw);
  const ids = new Set(catalog.map((t) => t.id));
  try {
    const parsed = JSON.parse(m?.[0] ?? '{}') as { recommendations?: Recommendation[] };
    const out = (parsed.recommendations ?? []).filter((r) => ids.has(r.id)).slice(0, 3);
    return out.length ? out : [{ id: 'summary', why: 'A quick summary works for anything.' }];
  } catch {
    return [{ id: 'summary', why: 'A quick summary works for anything.' }];
  }
}

// ---- links ----------------------------------------------------------------------

const MAX_DOWNLOAD = 400 * 1024 * 1024;

function directLink(raw: string): string {
  const u = new URL(raw);
  if (/(^|\.)dropbox\.com$/.test(u.hostname)) {
    u.searchParams.set('dl', '1');
    return u.toString();
  }
  const drive = /drive\.google\.com\/file\/d\/([^/]+)/.exec(raw);
  if (drive) return `https://drive.google.com/uc?export=download&id=${drive[1]}`;
  return u.toString();
}

function privateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const low = ip.toLowerCase();
    if (low === '::1' || low === '::' || low.startsWith('fc') || low.startsWith('fd') || low.startsWith('fe80')) return true;
    const mapped = /::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(low);
    return mapped ? privateAddress(mapped[1]) : false;
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

async function safeUrl(raw: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error('That link is not a valid web address.');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http and https links can be imported.');
  if (u.username || u.password) throw new Error('Links with a username or password cannot be imported.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new Error('That website could not be found.');
  if (addrs.some((a) => privateAddress(a.address))) throw new Error('That address is on a private network and cannot be imported.');
  return u;
}

async function download(n: Row) {
  let url = await safeUrl(directLink(n.source_url));
  let res: Response | null = null;
  for (let hops = 0; hops < 6; hops++) {
    res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(200_000), headers: { 'user-agent': 'Earshot/2 (+audio import)' } });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = await safeUrl(new URL(res.headers.get('location')!, url).toString());
      continue;
    }
    break;
  }
  if (!res || !res.ok || !res.body) throw new Error(`The link could not be downloaded${res ? ` (the site answered ${res.status})` : ''}.`);
  const type = res.headers.get('content-type') ?? '';
  if (/text\/html/.test(type)) {
    throw new Error('That link opens a web page, not an audio or video file. Use a direct download link, or download the file and import it.');
  }
  await q.run(`DELETE FROM es_blobs WHERE note_id = ? AND kind = 'src'`, n.id);
  const reader = res.body.getReader();
  const CHUNK = Math.min(MAX_PART, 2 * 1024 * 1024);
  let buf: Uint8Array[] = [];
  let size = 0;
  let total = 0;
  let seq = 0;
  const flush = async () => {
    if (!size) return;
    const part = new Uint8Array(size);
    let o = 0;
    for (const b of buf) {
      part.set(b, o);
      o += b.byteLength;
    }
    await putPart(n.id, seq++, part);
    buf = [];
    size = 0;
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_DOWNLOAD) throw new Error('That file is larger than 400 MB.');
    buf.push(value);
    size += value.byteLength;
    if (size >= CHUNK) await flush();
  }
  await flush();
  if (!seq) throw new Error('The link returned an empty file.');
  const name = decodeURIComponent(url.pathname.split('/').pop() || '') || 'Imported audio';
  await q.run(`UPDATE es_notes SET src_parts = ?, filename = ?, mime = ? WHERE id = ?`, seq, name.slice(0, 200), type.slice(0, 100), n.id);
}

// ---- text notes ---------------------------------------------------------------------

/** Pasted text becomes one segment per paragraph, without times. */
export function textSegments(text: string): Segment[] {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((t) => {
      const m = /^([A-Z][\w .'-]{0,40}):\s+([\s\S]+)$/.exec(t);
      return m ? { s: 0, e: 0, t: m[2], spk: m[1] } : { s: 0, e: 0, t };
    });
}

export { TEMPLATES };
