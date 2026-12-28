import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { paths } from './config.js';

/**
 * Single SQLite file, WAL mode. node:sqlite is synchronous and in-process, which is exactly
 * right for a single-owner server: no daemon to babysit, one file to back up.
 */
let _db: DatabaseSync | null = null;

const MIGRATIONS: string[] = [
  /* 1 — core */ `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, provider TEXT, model TEXT,
    input_tokens INTEGER, output_tokens INTEGER, cost REAL, source TEXT
  );
  CREATE INDEX usage_ts ON usage(ts);

  CREATE TABLE runs (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, ref_id TEXT, status TEXT NOT NULL, title TEXT,
    input TEXT, output TEXT, usage TEXT, cost REAL DEFAULT 0, error TEXT,
    started_at INTEGER NOT NULL, ended_at INTEGER
  );
  CREATE INDEX runs_ref ON runs(kind, ref_id, started_at);
  CREATE TABLE run_events (run_id TEXT NOT NULL, seq INTEGER NOT NULL, event TEXT NOT NULL, PRIMARY KEY (run_id, seq));

  CREATE TABLE projects (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, template TEXT, icon TEXT,
    publish_slug TEXT UNIQUE, published_at INTEGER, settings TEXT DEFAULT '{}',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE project_messages (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, role TEXT NOT NULL, mode TEXT, content TEXT NOT NULL,
    meta TEXT DEFAULT '{}', created_at INTEGER NOT NULL
  );
  CREATE INDEX pm_project ON project_messages(project_id, created_at);
  CREATE TABLE checkpoints (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, label TEXT, files TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE INDEX cp_project ON checkpoints(project_id, created_at);
  CREATE TABLE app_data (
    project_id TEXT NOT NULL, collection TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (project_id, collection, id)
  );
  CREATE TABLE app_kv (project_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (project_id, key));

  CREATE TABLE research (
    id TEXT PRIMARY KEY, query TEXT NOT NULL, mode TEXT NOT NULL, status TEXT NOT NULL,
    report TEXT, run_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );

  CREATE TABLE documents (
    id TEXT PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );

  CREATE TABLE agents (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, kind TEXT NOT NULL DEFAULT 'standard',
    config TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, api_key TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE agent_versions (
    id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, version INTEGER NOT NULL, config TEXT NOT NULL,
    note TEXT, score REAL, created_at INTEGER NOT NULL, UNIQUE(agent_id, version)
  );
  CREATE TABLE agent_memory (
    id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, kind TEXT NOT NULL, content TEXT NOT NULL,
    tags TEXT DEFAULT '', weight REAL DEFAULT 1, created_at INTEGER NOT NULL
  );
  CREATE INDEX mem_agent ON agent_memory(agent_id, created_at);
  CREATE TABLE schedules (
    id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, cron TEXT NOT NULL, input TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1, last_run_at INTEGER, created_at INTEGER NOT NULL
  );

  CREATE TABLE eval_suites (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, cases TEXT NOT NULL,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE eval_runs (
    id TEXT PRIMARY KEY, suite_id TEXT NOT NULL, target TEXT NOT NULL, status TEXT NOT NULL,
    results TEXT, score REAL, cost REAL, run_id TEXT, created_at INTEGER NOT NULL
  );
  CREATE INDEX er_suite ON eval_runs(suite_id, created_at);

  CREATE TABLE installs (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, source TEXT, meta TEXT DEFAULT '{}',
    enabled INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
  );
  CREATE TABLE mcp_servers (
    id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, transport TEXT NOT NULL, command TEXT, args TEXT DEFAULT '[]',
    env TEXT DEFAULT '{}', url TEXT, headers TEXT DEFAULT '{}', enabled INTEGER NOT NULL DEFAULT 1,
    source TEXT, created_at INTEGER NOT NULL
  );
  `,
  `CREATE TABLE app_tests (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL);
   CREATE INDEX app_tests_project ON app_tests (project_id, created_at);`,
  `CREATE TABLE app_shares (
     id TEXT PRIMARY KEY, project_id TEXT NOT NULL, link TEXT NOT NULL UNIQUE, name TEXT NOT NULL, passcode TEXT NOT NULL,
     version INTEGER NOT NULL DEFAULT 1, own_data INTEGER NOT NULL DEFAULT 1, ai_per_day INTEGER NOT NULL DEFAULT 0,
     ends_at INTEGER NOT NULL, off_at INTEGER, opens INTEGER NOT NULL DEFAULT 0, last_opened_at INTEGER, created_at INTEGER NOT NULL
   );
   CREATE INDEX app_shares_project ON app_shares (project_id, created_at);`,
  `ALTER TABLE app_shares ADD COLUMN tz TEXT;`,
  `CREATE TABLE arcade_chips (id INTEGER PRIMARY KEY, why TEXT NOT NULL, ref TEXT NOT NULL, chips INTEGER NOT NULL, at INTEGER NOT NULL, UNIQUE (why, ref));
   CREATE TABLE arcade_races (job_id TEXT PRIMARY KEY, side TEXT, chips INTEGER NOT NULL DEFAULT 0, result TEXT, at INTEGER NOT NULL);`,
];

export function db(): DatabaseSync {
  if (_db) return _db;
  const d = new DatabaseSync(paths.db);
  d.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  d.exec('CREATE TABLE IF NOT EXISTS _migrations (version INTEGER PRIMARY KEY)');
  const row = d.prepare('SELECT MAX(version) AS v FROM _migrations').get() as { v: number | null };
  const current = row?.v ?? 0;
  for (let i = current; i < MIGRATIONS.length; i++) {
    d.exec('BEGIN');
    try {
      d.exec(MIGRATIONS[i]);
      d.prepare('INSERT INTO _migrations (version) VALUES (?)').run(i + 1);
      d.exec('COMMIT');
    } catch (e) {
      d.exec('ROLLBACK');
      throw e;
    }
  }
  _db = d;
  return d;
}

type Param = SQLInputValue;

export function all<T = any>(sql: string, ...params: Param[]): T[] {
  return db().prepare(sql).all(...params) as T[];
}
export function get<T = any>(sql: string, ...params: Param[]): T | undefined {
  return db().prepare(sql).get(...params) as T | undefined;
}
export function run(sql: string, ...params: Param[]) {
  return db().prepare(sql).run(...params);
}
export function tx<T>(fn: () => T): T {
  const d = db();
  d.exec('BEGIN');
  try {
    const r = fn();
    d.exec('COMMIT');
    return r;
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
}

/** Parse JSON columns on a row. */
export function parseCols<T extends Record<string, any>>(row: T | undefined, cols: string[]): T | undefined {
  if (!row) return row;
  const out: any = { ...row };
  for (const c of cols) {
    if (typeof out[c] === 'string') {
      try {
        out[c] = JSON.parse(out[c]);
      } catch {
        /* leave as string */
      }
    }
  }
  return out;
}
