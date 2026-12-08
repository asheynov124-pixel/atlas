// Writing documents. A document row is claimed by whoever starts writing it
// (the pipeline, or the page that opened its stream); anyone else watching
// follows along from the saved text, so a closed tab never loses work.
import { documentPrompt, translatePrompt } from '../shared/prompts.js';
import type { Doc, DocOptions } from '../shared/types.js';
import { now, q } from './db.js';
import { HttpError } from './http.js';
import { stream } from './llm.js';
import { docFrom, getTemplate, noteRow, promptNote } from './notes.js';
import { getSettings, llmEngine } from './settings.js';

const STALE_MS = 45_000;

export async function docRow(id: string) {
  const r = await q.get('SELECT * FROM es_docs WHERE id = ?', id);
  if (!r) throw new HttpError(404, 'That document was not found.');
  return r;
}

/** Claims an unstarted or abandoned document. True when this caller should write it. */
export async function claim(id: string): Promise<boolean> {
  const stale = new Date(Date.now() - STALE_MS).toISOString();
  const r = await q.run(
    `UPDATE es_docs SET model = '…', updated_at = ? WHERE id = ? AND status = 'writing' AND (model IS NULL OR updated_at < ?)`,
    now(),
    id,
    stale,
  );
  return r.rowsAffected === 1;
}

export async function createDoc(noteId: string, templateId: string, options: DocOptions = {}, title?: string): Promise<Doc> {
  const t = await getTemplate(templateId);
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
  const at = now();
  await q.run(
    `INSERT INTO es_docs (id, note_id, template_id, title, body, status, model, error, options, created_at, updated_at)
     VALUES (?, ?, ?, ?, '', 'writing', NULL, NULL, ?, ?, ?)`,
    id,
    noteId,
    t.id,
    title ?? t.name,
    JSON.stringify(options),
    at,
    at,
  );
  await q.run('UPDATE es_notes SET updated_at = ? WHERE id = ?', at, noteId);
  return docFrom(await docRow(id));
}

/** Writes a claimed document, saving as it goes. `onDelta` receives each new piece of text. */
export async function writeDoc(id: string, onDelta?: (text: string) => void): Promise<Doc> {
  const d = docFrom(await docRow(id));
  let body = '';
  let lastSave = Date.now();
  try {
    const engine = await llmEngine();
    await q.run('UPDATE es_docs SET model = ?, updated_at = ? WHERE id = ?', `${engine.provider}:${engine.model}`, now(), id);
    let system: string;
    let user: string;
    if (d.options.translateOf) {
      const src = docFrom(await docRow(d.options.translateOf));
      ({ system, user } = translatePrompt(src.body, d.options.language ?? 'en'));
    } else {
      const note = await noteRow(d.noteId);
      const s = await getSettings();
      const t = await getTemplate(d.templateId);
      const opts = {
        citations: d.options.citations ?? s.citations,
        length: d.options.length ?? s.length,
        language: d.options.language ?? s.docLanguage,
        instructions: d.options.instructions,
      };
      const pn = promptNote(note);
      if (!pn.segments.length) throw new Error('This note has no transcript yet.');
      ({ system, user } = documentPrompt(t, pn, opts, s.aboutMe));
    }
    for await (const piece of stream(engine, system, [{ role: 'user', content: user }], { maxTokens: 16000 })) {
      body += piece;
      onDelta?.(piece);
      if (Date.now() - lastSave > 1500) {
        lastSave = Date.now();
        await q.run('UPDATE es_docs SET body = ?, updated_at = ? WHERE id = ?', body, now(), id);
      }
    }
    body = tidyBody(body);
    await q.run(`UPDATE es_docs SET body = ?, status = 'ready', error = NULL, updated_at = ? WHERE id = ?`, body, now(), id);
  } catch (err) {
    await q.run(`UPDATE es_docs SET body = ?, status = 'error', error = ?, updated_at = ? WHERE id = ?`, body, (err as Error).message, now(), id);
  }
  return docFrom(await docRow(id));
}

/** Models sometimes wrap Markdown in a code fence or add a title; remove both. */
export function tidyBody(body: string): string {
  let b = body.trim();
  const fence = /^```(?:markdown|md)?\n([\s\S]*?)\n```$/.exec(b);
  if (fence) b = fence[1].trim();
  b = b.replace(/^# [^\n]+\n+(?=## )/, '');
  return b;
}

export async function resetDoc(id: string, options?: DocOptions) {
  const d = docFrom(await docRow(id));
  await q.run(
    `UPDATE es_docs SET body = '', status = 'writing', model = NULL, error = NULL, options = ?, updated_at = ? WHERE id = ?`,
    JSON.stringify({ ...d.options, ...(options ?? {}) }),
    now(),
    id,
  );
}
