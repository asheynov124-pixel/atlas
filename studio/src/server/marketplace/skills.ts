import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../config.js';
import { all, get, run } from '../db.js';
import { id, resolveInside, slugify, mapLimit } from '../util.js';
import { parseFrontMatter } from '../agent/skills.js';
import { rawFile, rawText, type TreeEntry } from './github.js';
import { safeEntryPath, SKIP_DIRS } from './zip.js';
import { MarketError } from './types.js';

/**
 * Agent Skills from GitHub. A repo can hold one skill (SKILL.md at the root) or dozens
 * (skills/<name>/SKILL.md). We find every SKILL.md in the tree, let the user choose, and copy
 * each chosen folder — instructions plus supporting files — into the skills directory.
 * Nothing is executed during install; scripts inside a skill are just files until an agent
 * with code tools decides to run them.
 */
export interface FoundSkill {
  /** Folder in the repo ('' for repo root). */
  dir: string;
  skillMd: string;
  files: TreeEntry[];
  bytes: number;
}

const MAX_SKILL_FILES = 80;
const MAX_SKILL_BYTES = 4 * 1024 * 1024;

export function findSkills(tree: TreeEntry[], under?: string): FoundSkill[] {
  const prefix = under ? `${under.replace(/\/$/, '')}/` : '';
  const mds = tree
    .filter((e) => /(^|\/)SKILL\.md$/i.test(e.path) && e.path.startsWith(prefix))
    .filter((e) => !e.path.split('/').some((s) => SKIP_DIRS.has(s)));
  const dirs = mds.map((e) => ({ dir: path.posix.dirname(e.path) === '.' ? '' : path.posix.dirname(e.path), skillMd: e.path }));
  return dirs.map(({ dir, skillMd }) => {
    // A skill's files are everything under its folder that isn't inside a nested skill.
    const nested = dirs.filter((d) => d.dir !== dir && (dir === '' ? true : d.dir.startsWith(`${dir}/`))).map((d) => `${d.dir}/`);
    const files = tree.filter((e) => (dir === '' ? true : e.path.startsWith(`${dir}/`)) && !nested.some((n) => e.path.startsWith(n)) && !e.path.split('/').some((s) => SKIP_DIRS.has(s)));
    const limited = dir === '' ? files.filter((f) => !f.path.includes('/') || f.path.split('/').length <= 3).slice(0, MAX_SKILL_FILES) : files.slice(0, MAX_SKILL_FILES);
    return { dir, skillMd, files: limited, bytes: limited.reduce((a, f) => a + f.size, 0) };
  });
}

export async function describeSkill(owner: string, repo: string, ref: string, s: FoundSkill) {
  try {
    const md = await rawText(owner, repo, ref, s.skillMd);
    const { meta } = parseFrontMatter(md);
    return { name: meta.name || path.posix.basename(s.dir) || repo, description: meta.description || '', md };
  } catch {
    return { name: path.posix.basename(s.dir) || repo, description: '', md: '' };
  }
}

export function skillDirName(name: string) {
  return slugify(name, 60);
}

export async function installSkill(opts: { owner: string; repo: string; ref: string; skill: FoundSkill; name?: string; source: string; onProgress?: (msg: string) => void }) {
  const { owner, repo, ref, skill } = opts;
  if (skill.files.length > MAX_SKILL_FILES || skill.bytes > MAX_SKILL_BYTES) throw new MarketError('Skill is too large to install (limit 80 files / 4 MB)');
  const md = await rawText(owner, repo, ref, skill.skillMd);
  const { meta } = parseFrontMatter(md);
  const base = skillDirName(opts.name || meta.name || path.posix.basename(skill.dir) || repo);
  // Re-installing from the same source updates in place; a different source gets a new folder.
  let dir = base;
  let n = 2;
  for (;;) {
    const row = get<{ source: string }>("SELECT source FROM installs WHERE kind = 'skill' AND name = ?", dir);
    const exists = fs.existsSync(path.join(paths.skills, dir));
    if (!exists || row?.source === opts.source) break;
    dir = `${base}-${n++}`;
  }
  const target = path.join(paths.skills, dir);
  const tmp = `${target}.tmp-${Date.now()}`;
  fs.mkdirSync(tmp, { recursive: true });
  const missing: string[] = [];
  try {
    let done = 0;
    await mapLimit(skill.files, 6, async (f) => {
      const rel = skill.dir ? f.path.slice(skill.dir.length + 1) : f.path;
      const safe = safeEntryPath(rel);
      if (!safe) return;
      let body: Buffer;
      try {
        body = await rawFile(owner, repo, ref, f.path);
      } catch (e) {
        // A stale mirror listing can name files that no longer exist; SKILL.md itself is required.
        if (f.path === skill.skillMd) throw e;
        missing.push(safe);
        return;
      }
      const abs = resolveInside(tmp, safe);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, body);
      opts.onProgress?.(`Downloaded ${++done}/${skill.files.length}: ${safe}`);
    });
    if (!fs.existsSync(path.join(tmp, 'SKILL.md'))) {
      // SKILL.md may be differently cased; normalise.
      const alt = fs.readdirSync(tmp).find((f) => f.toLowerCase() === 'skill.md');
      if (alt) fs.renameSync(path.join(tmp, alt), path.join(tmp, 'SKILL.md'));
      else fs.writeFileSync(path.join(tmp, 'SKILL.md'), md);
    }
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(tmp, target);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  const existing = get<{ id: string }>("SELECT id FROM installs WHERE kind = 'skill' AND name = ?", dir);
  const metaJson = JSON.stringify({ title: meta.name || dir, description: meta.description ?? '', repo: `${owner}/${repo}`, ref, path: skill.dir, files: skill.files.length });
  if (existing) run('UPDATE installs SET source = ?, meta = ?, enabled = 1 WHERE id = ?', opts.source, metaJson, existing.id);
  else run('INSERT INTO installs (id, kind, name, source, meta, enabled, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)', id('ins_'), 'skill', dir, opts.source, metaJson, Date.now());
  return { dir, name: meta.name || dir, description: meta.description ?? '', files: skill.files.length - missing.length, missing };
}

export function setSkillEnabled(dir: string, enabled: boolean) {
  const row = get<{ id: string }>("SELECT id FROM installs WHERE kind = 'skill' AND name = ?", dir);
  if (row) run('UPDATE installs SET enabled = ? WHERE id = ?', enabled ? 1 : 0, row.id);
  else run('INSERT INTO installs (id, kind, name, source, meta, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id('ins_'), 'skill', dir, 'local', '{}', enabled ? 1 : 0, Date.now());
}

export function removeSkill(dir: string) {
  const safe = safeEntryPath(dir);
  if (!safe || safe.includes('/')) throw new MarketError('Invalid skill');
  fs.rmSync(resolveInside(paths.skills, safe), { recursive: true, force: true });
  run("DELETE FROM installs WHERE kind = 'skill' AND name = ?", safe);
}

export function readSkill(dir: string) {
  const safe = safeEntryPath(dir);
  if (!safe || safe.includes('/')) throw new MarketError('Invalid skill');
  const root = resolveInside(paths.skills, safe);
  const file = path.join(root, 'SKILL.md');
  if (!fs.existsSync(file)) throw new MarketError('Skill not found', 404);
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) walk(abs);
      else files.push(path.relative(root, abs));
    }
  };
  walk(root);
  return { dir: safe, md: fs.readFileSync(file, 'utf8'), files };
}

export function installedSkillSources(): Map<string, string> {
  return new Map(all<{ name: string; source: string }>("SELECT name, source FROM installs WHERE kind = 'skill'").map((r) => [r.source, r.name]));
}
