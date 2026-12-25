// Turso on Vercel, a SQLite file locally. Every table Earshot 2 owns starts
// with "es_" so it never collides with the first version's tables, which stay
// untouched in the same database.
import { mkdirSync } from 'node:fs';
import type { Client, InValue } from '@libsql/client';

export type Row = Record<string, any>;

let client: Client | null = null;
let ready: Promise<void> | null = null;

export const CLOUD = Boolean(process.env.VERCEL);
export const DB_CONFIGURED = Boolean(process.env.TURSO_DATABASE_URL) || !CLOUD;

async function connect(): Promise<Client> {
  const url = process.env.TURSO_DATABASE_URL;
  if (url) {
    const { createClient } = await import('@libsql/client/web');
    return createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  }
  if (CLOUD) throw new Error('The database is not connected. Connect the Turso database to this Vercel project.');
  const dir = process.env.EARSHOT_DATA ?? '.data';
  mkdirSync(dir, { recursive: true });
  const { createClient } = await import('@libsql/client');
  return createClient({ url: `file:${dir}/earshot.db` });
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS es_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS es_sessions (hash TEXT PRIMARY KEY, created_at TEXT NOT NULL, seen_at TEXT NOT NULL, agent TEXT)`,
  `CREATE TABLE IF NOT EXISTS es_attempts (at INTEGER NOT NULL, who TEXT)`,
  `CREATE TABLE IF NOT EXISTS es_devices (hash TEXT PRIMARY KEY, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS es_folders (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS es_notes (
    id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, status TEXT NOT NULL,
    stage TEXT, error TEXT, lease_until INTEGER NOT NULL DEFAULT 0, job TEXT,
    folder_id TEXT, starred INTEGER NOT NULL DEFAULT 0,
    mime TEXT, filename TEXT, source_url TEXT, src_parts INTEGER NOT NULL DEFAULT 0,
    audio_bytes INTEGER NOT NULL DEFAULT 0, duration_sec REAL NOT NULL DEFAULT 0,
    language TEXT, engine TEXT, stt_override TEXT,
    segments TEXT NOT NULL DEFAULT '[]', speakers TEXT NOT NULL DEFAULT '{}', bookmarks TEXT NOT NULL DEFAULT '[]',
    search_text TEXT NOT NULL DEFAULT '', context TEXT NOT NULL DEFAULT '', auto_template TEXT,
    audio_hold INTEGER NOT NULL DEFAULT 0, audio_removed_at TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, trashed_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS es_notes_created ON es_notes(created_at)`,
  `CREATE TABLE IF NOT EXISTS es_blobs (note_id TEXT NOT NULL, kind TEXT NOT NULL, seq INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (note_id, kind, seq))`,
  `CREATE TABLE IF NOT EXISTS es_docs (
    id TEXT PRIMARY KEY, note_id TEXT NOT NULL, template_id TEXT NOT NULL, title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, model TEXT, error TEXT, options TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS es_docs_note ON es_docs(note_id)`,
  `CREATE TABLE IF NOT EXISTS es_chat (id TEXT PRIMARY KEY, note_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS es_chat_note ON es_chat(note_id)`,
  `CREATE TABLE IF NOT EXISTS es_templates (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS es_favorites (template_id TEXT PRIMARY KEY)`,
];

/** Columns added after a table first shipped: added in place, never dropped. */
const ADDED_COLUMNS: [table: string, column: string, definition: string][] = [
  ['es_attempts', 'who', 'TEXT'],
  ['es_notes', 'audio_hold', 'INTEGER NOT NULL DEFAULT 0'],
  ['es_notes', 'audio_removed_at', 'TEXT'],
];

async function migrate(c: Client) {
  await c.batch(SCHEMA, 'write');
  const has = async (table: string, column: string) =>
    (await c.execute(`PRAGMA table_info(${table})`)).rows.some((r) => String(r.name) === column);
  for (const [table, column, definition] of ADDED_COLUMNS) {
    if (await has(table, column)) continue;
    try {
      await c.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    } catch (err) {
      // Another instance may have added it a moment ago.
      if (!(await has(table, column))) throw err;
    }
  }
}

export async function db(): Promise<Client> {
  if (!client) {
    const c = await connect();
    client = c;
    ready = migrate(c);
    ready.catch(() => {
      client = null;
      ready = null;
    });
  }
  await ready;
  return client!;
}

const clean = (args: unknown[]): InValue[] =>
  args.map((a) => (a === undefined ? null : typeof a === 'boolean' ? (a ? 1 : 0) : (a as InValue)));

export const q = {
  async get(sql: string, ...args: unknown[]): Promise<Row | undefined> {
    return (await (await db()).execute({ sql, args: clean(args) })).rows[0] as Row | undefined;
  },
  async all(sql: string, ...args: unknown[]): Promise<Row[]> {
    return (await (await db()).execute({ sql, args: clean(args) })).rows as unknown as Row[];
  },
  async run(sql: string, ...args: unknown[]) {
    return (await db()).execute({ sql, args: clean(args) });
  },
};

export const now = () => new Date().toISOString();

export function id(len = 12): string {
  const abc = '0123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let out = '';
  for (const b of bytes) out += abc[b % abc.length];
  return out;
}

export async function getSetting<T>(key: string): Promise<T | undefined> {
  const row = await q.get('SELECT value FROM es_settings WHERE key = ?', key);
  return row ? (JSON.parse(row.value as string) as T) : undefined;
}

export async function putSetting(key: string, value: unknown) {
  await q.run(
    'INSERT INTO es_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    JSON.stringify(value),
  );
}

export async function deleteSetting(key: string) {
  await q.run('DELETE FROM es_settings WHERE key = ?', key);
}
