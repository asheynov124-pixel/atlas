import { deleteTests } from '../tester/store.js';
import { deleteShares } from './shares.js';
import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../config.js';
import { all, get, run, tx } from '../db.js';
import { id, slugify, HttpError, resolveInside } from '../util.js';
import { walk } from '../agent/tools/fs.js';
import { reactTemplate, ATLAS_SDK } from './template.js';

/**
 * Projects are folders on disk (so Claude Code, Codex, git and your editor can all work on
 * them directly) plus a row in SQLite for metadata, chat history and checkpoints.
 */
export interface Project {
  id: string;
  name: string;
  description: string | null;
  template: string | null;
  icon: string | null;
  publish_slug: string | null;
  published_at: number | null;
  settings: Record<string, any>;
  created_at: number;
  updated_at: number;
}

export function projectDir(pid: string) {
  return path.join(paths.workspaces, 'projects', pid);
}

function hydrate(row: any): Project {
  return { ...row, settings: JSON.parse(row.settings || '{}') };
}

export function listProjects(): Project[] {
  return all('SELECT * FROM projects ORDER BY updated_at DESC').map(hydrate);
}

export function getProject(pid: string): Project {
  const row = get('SELECT * FROM projects WHERE id = ?', pid);
  if (!row) throw new HttpError(404, 'Project not found');
  return hydrate(row);
}

export function touchProject(pid: string) {
  run('UPDATE projects SET updated_at = ? WHERE id = ?', Date.now(), pid);
}

export function updateProject(pid: string, patch: Partial<Pick<Project, 'name' | 'description' | 'icon' | 'settings'>>) {
  const p = getProject(pid);
  run(
    'UPDATE projects SET name = ?, description = ?, icon = ?, settings = ?, updated_at = ? WHERE id = ?',
    patch.name ?? p.name,
    patch.description ?? p.description,
    patch.icon ?? p.icon,
    JSON.stringify({ ...p.settings, ...(patch.settings ?? {}) }),
    Date.now(),
    pid,
  );
  return getProject(pid);
}

/** Create a project from an explicit file map (used by templates, GitHub imports, exports). */
export function createProjectFromFiles(name: string, files: Record<string, string | Buffer>, opts: { description?: string; template?: string; source?: string; settings?: Record<string, any> } = {}): Project {
  const pid = id('prj_');
  const dir = projectDir(pid);
  fs.mkdirSync(dir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const abs = resolveInside(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  // Every project gets the SDK so imported templates can use the Atlas backend too.
  const sdk = path.join(dir, 'src/lib/atlas.ts');
  if (fs.existsSync(path.join(dir, 'src')) && !fs.existsSync(sdk)) {
    fs.mkdirSync(path.dirname(sdk), { recursive: true });
    fs.writeFileSync(sdk, ATLAS_SDK);
  }
  const now = Date.now();
  run(
    'INSERT INTO projects (id, name, description, template, settings, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    pid,
    name.slice(0, 120) || 'Untitled app',
    opts.description ?? null,
    opts.template ?? 'react',
    JSON.stringify({ ...(opts.source ? { source: opts.source } : {}), ...opts.settings }),
    now,
    now,
  );
  return getProject(pid);
}

export function createProject(name: string, description?: string): Project {
  return createProjectFromFiles(name, reactTemplate(name), { description, template: 'react' });
}

export function deleteProject(pid: string) {
  tx(() => {
    run('DELETE FROM projects WHERE id = ?', pid);
    run('DELETE FROM project_messages WHERE project_id = ?', pid);
    run('DELETE FROM checkpoints WHERE project_id = ?', pid);
    run('DELETE FROM app_data WHERE project_id = ?', pid);
    run('DELETE FROM app_kv WHERE project_id = ?', pid);
    deleteShares(pid);
  });
  fs.rmSync(projectDir(pid), { recursive: true, force: true });
  deleteTests(pid);
}

const TEXT_EXT = /\.(tsx?|jsx?|mjs|cjs|json|css|scss|html?|md|mdx|txt|svg|ya?ml|toml|env\.example|gitignore|xml|csv)$/i;

/** Read all text files (for checkpoints, the code view and exports). */
export function readFiles(pid: string, maxBytes = 3_000_000): Record<string, string> {
  const dir = projectDir(pid);
  const out: Record<string, string> = {};
  let total = 0;
  for (const rel of walk(dir, 3000)) {
    if (!TEXT_EXT.test(rel) && !/(^|\/)[^.]+$/.test(rel)) continue;
    const abs = path.join(dir, rel);
    const st = fs.statSync(abs);
    if (st.size > 400_000) continue;
    total += st.size;
    if (total > maxBytes) break;
    out[rel] = fs.readFileSync(abs, 'utf8');
  }
  return out;
}

export function fileTree(pid: string) {
  const dir = projectDir(pid);
  return walk(dir, 3000).map((rel) => ({ path: rel, size: fs.statSync(path.join(dir, rel)).size }));
}

// ——— checkpoints ———
export function createCheckpoint(pid: string, label: string) {
  const files = readFiles(pid);
  const cid = id('cp_');
  run('INSERT INTO checkpoints (id, project_id, label, files, created_at) VALUES (?, ?, ?, ?, ?)', cid, pid, label.slice(0, 200), JSON.stringify(files), Date.now());
  // Keep the last 60 checkpoints per project.
  const old = all<{ id: string }>('SELECT id FROM checkpoints WHERE project_id = ? ORDER BY created_at DESC LIMIT -1 OFFSET 60', pid);
  for (const o of old) run('DELETE FROM checkpoints WHERE id = ?', o.id);
  return cid;
}

export function listCheckpoints(pid: string) {
  return all('SELECT id, label, created_at FROM checkpoints WHERE project_id = ? ORDER BY created_at DESC', pid);
}

export function restoreCheckpoint(pid: string, cid: string) {
  const cp = get<{ files: string }>('SELECT files FROM checkpoints WHERE id = ? AND project_id = ?', cid, pid);
  if (!cp) throw new HttpError(404, 'Checkpoint not found');
  const files = JSON.parse(cp.files) as Record<string, string>;
  // Safety net: snapshot the current state before rolling back.
  createCheckpoint(pid, 'Before restore');
  const dir = projectDir(pid);
  const current = new Set(Object.keys(readFiles(pid)));
  for (const rel of current) if (!(rel in files)) fs.rmSync(path.join(dir, rel), { force: true });
  for (const [rel, content] of Object.entries(files)) {
    const abs = resolveInside(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  touchProject(pid);
}

export function newSlug(name: string) {
  let base = slugify(name, 32);
  let s = base;
  let i = 2;
  while (get('SELECT 1 FROM projects WHERE publish_slug = ?', s)) s = `${base}-${i++}`;
  return s;
}
