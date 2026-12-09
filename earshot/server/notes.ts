// Reading and writing notes, documents and chat.
import type { PromptNote } from '../shared/prompts.js';
import { builtinTemplate, TEMPLATES, type Template } from '../shared/templates/index.js';
import type { ChatMessage, Doc, DocOptions, Note, NoteSummary, Segment } from '../shared/types.js';
import { q, type Row } from './db.js';
import { HttpError } from './http.js';

const json = <T>(v: unknown, fallback: T): T => {
  if (typeof v !== 'string' || !v) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};

const SUMMARY_COLS = `n.id, n.title, n.kind, n.status, n.stage, n.error, n.folder_id, n.starred, n.duration_sec,
  n.created_at, n.updated_at, n.trashed_at, substr(n.search_text, 1, 220) AS preview,
  (SELECT COUNT(*) FROM es_docs d WHERE d.note_id = n.id) AS doc_count`;

function summary(r: Row): NoteSummary {
  return {
    id: r.id,
    title: r.title,
    kind: r.kind,
    status: r.status,
    stage: r.stage ?? null,
    error: r.error ?? null,
    folderId: r.folder_id ?? null,
    starred: Boolean(r.starred),
    durationSec: Number(r.duration_sec ?? 0),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    trashedAt: r.trashed_at ?? null,
    preview: String(r.preview ?? '').replace(/\s+/g, ' ').trim(),
    docCount: Number(r.doc_count ?? 0),
  };
}

export function docFrom(r: Row): Doc {
  return {
    id: r.id,
    noteId: r.note_id,
    templateId: r.template_id,
    title: r.title,
    body: r.body ?? '',
    status: r.status,
    model: r.model ?? null,
    error: r.error ?? null,
    options: json<DocOptions>(r.options, {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function noteRow(id: string): Promise<Row> {
  const r = await q.get('SELECT * FROM es_notes WHERE id = ?', id);
  if (!r) throw new HttpError(404, 'That note was not found. It may have been deleted.');
  return r;
}

export async function getNote(id: string): Promise<Note> {
  const r = await q.get(`SELECT ${SUMMARY_COLS}, n.segments, n.speakers, n.bookmarks, n.context, n.engine, n.language, n.audio_bytes, n.audio_hold, n.audio_removed_at, n.src_parts FROM es_notes n WHERE n.id = ?`, id);
  if (!r) throw new HttpError(404, 'That note was not found. It may have been deleted.');
  const docs = (await q.all('SELECT * FROM es_docs WHERE note_id = ? ORDER BY created_at', id)).map(docFrom);
  return {
    ...summary(r),
    segments: json<Segment[]>(r.segments, []),
    speakers: json<Record<string, string>>(r.speakers, {}),
    bookmarks: json(r.bookmarks, []),
    context: r.context ?? '',
    engine: r.engine ?? null,
    language: r.language ?? null,
    hasAudio: Number(r.audio_bytes ?? 0) > 0,
    audioHold: Boolean(r.audio_hold),
    audioRemovedAt: r.audio_removed_at ?? null,
    srcParts: Number(r.src_parts ?? 0),
    docs,
  };
}

export async function listNotes(opts: { folder?: string | null; q?: string; trash?: boolean; starred?: boolean }): Promise<NoteSummary[]> {
  const where: string[] = [opts.trash ? 'n.trashed_at IS NOT NULL' : 'n.trashed_at IS NULL'];
  const args: unknown[] = [];
  if (opts.folder) {
    where.push('n.folder_id = ?');
    args.push(opts.folder);
  }
  if (opts.starred) where.push('n.starred = 1');
  if (opts.q?.trim()) {
    const like = `%${opts.q.trim().replace(/[%_]/g, (c) => `\\${c}`)}%`;
    where.push(`(n.title LIKE ? ESCAPE '\\' OR n.search_text LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM es_docs d WHERE d.note_id = n.id AND d.body LIKE ? ESCAPE '\\'))`);
    args.push(like, like, like);
  }
  const rows = await q.all(`SELECT ${SUMMARY_COLS} FROM es_notes n WHERE ${where.join(' AND ')} ORDER BY n.created_at DESC LIMIT 500`, ...args);
  return rows.map(summary);
}

export function searchText(segments: Segment[]): string {
  return segments.map((g) => g.t).join(' ').slice(0, 400_000);
}

export function promptNote(r: Row): PromptNote {
  return {
    title: r.title ?? '',
    createdAt: r.created_at,
    durationSec: Number(r.duration_sec ?? 0),
    segments: json<Segment[]>(r.segments, []),
    speakers: json<Record<string, string>>(r.speakers, {}),
    context: r.context ?? '',
    timed: r.kind !== 'text',
  };
}

// ---- templates ---------------------------------------------------------------

export async function customTemplates(): Promise<Template[]> {
  const rows = await q.all('SELECT data FROM es_templates ORDER BY updated_at DESC');
  return rows.map((r) => ({ ...json<Template>(r.data, {} as Template), custom: true })).filter((t) => t.id);
}

export async function getTemplate(id: string): Promise<Template> {
  const b = builtinTemplate(id);
  if (b) return b;
  const r = await q.get('SELECT data FROM es_templates WHERE id = ?', id);
  if (r) return { ...json<Template>(r.data, {} as Template), custom: true };
  throw new HttpError(404, 'That template no longer exists. Pick another.');
}

export async function allTemplates(): Promise<Template[]> {
  return [...(await customTemplates()), ...TEMPLATES];
}

// ---- chat ---------------------------------------------------------------------

export async function chatHistory(noteId: string): Promise<ChatMessage[]> {
  const rows = await q.all('SELECT id, role, content, created_at FROM es_chat WHERE note_id = ? ORDER BY created_at, rowid', noteId);
  return rows.map((r) => ({ id: r.id, role: r.role, content: r.content, createdAt: r.created_at }));
}
