import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config, ensureDirs, paths } from './config.js';
import { db } from './db.js';
import { getRaw, getSettings, setRaw } from './settings.js';
import { HttpError } from './util.js';

/**
 * Backups: one .tar.gz per backup holding the database, the encryption key, app projects,
 * skills and plugins. The key is included on purpose — without it saved API keys can't be
 * read after a restore — so the folder is 0700 and each file 0600.
 *
 * The nightly backup is due once per day at NIGHTLY_HOUR. Like agent schedules, a machine that
 * was asleep or off catches up with a single backup. A backup counts only once it is complete
 * and checked; it is written under a temporary name until then.
 */
export const NIGHTLY_HOUR = 3;
const FOLDERS = ['workspaces', 'skills', 'plugins'];
const NAME = /^atlas-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)\.tar\.gz$/;
const WORK_PREFIX = '.atlas-backup-work-';
const RETRY_MS = 3600_000;
const OVERDUE_MS = 2 * 864e5;
/** Leave a tenth of the disk free, but never ask for more than 2 GB, so backups can't fill the machine. */
const minFree = (diskSize: number) => Math.min(2 * 1024 ** 3, diskSize / 10);

export function backupDir(): string {
  if (process.env.ATLAS_BACKUP_DIR) return path.resolve(process.env.ATLAS_BACKUP_DIR);
  // A custom data folder (Docker volume, second copy, tests) keeps its backups beside its own data.
  const usual = path.join(os.homedir(), '.atlas-studio');
  return config.dataDir === usual ? path.join(os.homedir(), 'AtlasBackups') : path.join(config.dataDir, 'backups');
}

export interface BackupFile {
  name: string;
  at: number;
  size: number;
}

export function listBackups(): BackupFile[] {
  let names: string[] = [];
  try {
    names = fs.readdirSync(backupDir());
  } catch {
    return [];
  }
  const out: BackupFile[] = [];
  for (const name of names) {
    const m = name.match(NAME);
    if (!m) continue;
    const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
    try {
      out.push({ name, at: new Date(y, mo - 1, d, h, mi, s).getTime(), size: fs.statSync(path.join(backupDir(), name)).size });
    } catch {
      /* removed while listing */
    }
  }
  return out.sort((a, b) => b.at - a.at);
}

const pad = (n: number) => String(n).padStart(2, '0');
const stamp = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

function tar(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    // COPYFILE_DISABLE stops macOS adding "._" companion files.
    const p = spawn('tar', args, { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, COPYFILE_DISABLE: '1' } });
    let err = '';
    p.stderr.on('data', (d) => (err = (err + d).slice(-500)));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim() || `tar stopped with code ${code}`))));
  });
}

function checkDatabase(file: string) {
  const d = new DatabaseSync(file, { readOnly: true });
  try {
    const r = d.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    if (r.integrity_check !== 'ok') throw new Error('The copied database did not pass its check.');
    d.prepare('SELECT COUNT(*) FROM settings').get();
  } finally {
    d.close();
  }
}

/** Remove half-finished work left by a crash. Only our own temporary folders, once they're a day old. */
function clearStaleWork(dir: string) {
  for (const n of fs.readdirSync(dir)) {
    if (!n.startsWith(WORK_PREFIX)) continue;
    const p = path.join(dir, n);
    if (Date.now() - fs.statSync(p).mtimeMs > 864e5) fs.rmSync(p, { recursive: true, force: true });
  }
}

/** Off unless the owner chose a number: only then are older backups deleted. */
function prune() {
  const keep = getSettings().backups.keep;
  if (!Number.isInteger(keep) || keep < 1) return;
  for (const f of listBackups().slice(keep)) fs.rmSync(path.join(backupDir(), f.name), { force: true });
}

/** Links count as themselves, the way tar stores them. */
function folderSize(dir: string): number {
  let total = 0;
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      total += e.isDirectory() ? folderSize(p) : (fs.lstatSync(p, { throwIfNoEntry: false })?.size ?? 0);
    }
  } catch {
    /* missing, or removed while counting */
  }
  return total;
}

async function createBackup(now: Date): Promise<BackupFile> {
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  clearStaleWork(dir);
  const { bavail, blocks, bsize } = fs.statfsSync(dir);
  // The database is copied and then compressed, so allow for both, plus the files even if they don't compress.
  const files = FOLDERS.reduce((n, f) => n + folderSize(path.join(config.dataDir, f)), 0);
  const need = minFree(blocks * bsize) + 2 * fs.statSync(paths.db).size + files;
  if (bavail * bsize < need) throw new Error('The disk is nearly full, so no backup was made. Free up some space, then try again.');

  let when = now;
  while (fs.existsSync(path.join(dir, `atlas-${stamp(when)}.tar.gz`))) when = new Date(when.getTime() + 1000);
  const name = `atlas-${stamp(when)}.tar.gz`;
  const work = fs.mkdtempSync(path.join(dir, WORK_PREFIX));
  try {
    const copy = path.join(work, 'atlas.db');
    // A consistent snapshot, safe while the server is in use.
    db().prepare('VACUUM INTO ?').run(copy);
    checkDatabase(copy);
    const items = ['atlas.db'];
    if (fs.existsSync(paths.key)) {
      fs.copyFileSync(paths.key, path.join(work, 'master.key'));
      items.push('master.key');
    }
    const folders = FOLDERS.filter((f) => fs.existsSync(path.join(config.dataDir, f)));
    const file = path.join(work, 'backup.tar.gz');
    const pack = () => tar(['-czf', file, '-C', work, ...items, ...(folders.length ? ['-C', config.dataDir, ...folders] : [])]);
    // tar reports an error if a project file changes while it's being read; once more usually settles it.
    await pack().catch(pack);
    await tar(['-tzf', file]);
    fs.chmodSync(file, 0o600);
    fs.renameSync(file, path.join(dir, name));
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  prune();
  return listBackups().find((f) => f.name === name)!;
}

let running: Promise<BackupFile> | null = null;

/** Make a backup now. A second call while one is running waits for the same one. */
export function runBackup(now = new Date()): Promise<BackupFile> {
  running ??= createBackup(now)
    .then(
      (f) => {
        setRaw('backupError', null);
        return f;
      },
      (e) => {
        setRaw('backupError', { at: now.getTime(), message: (e as Error).message });
        throw e;
      },
    )
    .finally(() => (running = null));
  return running;
}

/** The most recent nightly time that has already passed. */
function lastDue(now: Date): number {
  const d = new Date(now);
  d.setHours(NIGHTLY_HOUR, 0, 0, 0);
  if (d > now) d.setDate(d.getDate() - 1);
  return d.getTime();
}

export function backupStatus(now = new Date()) {
  const files = listBackups();
  const { auto, keep } = getSettings().backups;
  const error = getRaw<{ at: number; message: string } | null>('backupError', null);
  const last = files[0] ?? null;
  const failing = !!error && (!last || error.at >= last.at);
  // Worth interrupting the owner for: nightly backups are on, but there isn't a recent one.
  const problem = auto && failing && (!last || now.getTime() - last.at > OVERDUE_MS);
  return { auto, keep, dir: backupDir(), hour: NIGHTLY_HOUR, running: !!running, last, count: files.length, totalSize: files.reduce((n, f) => n + f.size, 0), error: failing ? error : null, problem };
}

/** One scheduler pass. Returns true if it made a backup. */
export async function backupTick(now = new Date()): Promise<boolean> {
  if (!getSettings().backups.auto || running) return false;
  if ((listBackups()[0]?.at ?? 0) >= lastDue(now)) return false;
  const error = getRaw<{ at: number } | null>('backupError', null);
  if (error && now.getTime() - error.at < RETRY_MS && now.getTime() >= error.at) return false;
  await runBackup(now);
  return true;
}

let timer: NodeJS.Timeout | null = null;
export function startBackups() {
  if (timer) return;
  timer = setInterval(() => {
    backupTick().catch((e) => console.error('[backup]', (e as Error).message));
  }, 60_000);
  timer.unref();
}

/**
 * Put a backup back. The server must be stopped. Nothing is deleted: the data being replaced is
 * moved to a "before-restore" folder, and moved back if anything goes wrong.
 */
export async function restoreBackup(file: string): Promise<{ previous: string }> {
  if (!fs.existsSync(file)) throw new HttpError(404, `Backup not found: ${file}`);
  ensureDirs();
  const incoming = fs.mkdtempSync(path.join(config.dataDir, '.restore-'));
  const previous = path.join(config.dataDir, `before-restore-${stamp(new Date())}`);
  const moved: string[] = [];
  const placed: string[] = [];
  try {
    await tar(['-xzf', path.resolve(file), '-C', incoming]);
    if (!fs.existsSync(path.join(incoming, 'atlas.db'))) throw new Error('That file is not an Atlas Studio backup.');
    checkDatabase(path.join(incoming, 'atlas.db'));
    fs.mkdirSync(previous, { mode: 0o700 });
    for (const n of ['atlas.db', 'atlas.db-wal', 'atlas.db-shm', 'master.key', ...FOLDERS]) {
      if (!fs.existsSync(path.join(config.dataDir, n))) continue;
      fs.renameSync(path.join(config.dataDir, n), path.join(previous, n));
      moved.push(n);
    }
    for (const n of ['atlas.db', 'master.key', ...FOLDERS]) {
      if (!fs.existsSync(path.join(incoming, n))) continue;
      fs.renameSync(path.join(incoming, n), path.join(config.dataDir, n));
      placed.push(n);
    }
  } catch (e) {
    for (const n of placed) fs.renameSync(path.join(config.dataDir, n), path.join(incoming, n));
    for (const n of moved) fs.renameSync(path.join(previous, n), path.join(config.dataDir, n));
    if (fs.existsSync(previous)) fs.rmdirSync(previous);
    throw e;
  } finally {
    fs.rmSync(incoming, { recursive: true, force: true });
  }
  return { previous };
}
