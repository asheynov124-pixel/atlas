// Every API route. The handler takes a web Request and returns a Response,
// so it runs unchanged as a Vercel function and under the local server.
import { waitUntil } from '@vercel/functions';
import { fileName, toSrt, toVtt, transcriptText } from '../shared/format.js';
import { chatSystem, copyablePrompt, documentPrompt, TEMPLATE_SYSTEM } from '../shared/prompts.js';
import { PROVIDERS, providerById, type ProviderId } from '../shared/providers.js';
import { CATEGORIES, type Template } from '../shared/templates/index.js';
import type { Bookmark, DocOptions, Health, Segment, Settings } from '../shared/types.js';
import * as auth from './auth.js';
import { CLOUD, DB_CONFIGURED, id as newId, now, q } from './db.js';
import { claim, createDoc, docRow, resetDoc, writeDoc } from './docs.js';
import { ProviderError } from './errors.js';
import { HttpError, json, makeCtx, Router, sse, type Ctx } from './http.js';
import { complete, listModels, stream } from './llm.js';
import { audioResponse, cleanup, deleteAudio, ffmpeg, MAX_PART, partSeqs, putPart, silentSample, workDir } from './media.js';
import { chatHistory, customTemplates, docFrom, getNote, getTemplate, listNotes, noteRow, promptNote, searchText } from './notes.js';
import { internalToken, kick, noteOrigin, recommend, textSegments } from './pipeline.js';
import { applyRetention, retentionReport } from './retention.js';
import { getSettings, keyFor, keyStates, llmEngine, notePlatformToken, patchSettings, resolvedEngines, saveKey, type Engine } from './settings.js';
import { testStt } from './stt.js';

const VERSION = '2.0.0';
const r = new Router();

const keep = (p: Promise<unknown>) => {
  const safe = p.catch((e) => console.error('[earshot] background job failed:', e));
  if (CLOUD) waitUntil(safe);
};

const LENGTHS = new Set(['brief', 'standard', 'detailed']);
function cleanOptions(o: unknown): DocOptions {
  const v = (o ?? {}) as Record<string, unknown>;
  const out: DocOptions = {};
  if (typeof v.citations === 'boolean') out.citations = v.citations;
  if (typeof v.length === 'string' && LENGTHS.has(v.length)) out.length = v.length as DocOptions['length'];
  if (typeof v.language === 'string') out.language = v.language.slice(0, 10);
  if (typeof v.instructions === 'string' && v.instructions.trim()) out.instructions = v.instructions.slice(0, 4000);
  return out;
}

// ---- health and sign-in -------------------------------------------------------

r.on(
  'GET',
  '/api/health',
  async () => {
    let database = false;
    try {
      await q.get('SELECT 1');
      database = true;
    } catch {
      database = false;
    }
    const h: Health = { database, ffmpeg: Boolean(await ffmpeg()), cloud: CLOUD, version: VERSION, sealedWithEnvSecret: Boolean(process.env.EARSHOT_SECRET) };
    return json(h);
  },
  true,
);

r.on(
  'GET',
  '/api/auth/status',
  async (c) => {
    if (!DB_CONFIGURED) return json({ signedIn: false, needsSetup: false, error: 'The database is not connected to this deployment.' });
    return json({ signedIn: await auth.isSignedIn(c.req), needsSetup: await auth.needsSetup() });
  },
  true,
);

r.on('POST', '/api/auth/setup', async (c) => json({ ok: true }, 200, { 'set-cookie': await auth.setup(c.req, (await c.body()).passcode) }), true);
r.on('POST', '/api/auth/login', async (c) => json({ ok: true }, 200, { 'set-cookie': await auth.login(c.req, (await c.body()).passcode) }), true);
r.on('POST', '/api/auth/logout', async (c) => json({ ok: true }, 200, { 'set-cookie': await auth.logout(c.req) }), true);
r.on('POST', '/api/auth/passcode', async (c) => {
  const b = await c.body();
  return json({ ok: true }, 200, { 'set-cookie': await auth.changePasscode(c.req, b.current, b.next) });
});

// ---- notes ----------------------------------------------------------------------

r.on('GET', '/api/notes', async (c) => {
  const p = c.url.searchParams;
  // The audio-retention rule rides along on the note list (at most every six hours).
  await applyRetention().catch((err) => console.error('retention', err));
  return json(await listNotes({ folder: p.get('folder'), q: p.get('q') ?? '', trash: p.get('trash') === '1', starred: p.get('starred') === '1' }));
});

r.on('POST', '/api/notes', async (c) => {
  const b = await c.body();
  const kind = b.kind === 'text' ? 'text' : b.kind === 'import' ? 'import' : 'recording';
  const s = await getSettings();
  const id = newId();
  const at = now();
  const template = typeof b.template === 'string' ? b.template : s.autoTemplate;
  const title = String(b.title ?? '').slice(0, 200);
  const context = String(b.context ?? '').slice(0, 4000);
  const folder = typeof b.folderId === 'string' && b.folderId ? b.folderId : null;
  const language = typeof b.language === 'string' && b.language ? b.language.slice(0, 10) : s.stt.language || null;
  if (kind === 'text') {
    const text = String(b.text ?? '');
    if (text.trim().length < 20) throw new HttpError(400, 'Paste at least a few sentences.');
    if (text.length > 1_000_000) throw new HttpError(413, 'That text is too long (the limit is about 150,000 words).');
    const segs = textSegments(text);
    const speakers = Object.fromEntries([...new Set(segs.map((g) => g.spk).filter(Boolean))].map((k) => [k, k]));
    await q.run(
      `INSERT INTO es_notes (id, title, kind, status, stage, folder_id, segments, speakers, search_text, context, auto_template, language, created_at, updated_at)
       VALUES (?, ?, 'text', 'processing', 'title', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      title,
      folder,
      JSON.stringify(segs),
      JSON.stringify(speakers),
      searchText(segs),
      context,
      template,
      language,
      at,
      at,
    );
    await kick(id, keep);
  } else {
    await q.run(
      `INSERT INTO es_notes (id, title, kind, status, stage, folder_id, mime, filename, context, auto_template, language, created_at, updated_at)
       VALUES (?, ?, ?, 'recording', 'prepare', ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      title,
      kind,
      folder,
      String(b.mime ?? '').slice(0, 100),
      String(b.filename ?? '').slice(0, 200),
      context,
      template,
      language,
      at,
      at,
    );
  }
  return json(await getNote(id), 201);
});

r.on('GET', '/api/notes/:id', async (c) => {
  const n = await noteRow(c.params.id);
  if (n.status === 'processing') await kick(n.id, keep);
  return json(await getNote(c.params.id));
});

r.on('PATCH', '/api/notes/:id', async (c) => {
  const b = await c.body();
  const n = await noteRow(c.params.id);
  const sets: string[] = [];
  const args: unknown[] = [];
  const set = (col: string, v: unknown) => {
    sets.push(`${col} = ?`);
    args.push(v);
  };
  if (typeof b.title === 'string') set('title', b.title.slice(0, 200));
  if (typeof b.context === 'string') set('context', b.context.slice(0, 4000));
  if (typeof b.starred === 'boolean') set('starred', b.starred);
  if (typeof b.audioHold === 'boolean') set('audio_hold', b.audioHold);
  if (typeof b.template === 'string' && n.status === 'recording') set('auto_template', b.template.slice(0, 80));
  if (b.folderId === null || typeof b.folderId === 'string') set('folder_id', b.folderId || null);
  if (b.speakers && typeof b.speakers === 'object') {
    const clean = Object.fromEntries(Object.entries(b.speakers as Record<string, unknown>).map(([k, v]) => [k.slice(0, 8), String(v ?? '').slice(0, 80)]));
    set('speakers', JSON.stringify(clean));
  }
  if (Array.isArray(b.bookmarks)) {
    const marks: Bookmark[] = (b.bookmarks as Bookmark[]).slice(0, 500).map((m) => ({ at: Number(m.at) || 0, label: m.label ? String(m.label).slice(0, 120) : undefined }));
    set('bookmarks', JSON.stringify(marks));
  }
  if (sets.length) await q.run(`UPDATE es_notes SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...args, now(), c.params.id);
  return json(await getNote(c.params.id));
});

r.on('DELETE', '/api/notes/:id', async (c) => {
  const id = c.params.id;
  if (c.url.searchParams.get('forever') === '1') {
    await deleteAudio(id);
    await q.run('DELETE FROM es_docs WHERE note_id = ?', id);
    await q.run('DELETE FROM es_chat WHERE note_id = ?', id);
    await q.run('DELETE FROM es_notes WHERE id = ?', id);
  } else {
    await q.run('UPDATE es_notes SET trashed_at = ?, updated_at = ? WHERE id = ?', now(), now(), id);
  }
  return json({ ok: true });
});

r.on('POST', '/api/notes/:id/restore', async (c) => {
  await q.run('UPDATE es_notes SET trashed_at = NULL, updated_at = ? WHERE id = ?', now(), c.params.id);
  return json(await getNote(c.params.id));
});

r.on('DELETE', '/api/trash', async () => {
  const rows = await q.all('SELECT id FROM es_notes WHERE trashed_at IS NOT NULL');
  for (const row of rows) {
    await deleteAudio(row.id);
    await q.run('DELETE FROM es_docs WHERE note_id = ?', row.id);
    await q.run('DELETE FROM es_chat WHERE note_id = ?', row.id);
  }
  await q.run('DELETE FROM es_notes WHERE trashed_at IS NOT NULL');
  return json({ ok: true, deleted: rows.length });
});

r.on('PUT', '/api/notes/:id/parts/:seq', async (c) => {
  const seq = Number(c.params.seq);
  if (!Number.isInteger(seq) || seq < 0 || seq > 100_000) throw new HttpError(400, 'Bad part number.');
  const n = await noteRow(c.params.id);
  if (n.status !== 'recording' && n.status !== 'error') throw new HttpError(409, 'This recording is already finished.');
  const data = new Uint8Array(await c.req.arrayBuffer());
  if (data.byteLength > MAX_PART) throw new HttpError(413, 'That part is too large.');
  await putPart(n.id, seq, data);
  return json({ ok: true, seq });
});

r.on('GET', '/api/notes/:id/parts', async (c) => json({ seqs: await partSeqs(c.params.id) }));

r.on('POST', '/api/notes/:id/finish', async (c) => {
  const b = await c.body();
  const n = await noteRow(c.params.id);
  if (n.status === 'processing' || n.status === 'ready') return json(await getNote(n.id));
  const have = await partSeqs(n.id);
  let count = Number(b.parts);
  if (b.force || !Number.isInteger(count) || count <= 0) {
    // Use whatever arrived, up to the first gap.
    count = 0;
    while (have[count] === count) count++;
  } else {
    const set = new Set(have);
    const missing: number[] = [];
    for (let i = 0; i < count; i++) if (!set.has(i)) missing.push(i);
    if (missing.length) return json({ missing }, 409);
  }
  if (!count) throw new HttpError(400, 'No audio arrived for this recording.');
  const marks = Array.isArray(b.bookmarks) ? JSON.stringify((b.bookmarks as Bookmark[]).slice(0, 500)) : n.bookmarks;
  await q.run(
    `UPDATE es_notes SET status = 'processing', stage = 'prepare', error = NULL, src_parts = ?, lease_until = 0, job = NULL,
       duration_sec = ?, bookmarks = ?, updated_at = ? WHERE id = ?`,
    count,
    Number(b.durationSec) || 0,
    marks,
    now(),
    n.id,
  );
  await kick(n.id, keep);
  return json(await getNote(n.id));
});

r.on('POST', '/api/notes/:id/retry', async (c) => {
  const n = await noteRow(c.params.id);
  if (n.status !== 'error') return json(await getNote(n.id));
  let stage = n.stage ?? 'prepare';
  if (stage === 'prepare' && !(await partSeqs(n.id)).length && Number(n.audio_bytes) > 0) stage = 'transcribe';
  await q.run(`UPDATE es_notes SET status = 'processing', stage = ?, error = NULL, lease_until = 0, updated_at = ? WHERE id = ?`, stage, now(), n.id);
  await kick(n.id, keep);
  return json(await getNote(n.id));
});

r.on('POST', '/api/notes/:id/retranscribe', async (c) => {
  const b = await c.body();
  const n = await noteRow(c.params.id);
  if (!Number(n.audio_bytes)) throw new HttpError(400, 'This note has no audio to transcribe.');
  const provider = typeof b.provider === 'string' && providerById(b.provider)?.transcribes ? b.provider : null;
  const language = typeof b.language === 'string' ? b.language.slice(0, 10) || null : n.language;
  await q.run(
    `UPDATE es_notes SET status = 'processing', stage = 'transcribe', error = NULL, lease_until = 0, job = NULL, stt_override = ?, language = ?, auto_template = '', updated_at = ? WHERE id = ?`,
    provider,
    language,
    now(),
    n.id,
  );
  await kick(n.id, keep);
  return json(await getNote(n.id));
});

r.on(
  'POST',
  '/api/internal/continue/:id',
  async (c) => {
    if (c.req.headers.get('x-earshot-internal') !== (await internalToken())) throw new HttpError(403, 'Not allowed.');
    await kick(c.params.id, keep);
    return json({ ok: true });
  },
  true,
);

r.on('PATCH', '/api/notes/:id/segments/:i', async (c) => {
  const b = await c.body();
  const n = await noteRow(c.params.id);
  const segs = JSON.parse(n.segments) as Segment[];
  const i = Number(c.params.i);
  if (!segs[i]) throw new HttpError(404, 'That line was not found.');
  if (typeof b.t === 'string') segs[i].t = b.t.slice(0, 5000);
  if (typeof b.spk === 'string') segs[i].spk = b.spk.slice(0, 8) || undefined;
  await q.run('UPDATE es_notes SET segments = ?, search_text = ?, updated_at = ? WHERE id = ?', JSON.stringify(segs), searchText(segs), now(), n.id);
  return json({ ok: true, segment: segs[i] });
});

r.on('GET', '/api/notes/:id/audio', async (c) => {
  const n = await noteRow(c.params.id);
  const dl = c.url.searchParams.get('download') === '1' ? fileName(n.title || 'Earshot recording', 'mp3') : undefined;
  return audioResponse(c.req, n.id, Number(n.audio_bytes ?? 0), dl);
});

r.on('DELETE', '/api/notes/:id/audio', async (c) => {
  await deleteAudio(c.params.id);
  await q.run('UPDATE es_notes SET audio_bytes = 0, audio_removed_at = ?, updated_at = ? WHERE id = ?', now(), now(), c.params.id);
  return json(await getNote(c.params.id));
});

r.on('GET', '/api/notes/:id/export', async (c) => {
  const note = await getNote(c.params.id);
  const format = c.url.searchParams.get('format') ?? 'md';
  const docId = c.url.searchParams.get('doc');
  const title = note.title || 'Earshot note';
  let body: string;
  let ext = format;
  let type = 'text/plain; charset=utf-8';
  if (docId) {
    const d = note.docs.find((x) => x.id === docId);
    if (!d) throw new HttpError(404, 'That document was not found.');
    body = `# ${d.title}\n\n_${title} · ${new Date(note.createdAt).toLocaleDateString('en-US', { dateStyle: 'long' })}_\n\n${d.body}\n`;
    ext = 'md';
    type = 'text/markdown; charset=utf-8';
    return new Response(body, { headers: { 'content-type': type, 'content-disposition': `attachment; filename="${fileName(`${title} - ${d.title}`, ext)}"` } });
  }
  if (format === 'srt') body = toSrt(note.segments, note.speakers);
  else if (format === 'vtt') {
    body = toVtt(note.segments, note.speakers);
    type = 'text/vtt; charset=utf-8';
  } else if (format === 'txt') body = `${title}\n\n${transcriptText(note.segments, note.speakers, note.kind !== 'text')}\n`;
  else {
    ext = 'md';
    type = 'text/markdown; charset=utf-8';
    const docs = note.docs.filter((d) => d.status === 'ready').map((d) => `## ${d.title}\n\n${d.body.replace(/^## /gm, '### ')}`);
    body = `# ${title}\n\n${docs.join('\n\n')}${docs.length ? '\n\n' : ''}## Transcript\n\n${transcriptText(note.segments, note.speakers, note.kind !== 'text')
      .split('\n')
      .join('\n\n')}\n`;
  }
  return new Response(body, { headers: { 'content-type': type, 'content-disposition': `attachment; filename="${fileName(title, ext)}"` } });
});

// ---- documents ----------------------------------------------------------------

r.on('POST', '/api/notes/:id/docs', async (c) => {
  const b = await c.body();
  const n = await noteRow(c.params.id);
  if (!promptNote(n).segments.length) throw new HttpError(409, 'This note has no transcript yet.');
  return json(await createDoc(n.id, String(b.templateId ?? 'summary'), cleanOptions(b.options)), 201);
});

r.on('GET', '/api/notes/:id/recommend', async (c) => json(await recommend(c.params.id)));

r.on('GET', '/api/notes/:id/prompt', async (c) => {
  const n = await noteRow(c.params.id);
  const p = c.url.searchParams;
  const s = await getSettings();
  const t = await getTemplate(p.get('template') ?? 'summary');
  const o = cleanOptions({ citations: p.get('citations') ? p.get('citations') === '1' : undefined, length: p.get('length') ?? undefined, language: p.get('language') ?? undefined, instructions: p.get('instructions') ?? undefined });
  const prompt = documentPrompt(t, promptNote(n), { citations: o.citations ?? s.citations, length: o.length ?? s.length, language: o.language ?? s.docLanguage, instructions: o.instructions }, s.aboutMe);
  return json({ text: copyablePrompt(prompt) });
});

r.on('GET', '/api/docs/:id/stream', async (c) => {
  const id = c.params.id;
  return sse(async (send) => {
    const d = docFrom(await docRow(id));
    if (d.status !== 'writing') return send({ type: 'done', doc: d });
    if (await claim(id)) {
      const done = await writeDoc(id, (text) => send({ type: 'delta', text }));
      return send({ type: 'done', doc: done });
    }
    // Someone else is writing it: follow the saved text.
    let last = '';
    const stop = Date.now() + 280_000;
    while (Date.now() < stop) {
      const cur = docFrom(await docRow(id));
      if (cur.body !== last) {
        last = cur.body;
        send({ type: 'body', body: cur.body });
      }
      if (cur.status !== 'writing') return send({ type: 'done', doc: cur });
      if (Date.parse(cur.updatedAt) < Date.now() - 45_000 && (await claim(id))) {
        const done = await writeDoc(id, (text) => send({ type: 'delta', text }));
        return send({ type: 'done', doc: done });
      }
      await new Promise((res) => setTimeout(res, 900));
    }
  }, keep);
});

r.on('POST', '/api/docs/:id/regenerate', async (c) => {
  const b = await c.body();
  await resetDoc(c.params.id, b.options ? cleanOptions(b.options) : undefined);
  return json(docFrom(await docRow(c.params.id)));
});

r.on('POST', '/api/docs/:id/translate', async (c) => {
  const b = await c.body();
  const src = docFrom(await docRow(c.params.id));
  const language = String(b.language ?? '').slice(0, 10);
  if (!language) throw new HttpError(400, 'Choose a language.');
  const { languageName } = await import('../shared/providers.js');
  const d = await createDoc(src.noteId, src.templateId, { ...src.options, language, translateOf: src.id }, `${src.title} (${languageName(language)})`);
  return json(d, 201);
});

r.on('PATCH', '/api/docs/:id', async (c) => {
  const b = await c.body();
  await docRow(c.params.id);
  if (typeof b.body === 'string') await q.run('UPDATE es_docs SET body = ?, updated_at = ? WHERE id = ?', b.body.slice(0, 500_000), now(), c.params.id);
  if (typeof b.title === 'string') await q.run('UPDATE es_docs SET title = ?, updated_at = ? WHERE id = ?', b.title.slice(0, 200), now(), c.params.id);
  return json(docFrom(await docRow(c.params.id)));
});

r.on('DELETE', '/api/docs/:id', async (c) => {
  await q.run('DELETE FROM es_docs WHERE id = ?', c.params.id);
  return json({ ok: true });
});

// ---- ask --------------------------------------------------------------------------

r.on('GET', '/api/notes/:id/chat', async (c) => json(await chatHistory(c.params.id)));

r.on('DELETE', '/api/notes/:id/chat', async (c) => {
  await q.run('DELETE FROM es_chat WHERE note_id = ?', c.params.id);
  return json({ ok: true });
});

r.on('POST', '/api/notes/:id/chat', async (c) => {
  const b = await c.body();
  const text = String(b.message ?? '').trim().slice(0, 8000);
  if (!text) throw new HttpError(400, 'Type a question first.');
  const n = await noteRow(c.params.id);
  const pn = promptNote(n);
  if (!pn.segments.length) throw new HttpError(409, 'This note has no transcript yet.');
  const engine = await llmEngine();
  const s = await getSettings();
  const history = (await chatHistory(n.id)).slice(-20);
  await q.run('INSERT INTO es_chat (id, note_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)', newId(), n.id, 'user', text, now());
  return sse(async (send) => {
    let answer = '';
    try {
      for await (const piece of stream(engine, chatSystem(pn, s.aboutMe), [...history.map((m) => ({ role: m.role, content: m.content })), { role: 'user', content: text }], { maxTokens: 4000 })) {
        answer += piece;
        send({ type: 'delta', text: piece });
      }
    } finally {
      if (answer.trim()) await q.run('INSERT INTO es_chat (id, note_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)', newId(), n.id, 'assistant', answer.trim(), now());
    }
    send({ type: 'done' });
  }, keep);
});

// ---- templates ------------------------------------------------------------------

function cleanTemplate(b: Partial<Template>, idIn?: string): Template {
  const sections = Array.isArray(b.sections) ? b.sections : [];
  if (!String(b.name ?? '').trim()) throw new HttpError(400, 'Give the template a name.');
  if (!sections.length) throw new HttpError(400, 'Add at least one section.');
  const formats = new Set(['prose', 'bullets', 'numbered', 'table', 'keyvalue', 'checklist', 'quotes', 'timeline']);
  const cats = new Set(CATEGORIES.map((x) => x.id));
  return {
    id: idIn ?? `my-${newId(8).toLowerCase()}`,
    name: String(b.name).trim().slice(0, 80),
    emoji: String(b.emoji ?? '📄').slice(0, 8),
    category: cats.has(b.category as never) ? (b.category as Template['category']) : 'everyday',
    tagline: String(b.tagline ?? '').slice(0, 120),
    whenToUse: String(b.whenToUse ?? '').slice(0, 600),
    role: String(b.role ?? 'A careful, experienced professional.').slice(0, 1200),
    goal: String(b.goal ?? 'A useful, accurate document.').slice(0, 800),
    rules: Array.isArray(b.rules) ? b.rules.map((x) => String(x).slice(0, 600)).slice(0, 10) : undefined,
    citations: b.citations === false ? false : undefined,
    headings: b.headings === false ? false : undefined,
    sections: sections.slice(0, 15).map((x) => ({
      title: String(x.title ?? 'Section').slice(0, 100),
      format: formats.has(x.format) ? x.format : 'bullets',
      instruction: String(x.instruction ?? '').slice(0, 1500),
    })),
    custom: true,
  };
}

r.on('GET', '/api/templates', async () => {
  const fav = await q.all('SELECT template_id FROM es_favorites');
  return json({ custom: await customTemplates(), favorites: fav.map((f) => f.template_id) });
});

r.on('POST', '/api/templates', async (c) => {
  const t = cleanTemplate(await c.body());
  await q.run('INSERT INTO es_templates (id, data, updated_at) VALUES (?, ?, ?)', t.id, JSON.stringify(t), now());
  return json(t, 201);
});

r.on('PUT', '/api/templates/:id', async (c) => {
  if (!c.params.id.startsWith('my-')) throw new HttpError(400, 'Built-in templates cannot be changed. Duplicate it instead.');
  const t = cleanTemplate(await c.body(), c.params.id);
  await q.run('INSERT INTO es_templates (id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at', t.id, JSON.stringify(t), now());
  return json(t);
});

r.on('DELETE', '/api/templates/:id', async (c) => {
  await q.run('DELETE FROM es_templates WHERE id = ?', c.params.id);
  await q.run('DELETE FROM es_favorites WHERE template_id = ?', c.params.id);
  return json({ ok: true });
});

r.on('POST', '/api/templates/:id/favorite', async (c) => {
  const b = await c.body();
  if (b.on) await q.run('INSERT OR IGNORE INTO es_favorites (template_id) VALUES (?)', c.params.id);
  else await q.run('DELETE FROM es_favorites WHERE template_id = ?', c.params.id);
  return json({ ok: true });
});

r.on('POST', '/api/templates/generate', async (c) => {
  const b = await c.body();
  const description = String(b.description ?? '').trim().slice(0, 3000);
  if (description.length < 10) throw new HttpError(400, 'Describe the document you want in a sentence or two.');
  const engine = await llmEngine();
  const raw = await complete(engine, TEMPLATE_SYSTEM, [{ role: 'user', content: `Design a template for this:\n\n${description}` }], { maxTokens: 3000 });
  const m = /\{[\s\S]*\}/.exec(raw);
  try {
    const t = cleanTemplate(JSON.parse(m?.[0] ?? ''));
    return json({ ...t, id: '' });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, 'The model returned a template that could not be read. Try again.');
  }
});

// ---- folders --------------------------------------------------------------------

r.on('GET', '/api/folders', async () => {
  const rows = await q.all(
    `SELECT f.id, f.name, (SELECT COUNT(*) FROM es_notes n WHERE n.folder_id = f.id AND n.trashed_at IS NULL) AS count FROM es_folders f ORDER BY f.name COLLATE NOCASE`,
  );
  return json(rows.map((x) => ({ id: x.id, name: x.name, count: Number(x.count) })));
});

r.on('POST', '/api/folders', async (c) => {
  const name = String((await c.body()).name ?? '').trim().slice(0, 80);
  if (!name) throw new HttpError(400, 'Name the folder.');
  const fid = newId();
  await q.run('INSERT INTO es_folders (id, name, created_at) VALUES (?, ?, ?)', fid, name, now());
  return json({ id: fid, name, count: 0 }, 201);
});

r.on('PATCH', '/api/folders/:id', async (c) => {
  const name = String((await c.body()).name ?? '').trim().slice(0, 80);
  if (!name) throw new HttpError(400, 'Name the folder.');
  await q.run('UPDATE es_folders SET name = ? WHERE id = ?', name, c.params.id);
  return json({ ok: true });
});

r.on('DELETE', '/api/folders/:id', async (c) => {
  await q.run('UPDATE es_notes SET folder_id = NULL WHERE folder_id = ?', c.params.id);
  await q.run('DELETE FROM es_folders WHERE id = ?', c.params.id);
  return json({ ok: true });
});

// ---- imports ----------------------------------------------------------------------

r.on('POST', '/api/import/url', async (c) => {
  const b = await c.body();
  const url = String(b.url ?? '').trim();
  if (!/^https?:\/\//i.test(url)) throw new HttpError(400, 'Paste a link that starts with https://');
  if (/youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|instagram\.com/i.test(url)) {
    throw new HttpError(400, 'Video sites do not allow direct downloads. Download the file first, then import it.');
  }
  const s = await getSettings();
  const id = newId();
  const at = now();
  await q.run(
    `INSERT INTO es_notes (id, title, kind, status, stage, source_url, folder_id, context, auto_template, language, created_at, updated_at)
     VALUES (?, ?, 'import', 'processing', 'download', ?, ?, ?, ?, ?, ?, ?)`,
    id,
    String(b.title ?? '').slice(0, 200),
    url.slice(0, 2000),
    typeof b.folderId === 'string' && b.folderId ? b.folderId : null,
    String(b.context ?? '').slice(0, 4000),
    typeof b.template === 'string' ? b.template : s.autoTemplate,
    s.stt.language || null,
    at,
    at,
  );
  await kick(id, keep);
  return json(await getNote(id), 201);
});

// ---- settings ---------------------------------------------------------------------

r.on('GET', '/api/settings', async () => {
  return json({
    settings: await getSettings(),
    keys: await keyStates(),
    resolved: await resolvedEngines(),
    cloud: CLOUD,
    passcodeResetOn: auth.resetVariableSet(),
  });
});

// ---- audio retention --------------------------------------------------------------

const retentionDays = (v: unknown) => {
  const days = Number(v);
  if (![0, 30, 90, 180, 365].includes(days)) throw new HttpError(400, 'Choose 0, 30, 90, 180 or 365 days.');
  return days;
};

/** What a rule would delete, before it is saved. */
r.on('GET', '/api/retention', async (c) => json(await retentionReport(retentionDays(c.url.searchParams.get('days') ?? 0))));

/** Save the rule and apply it at once. */
r.on('POST', '/api/retention', async (c) => {
  const days = retentionDays((await c.body()).days);
  const settings = await patchSettings({ audioRetentionDays: days });
  const removed = await applyRetention(true);
  return json({ settings, removed, report: await retentionReport(days) });
});

r.on('PATCH', '/api/settings', async (c) => json(await patchSettings((await c.body()) as Partial<Settings>)));

r.on('PUT', '/api/settings/keys', async (c) => {
  const b = await c.body();
  await saveKey(String(b.provider ?? ''), b.key === null ? null : String(b.key ?? ''));
  return json({ keys: await keyStates(), resolved: await resolvedEngines() });
});

async function engineFor(provider: ProviderId, kind: 'llm' | 'stt'): Promise<Engine> {
  const p = providerById(provider);
  if (!p) throw new HttpError(400, 'Unknown service.');
  const s = await getSettings();
  const k = await keyFor(provider);
  if (!k && provider !== 'custom') throw new HttpError(424, `Add a key for ${p.name} first.`);
  const chosen = kind === 'llm' ? (s.llm.provider === provider ? s.llm.model : '') : s.stt.provider === provider ? s.stt.model : '';
  const model = chosen || (kind === 'llm' ? p.defaultModel : p.defaultSttModel) || '';
  return { provider, model, key: k?.key ?? '', source: k?.source ?? 'env', baseUrl: provider === 'custom' ? s.customBaseUrl : p.baseUrl };
}

r.on('POST', '/api/settings/test', async (c) => {
  const b = await c.body();
  const provider = String(b.provider ?? '') as ProviderId;
  const p = providerById(provider);
  if (!p) throw new HttpError(400, 'Unknown service.');
  const kind: 'llm' | 'stt' = b.kind === 'stt' || !p.writes ? 'stt' : 'llm';
  const started = Date.now();
  try {
    const e = await engineFor(provider, kind);
    if (!e.model) throw new HttpError(400, `Choose a model for ${p.name} first.`);
    if (kind === 'llm') {
      await complete(e, 'You are a connection test. Reply with the single word OK.', [{ role: 'user', content: 'Reply with OK.' }], { maxTokens: 20 });
    } else {
      const dir = await workDir('test');
      try {
        await testStt(e, await silentSample(), dir);
      } finally {
        await cleanup(dir);
      }
    }
    return json({ ok: true, message: `${p.name} works (${e.model}, ${((Date.now() - started) / 1000).toFixed(1)} s).` });
  } catch (err) {
    const msg = err instanceof ProviderError || err instanceof HttpError ? err.message : `Test failed: ${(err as Error).message}`;
    return json({ ok: false, message: msg });
  }
});

r.on('GET', '/api/models', async (c) => {
  const provider = String(c.url.searchParams.get('provider') ?? '') as ProviderId;
  const kind = c.url.searchParams.get('kind') === 'stt' ? 'stt' : 'llm';
  const p = providerById(provider);
  if (!p) throw new HttpError(400, 'Unknown service.');
  if (provider !== 'gateway' && kind === 'stt' && !['openai', 'groq', 'mistral', 'google'].includes(provider)) return json({ models: p.sttModels ?? [] });
  try {
    const e = provider === 'gateway' ? { provider, model: '', key: '', source: 'env' as const } : await engineFor(provider, kind);
    return json({ models: await listModels(e, kind) });
  } catch (err) {
    return json({ models: kind === 'stt' ? (p.sttModels ?? []) : [p.defaultModel].filter(Boolean), error: (err as Error).message });
  }
});

r.on('GET', '/api/providers', async () => json(PROVIDERS));

// ---- entry ----------------------------------------------------------------------

export async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  notePlatformToken(req);
  noteOrigin(req);
  try {
    const m = r.match(req.method, url.pathname);
    if (!m) throw new HttpError(404, 'Not found.');
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.get('x-earshot') !== '1' && !url.pathname.startsWith('/api/internal/')) {
      throw new HttpError(403, 'Request refused.');
    }
    if (!m.route.open) {
      if (!DB_CONFIGURED) throw new HttpError(503, 'The database is not connected to this deployment.');
      if (!(await auth.isSignedIn(req))) throw new HttpError(401, 'Please sign in.');
    }
    return await m.route.handler(makeCtx(req, m.params) as Ctx);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status);
    if (err instanceof ProviderError) return json({ error: err.message }, 502);
    console.error('[earshot]', req.method, url.pathname, err);
    return json({ error: 'Something went wrong on the server. Try again.' }, 500);
  }
}
