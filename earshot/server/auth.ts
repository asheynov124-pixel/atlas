// One person, one passcode. A fresh deployment asks for one (on Vercel, through
// the variable below); an upgraded deployment keeps the passcode chosen in
// Earshot 1 (stored in its kv table, same scrypt format), so nothing changes
// for the person signing in.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { promisify } from 'node:util';
import { sha256 } from './crypto.js';
import { CLOUD, db, deleteSetting, getSetting, now, putSetting, q } from './db.js';
import { HttpError } from './http.js';
import { RESET_REVIEW } from './settings.js';

const derive = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
export const COOKIE = 'earshot2';
const YEAR = 365 * 24 * 3600;
/** For a new passcode only: a shorter one already in use keeps working. */
const MIN_LENGTH = 8;
const MAX_LENGTH = 200;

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
// is not undone while the variable is still there, and neither is a newer
// reset by an earlier deployment that still holds an older value.
//
// The same variable sets the first passcode of a new deployment on Vercel,
// because its web address is public before its owner has opened it.
export const RESET_VARIABLE = 'EARSHOT_NEW_PASSCODE';

export function resetVariableSet(): boolean {
  return Boolean(process.env[RESET_VARIABLE]);
}

/** The variable's value once this instance has dealt with it, so the scrypt check runs once, not per request. */
let settled: string | null = null;
let problem: string | undefined;

/** Why the variable's value was not used, for the lock screen. */
export function resetProblem(): string | undefined {
  return resetVariableSet() ? problem : undefined;
}

/** The last value used, and, under this key plus a suffix, every value ever used. */
const USED = 'passcodeResetUsed';
const usedKey = (hash: string) => `${USED}:${hash.split(':')[0]}`;

async function applyResetVariable() {
  const wanted = process.env[RESET_VARIABLE];
  if (!wanted || wanted === settled) return;
  // Another instance may apply a value while this one is checking; then look again.
  for (let i = 0; i < 5; i++) {
    const rows = await q.all(`SELECT key, value FROM es_settings WHERE key LIKE '${USED}%'`);
    let used = false;
    for (const row of rows) used ||= await matches(wanted, JSON.parse(row.value as string) as string);
    const fits = wanted.length >= MIN_LENGTH && wanted.length <= MAX_LENGTH;
    const last = (rows.find((row) => row.key === USED)?.value as string | undefined) ?? null;
    if (used || !fits || (await reset(await hashPasscode(wanted), last))) {
      problem = used || fits ? undefined : `The passcode in ${RESET_VARIABLE} was not used: it needs at least ${MIN_LENGTH} characters${wanted.length > MAX_LENGTH ? ` and at most ${MAX_LENGTH}` : ''}.`;
      settled = wanted;
      return;
    }
  }
  throw new Error('The passcode reset could not be applied.');
}

/** Swaps the passcode in one transaction, unless a reset other than `last` came first. True when it was swapped. */
async function reset(hash: string, last: string | null): Promise<boolean> {
  const current = `(SELECT value FROM es_settings WHERE key = '${USED}') IS ?`;
  const put = (key: string, value: string) => ({
    sql: `INSERT INTO es_settings (key, value) SELECT ?, ? WHERE ${current} ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    args: [key, value, last],
  });
  const value = JSON.stringify(hash);
  const results = await (await db()).batch(
    [
      put('passcode', value),
      put(usedKey(hash), value),
      ...(last ? [put(usedKey(JSON.parse(last) as string), last)] : []),
      // Whoever held the old passcode may have chosen where recordings are sent.
      {
        sql: `INSERT OR REPLACE INTO es_settings (key, value) SELECT '${RESET_REVIEW}', 'true' WHERE ${current} AND (
          EXISTS (SELECT 1 FROM es_settings WHERE key LIKE 'secret:%')
          OR EXISTS (SELECT 1 FROM es_settings WHERE key = 'prefs' AND COALESCE(json_extract(value, '$.customBaseUrl'), '') <> ''))`,
        args: [last],
      },
      { sql: `INSERT OR REPLACE INTO es_devices (hash, at) SELECT hash, ? FROM es_sessions WHERE ${current}`, args: [Date.now(), last] },
      { sql: `DELETE FROM es_sessions WHERE ${current}`, args: [last] },
      { sql: `DELETE FROM es_attempts WHERE ${current}`, args: [last] },
      put(USED, value),
    ],
    'write',
  );
  return results.at(-1)!.rowsAffected === 1;
}

/**
 * The stored passcode hash: Earshot 2's own, else the one from Earshot 1, which
 * is copied over the first time it is read. "None" means a stranger may choose
 * one, so anything that cannot be read is an error, never "none".
 */
async function storedHash(): Promise<string | null> {
  await applyResetVariable();
  const mine = await getSetting<string>('passcode');
  if (mine) return mine;
  if (!(await q.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'kv'`))) return null;
  const row = await q.get(`SELECT value FROM kv WHERE key = 'passcode'`);
  if (!row) return null;
  const v = String(row.value ?? '');
  const hash: unknown = v.startsWith('"') ? JSON.parse(v) : v;
  if (typeof hash !== 'string' || !hash.includes(':')) throw new Error('The passcode saved by Earshot 1 could not be read.');
  await q.run('INSERT OR IGNORE INTO es_settings (key, value) VALUES (?, ?)', 'passcode', JSON.stringify(hash));
  return (await getSetting<string>('passcode')) ?? hash;
}

export async function needsSetup(): Promise<boolean> {
  return !(await storedHash());
}

/** On Vercel only the account holder may choose the first passcode. */
export const SETUP_IN_VERCEL = CLOUD;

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

/** Ends one session, or all of them. Their devices are remembered, but only for counting tries. */
async function endSessions(hash?: string) {
  await q.run('DELETE FROM es_devices WHERE at < ?', Date.now() - YEAR * 1000);
  const [where, args] = hash ? [' WHERE hash = ?', [hash]] : ['', []];
  await q.run(`INSERT OR REPLACE INTO es_devices (hash, at) SELECT hash, ? FROM es_sessions${where}`, Date.now(), ...args);
  await q.run(`DELETE FROM es_sessions${where}`, ...args);
}

// ---- wrong tries ---------------------------------------------------------------
// Each caller has its own allowance, so one stranger's guesses never use up the
// owner's. All strangers together also share one, because addresses are cheap.
// Devices that have signed in before are counted apart from strangers.
const MINUTES_10 = 10 * 60_000;
const DAY = 24 * 3600_000;
const TRIES = { each: 8, eachPerDay: 24, together: 40, togetherPerDay: 240 };

/** The network address of the caller. Both servers set this header themselves; a value sent by the caller is replaced. */
function address(req: Request): string {
  const ip = (req.headers.get('x-real-ip') ?? '').replace(/^::ffff:(?=\d+\.)/i, '');
  if (isIP(ip) !== 6) return ip || 'unknown';
  // One IPv6 connection owns a whole /64, so that is what counts as an address.
  const [left, right] = ip.split('::').map((x) => x.split(':').filter(Boolean));
  const groups = right ? [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':')}::/64`;
}

async function caller(req: Request): Promise<string> {
  const token = tokenFrom(req);
  if (token) {
    const hash = sha256(token);
    if (await q.get('SELECT 1 FROM es_sessions WHERE hash = ?', hash)) return `session:${hash}`;
    if (await q.get('SELECT 1 FROM es_devices WHERE hash = ?', hash)) return `device:${hash}`;
  }
  return `address:${address(req)}`;
}

/**
 * Checks a passcode, within the limits. The try is written down before the slow
 * check and taken back if the passcode is right, so guesses sent together are
 * counted like guesses sent in turn.
 */
async function check(req: Request, passcode: unknown, stored: string, wrong: string) {
  const who = await caller(req);
  const at = Date.now();
  await q.run('DELETE FROM es_attempts WHERE at < ?', at - DAY);
  const { rows } = await q.run(
    `INSERT INTO es_attempts (at, who) SELECT ?, ? FROM (
       SELECT COUNT(*) AS together_day, COALESCE(SUM(at >= ?), 0) AS together,
         COALESCE(SUM(who = ?), 0) AS each_day, COALESCE(SUM(who = ? AND at >= ?), 0) AS each
       FROM es_attempts WHERE COALESCE(who, 'address:') LIKE ?)
     WHERE each < ? AND each_day < ? AND together < ? AND together_day < ? RETURNING rowid AS id`,
    at,
    who,
    at - MINUTES_10,
    who,
    who,
    at - MINUTES_10,
    `${who.split(':')[0]}:%`,
    TRIES.each,
    TRIES.eachPerDay,
    TRIES.together,
    TRIES.togetherPerDay,
  );
  if (!rows.length) throw new HttpError(429, 'Too many tries. Wait ten minutes, then try again. After many wrong tries it can take a day.');
  const takeBack = () => q.run('DELETE FROM es_attempts WHERE rowid = ? AND at = ? AND who = ?', rows[0].id, at, who);
  if (typeof passcode === 'string' && (await matches(passcode, stored))) await takeBack();
  else throw new HttpError(401, wrong);
}

function checkShape(passcode: unknown): string {
  if (typeof passcode !== 'string' || passcode.length < MIN_LENGTH || passcode.length > MAX_LENGTH) {
    throw new HttpError(400, `Use at least ${MIN_LENGTH} characters.`);
  }
  return passcode;
}

export async function setup(req: Request, passcode: unknown): Promise<string> {
  if (!(await needsSetup())) throw new HttpError(409, 'A passcode is already set. Sign in instead.');
  if (SETUP_IN_VERCEL) throw new HttpError(403, `Set the first passcode in Vercel: add ${RESET_VARIABLE} to the environment variables, then redeploy.`);
  const p = checkShape(passcode);
  // Only the first caller wins on a fresh deployment.
  await q.run('INSERT OR IGNORE INTO es_settings (key, value) VALUES (?, ?)', 'passcode', JSON.stringify(await hashPasscode(p)));
  const stored = await getSetting<string>('passcode');
  if (!stored || !(await matches(p, stored))) throw new HttpError(409, 'A passcode was just set from another device.');
  return startSession(req);
}

export async function login(req: Request, passcode: unknown): Promise<string> {
  const stored = await storedHash();
  if (!stored) throw new HttpError(409, 'No passcode is set yet.');
  await check(req, passcode, stored, 'That passcode is not right.');
  return startSession(req);
}

/** Ends the session. The cookie stays, as the mark of a device that signed in before; it opens nothing. */
export async function logout(req: Request): Promise<string> {
  const token = tokenFrom(req);
  if (!token) return cookie('x'.repeat(32), 0);
  await endSessions(sha256(token));
  return cookie(token, YEAR);
}

/** Changing the passcode signs out every other device. */
export async function changePasscode(req: Request, current: unknown, next: unknown): Promise<string> {
  const p = checkShape(next);
  const stored = await storedHash();
  if (stored) await check(req, current, stored, 'The current passcode is not right.');
  await putSetting('passcode', await hashPasscode(p));
  await endSessions();
  return startSession(req);
}

export async function signOutEverywhere() {
  await endSessions();
}

export { deleteSetting };
