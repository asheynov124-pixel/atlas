// One person, one passcode. A fresh deployment asks for one; an upgraded
// deployment keeps the passcode chosen in Earshot 1 (stored in its kv table,
// same scrypt format), so nothing changes for the person signing in.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { sha256 } from './crypto.js';
import { CLOUD, deleteSetting, getSetting, now, putSetting, q } from './db.js';
import { HttpError } from './http.js';

const derive = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
export const COOKIE = 'earshot2';
const YEAR = 365 * 24 * 3600;
const WINDOW_MS = 10 * 60_000;
const MAX_TRIES = 8;

async function hashPasscode(passcode: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(passcode, salt, 32)).toString('hex')}`;
}

async function matches(passcode: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const got = await derive(passcode, Buffer.from(salt, 'hex'), 32);
  const want = Buffer.from(hash, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}

// ---- reset from Vercel -------------------------------------------------------
// A forgotten passcode cannot be read back: only a salted scrypt hash is kept.
// To reset it, the owner adds EARSHOT_NEW_PASSCODE in the Vercel project's
// environment variables and redeploys. Only someone signed in to that Vercel
// account can do that, which is the proof of ownership. The passcode is
// swapped in place, so the app is never left without one for a stranger to
// claim, and each value applies once: changing the passcode later in Settings
// is not undone while the variable is still there.
export const RESET_VARIABLE = 'EARSHOT_NEW_PASSCODE';

export function resetVariableSet(): boolean {
  return Boolean(process.env[RESET_VARIABLE]);
}

/** The variable's value once this instance has seen it applied, so the scrypt check runs once, not per request. */
let settled: string | null = null;

async function applyResetVariable() {
  const wanted = process.env[RESET_VARIABLE];
  if (!wanted || wanted === settled || wanted.length < 4 || wanted.length > 200) return;
  const used = await getSetting<string>('passcodeResetUsed');
  if (!used || !(await matches(wanted, used))) {
    const hash = await hashPasscode(wanted);
    await putSetting('passcode', hash);
    await putSetting('passcodeResetUsed', hash);
    await q.run('DELETE FROM es_sessions');
  }
  settled = wanted;
}

/** The stored passcode hash: Earshot 2's own, else the one from Earshot 1. */
async function storedHash(): Promise<string | null> {
  await applyResetVariable();
  const mine = await getSetting<string>('passcode');
  if (mine) return mine;
  try {
    const row = await q.get(`SELECT value FROM kv WHERE key = 'passcode'`);
    if (row?.value) {
      const v = String(row.value);
      return v.startsWith('"') ? (JSON.parse(v) as string) : v;
    }
  } catch {
    /* no Earshot 1 table */
  }
  return null;
}

export async function needsSetup(): Promise<boolean> {
  return !(await storedHash());
}

function tokenFrom(req: Request): string | null {
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{30,})`).exec(req.headers.get('cookie') ?? '');
  return m ? m[1] : null;
}

function cookie(token: string, maxAge: number): string {
  const secure = CLOUD ? '; Secure' : '';
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function isSignedIn(req: Request): Promise<boolean> {
  if (!CLOUD && process.env.EARSHOT_OPEN === '1') return true;
  await applyResetVariable();
  const token = tokenFrom(req);
  if (!token) return false;
  const hash = sha256(token);
  const row = await q.get('SELECT seen_at FROM es_sessions WHERE hash = ?', hash);
  if (!row) return false;
  // Touch at most once an hour to keep writes down.
  if (Date.now() - Date.parse(row.seen_at as string) > 3600_000) {
    await q.run('UPDATE es_sessions SET seen_at = ? WHERE hash = ?', now(), hash);
  }
  return true;
}

async function startSession(req: Request): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await q.run(
    'INSERT INTO es_sessions (hash, created_at, seen_at, agent) VALUES (?, ?, ?, ?)',
    sha256(token),
    now(),
    now(),
    (req.headers.get('user-agent') ?? '').slice(0, 200),
  );
  return cookie(token, YEAR);
}

async function guardTries() {
  const since = Date.now() - WINDOW_MS;
  await q.run('DELETE FROM es_attempts WHERE at < ?', since);
  const row = await q.get('SELECT COUNT(*) AS n FROM es_attempts');
  if (Number(row?.n ?? 0) >= MAX_TRIES) throw new HttpError(429, 'Too many tries. Wait ten minutes, then try again.');
}

function checkShape(passcode: unknown): string {
  if (typeof passcode !== 'string' || passcode.length < 4 || passcode.length > 200) {
    throw new HttpError(400, 'Use at least four characters.');
  }
  return passcode;
}

export async function setup(req: Request, passcode: unknown): Promise<string> {
  const p = checkShape(passcode);
  if (!(await needsSetup())) throw new HttpError(409, 'A passcode is already set. Sign in instead.');
  // Only the first caller wins on a fresh deployment.
  await q.run('INSERT OR IGNORE INTO es_settings (key, value) VALUES (?, ?)', 'passcode', JSON.stringify(await hashPasscode(p)));
  const stored = await getSetting<string>('passcode');
  if (!stored || !(await matches(p, stored))) throw new HttpError(409, 'A passcode was just set from another device.');
  return startSession(req);
}

export async function login(req: Request, passcode: unknown): Promise<string> {
  await guardTries();
  const stored = await storedHash();
  if (!stored) throw new HttpError(409, 'No passcode is set yet.');
  if (typeof passcode !== 'string' || !(await matches(passcode, stored))) {
    await q.run('INSERT INTO es_attempts (at) VALUES (?)', Date.now());
    throw new HttpError(401, 'That passcode is not right.');
  }
  return startSession(req);
}

export async function logout(req: Request): Promise<string> {
  const token = tokenFrom(req);
  if (token) await q.run('DELETE FROM es_sessions WHERE hash = ?', sha256(token));
  return cookie('x'.repeat(32), 0);
}

/** Changing the passcode signs out every other device. */
export async function changePasscode(req: Request, current: unknown, next: unknown): Promise<string> {
  const p = checkShape(next);
  const stored = await storedHash();
  if (stored && (typeof current !== 'string' || !(await matches(current, stored)))) {
    throw new HttpError(401, 'The current passcode is not right.');
  }
  await putSetting('passcode', await hashPasscode(p));
  await q.run('DELETE FROM es_sessions');
  return startSession(req);
}

export async function signOutEverywhere() {
  await q.run('DELETE FROM es_sessions');
}

export { deleteSetting };
