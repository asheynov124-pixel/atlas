import { all, db, get, run, tx } from '../db.js';
import { HttpError, id as newId } from '../util.js';
import { blankContent, normalize, DOC_TYPES, type DocContent, type DocType } from './model.js';

/**
 * Documents live in the shared `documents` table; version history lives in a sibling
 * table this module owns (created lazily so it needs no shared migration).
 */
let ready = false;
function ensure() {
  if (ready) return;
  db().exec(`CREATE TABLE IF NOT EXISTS doc_versions (
    id TEXT PRIMARY KEY, doc_id TEXT NOT NULL, title TEXT, label TEXT, content TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS docv_doc ON doc_versions(doc_id, created_at);`);
  ready = true;
}

export interface DocRow {
  id: string;
  type: DocType;
  title: string;
  content: DocContent;
  created_at: number;
  updated_at: number;
}

const MAX_VERSIONS = 20;

function hydrate(r: any): DocRow {
  let content: any = {};
  try {
    content = JSON.parse(r.content);
  } catch {
    /* corrupt: fall back to blank */
  }
  return { ...r, content: normalize(r.type, content) };
}

export function listDocs(type?: string) {
  return type && DOC_TYPES.includes(type as DocType)
    ? all('SELECT id, type, title, created_at, updated_at FROM documents WHERE type = ? ORDER BY updated_at DESC', type)
    : all('SELECT id, type, title, created_at, updated_at FROM documents ORDER BY updated_at DESC');
}

export function getDoc(did: string): DocRow {
  const r = get('SELECT * FROM documents WHERE id = ?', did);
  if (!r) throw new HttpError(404, 'Document not found');
  return hydrate(r);
}

export function createDoc(type: DocType, title: string, content?: DocContent): DocRow {
  if (!DOC_TYPES.includes(type)) throw new HttpError(400, `Unknown document type "${type}"`);
  const did = newId('doc_');
  const now = Date.now();
  run(
    'INSERT INTO documents (id, type, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    did,
    type,
    title.slice(0, 200) || 'Untitled',
    JSON.stringify(content ?? blankContent(type)),
    now,
    now,
  );
  return getDoc(did);
}

/** Save content. `snapshot` records the previous content as a version first. */
export function saveDoc(did: string, patch: { title?: string; content?: unknown }, snapshot?: string): DocRow {
  ensure();
  const cur = getDoc(did);
  tx(() => {
    if (snapshot) {
      run(
        'INSERT INTO doc_versions (id, doc_id, title, label, content, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        newId('dv_'),
        did,
        cur.title,
        snapshot.slice(0, 200),
        JSON.stringify(cur.content),
        Date.now(),
      );
      const old = all<{ id: string }>('SELECT id FROM doc_versions WHERE doc_id = ? ORDER BY created_at DESC LIMIT -1 OFFSET ?', did, MAX_VERSIONS);
      for (const o of old) run('DELETE FROM doc_versions WHERE id = ?', o.id);
    }
    const content = patch.content !== undefined ? normalize(cur.type, patch.content) : cur.content;
    run(
      'UPDATE documents SET title = ?, content = ?, updated_at = ? WHERE id = ?',
      (patch.title ?? cur.title).slice(0, 200) || 'Untitled',
      JSON.stringify(content),
      Date.now(),
      did,
    );
  });
  return getDoc(did);
}

export function deleteDoc(did: string) {
  ensure();
  tx(() => {
    run('DELETE FROM documents WHERE id = ?', did);
    run('DELETE FROM doc_versions WHERE doc_id = ?', did);
  });
}

export function duplicateDoc(did: string): DocRow {
  const d = getDoc(did);
  return createDoc(d.type, `${d.title} (copy)`, d.content);
}

export function listVersions(did: string) {
  ensure();
  return all('SELECT id, title, label, created_at FROM doc_versions WHERE doc_id = ? ORDER BY created_at DESC', did);
}

export function restoreVersion(did: string, vid: string): DocRow {
  ensure();
  const v = get<{ content: string; title: string }>('SELECT content, title FROM doc_versions WHERE id = ? AND doc_id = ?', vid, did);
  if (!v) throw new HttpError(404, 'Version not found');
  return saveDoc(did, { content: JSON.parse(v.content), title: v.title }, 'Before restore');
}
