import crypto from 'node:crypto';
import { all, get, run } from '../db.js';
import { decrypt, encrypt } from '../secrets.js';
import { sign, verifySigned } from '../auth.js';
import { HttpError, id } from '../util.js';

/**
 * Private links to an app: one for each person, with its own passcode and end date.
 *
 * A link opens a page that asks for the passcode. The right one leaves a cookie that works for that link
 * only. The app inside gets a pass of its own, and every request it makes is checked against the link
 * again, so turning a link off, letting it end or changing its passcode stops a page that is already open.
 * None of this ever touches the owner's own session.
 */
export interface Share {
  id: string;
  project_id: string;
  /** The hard-to-guess part of the address. */
  link: string;
  /** Who it is for. */
  name: string;
  /** Encrypted, so the owner can read it out again later. */
  passcode: string;
  /** Goes up with every new passcode, which ends everything given out under the old one. */
  version: number;
  /** They start with an empty copy of the app's information, and never see the owner's. */
  own_data: number;
  /** AI requests a day, paid by the owner. 0 is none. */
  ai_per_day: number;
  ends_at: number;
  off_at: number | null;
  opens: number;
  last_opened_at: number | null;
  created_at: number;
  /** The owner's time zone, for naming the last day. */
  tz: string | null;
}

/** What the owner sees. */
export interface ShareView {
  id: string;
  name: string;
  path: string;
  passcode: string;
  ownData: boolean;
  ai: boolean;
  endsAt: number;
  state: 'on' | 'off' | 'ended';
  opens: number;
  lastOpenedAt: number | null;
}

export const AI_PER_DAY = 20;
const DAY = 864e5;
export const LONGEST_DAYS = 366;
const MAX_SHARES = 50;
export const PASS_MIN = 6;
/** What one guest may keep in their own copy. */
export const GUEST_BYTES = 20_000_000;

const WORDS = 'amber anchor apple arrow autumn bamboo basil beacon berry birch bramble breeze button canyon candle cedar cherry cinder clover cobalt comet copper coral cotton cricket daisy dune ember falcon fern fiddle forest garnet ginger glacier harbor hazel heron honey indigo island ivory jasper juniper kettle lagoon lantern lemon lilac linen lotus magnet maple marble meadow mint mosaic nectar nutmeg olive onyx orchid otter paper pebble pepper pine planet plum poppy prairie quartz quill raven reef ribbon river saffron sage sparrow spruce summit sunset teal thistle thunder timber topaz tulip velvet violet walnut willow winter'.split(' ');

/** Easy to read out over the phone. */
export function newPasscode() {
  return `${WORDS[crypto.randomInt(WORDS.length)]}-${WORDS[crypto.randomInt(WORDS.length)]}-${String(crypto.randomInt(100)).padStart(2, '0')}`;
}

const stateOf = (s: Share): ShareView['state'] => (s.off_at ? 'off' : s.ends_at <= Date.now() ? 'ended' : 'on');

export function viewOf(s: Share): ShareView {
  let passcode = '';
  try {
    passcode = decrypt(s.passcode);
  } catch {
    /* The key file was replaced: a new passcode has to be set. */
  }
  return { id: s.id, name: s.name, path: `/s/${s.link}/`, passcode, ownData: !!s.own_data, ai: s.ai_per_day > 0, endsAt: s.ends_at, state: stateOf(s), opens: s.opens, lastOpenedAt: s.last_opened_at };
}

export const listShares = (pid: string): ShareView[] => all<Share>('SELECT * FROM app_shares WHERE project_id = ? ORDER BY created_at DESC', pid).map(viewOf);

export function getShare(pid: string, sid: string): Share {
  const s = get<Share>('SELECT * FROM app_shares WHERE id = ? AND project_id = ?', sid, pid);
  if (!s) throw new HttpError(404, 'That link no longer exists.');
  return s;
}

function readName(v: unknown) {
  const name = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!name) throw new HttpError(400, 'Say who it’s for.');
  return name;
}
function readEnd(v: unknown) {
  const t = typeof v === 'number' ? Math.round(v) : NaN;
  if (!Number.isFinite(t)) throw new HttpError(400, 'Choose when the link ends.');
  if (t <= Date.now()) throw new HttpError(400, 'Choose an end date that hasn’t passed.');
  if (t > Date.now() + LONGEST_DAYS * DAY) throw new HttpError(400, 'A link can last up to a year.');
  return t;
}
function readZone(v: unknown) {
  try {
    return typeof v === 'string' && v.length < 60 && new Intl.DateTimeFormat('en', { timeZone: v }) ? v : null;
  } catch {
    return null;
  }
}
/** The last day in words, as the owner sees it. */
export const lastDay = (s: Share) => new Date(s.ends_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: s.tz ?? undefined });
function readPasscode(v: unknown) {
  const p = String(v ?? '').trim();
  if (p.length < PASS_MIN) throw new HttpError(400, `Use at least ${PASS_MIN} characters for the passcode.`);
  if (p.length > 100) throw new HttpError(400, 'That passcode is too long.');
  return p;
}

export function createShare(pid: string, b: any): ShareView {
  const name = readName(b?.name), ends = readEnd(b?.endsAt);
  const pass = b?.passcode ? readPasscode(b.passcode) : newPasscode();
  const n = get<{ n: number }>('SELECT COUNT(*) AS n FROM app_shares WHERE project_id = ?', pid)?.n ?? 0;
  if (n >= MAX_SHARES) throw new HttpError(400, 'That’s a lot of links for one app. Delete some old ones first.');
  const sid = id('shr_');
  run(
    'INSERT INTO app_shares (id, project_id, link, name, passcode, own_data, ai_per_day, ends_at, created_at, tz) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    sid, pid, crypto.randomBytes(12).toString('base64url'), name, encrypt(pass), b?.ownData === false ? 0 : 1, b?.ai === true ? AI_PER_DAY : 0, ends, Date.now(), readZone(b?.tz),
  );
  return viewOf(getShare(pid, sid));
}

export function updateShare(pid: string, sid: string, b: any): ShareView {
  const s = getShare(pid, sid);
  const name = b?.name === undefined ? s.name : readName(b.name);
  const ends = b?.endsAt === undefined ? s.ends_at : readEnd(b.endsAt);
  const off = b?.on === undefined ? s.off_at : b.on ? null : (s.off_at ?? Date.now());
  if (b?.on === true && ends <= Date.now()) throw new HttpError(400, 'Choose a new end date first.');
  const ai = b?.ai === undefined ? s.ai_per_day : b.ai ? AI_PER_DAY : 0;
  // A new passcode, and coming back from "off", both ask everybody to unlock it again.
  const pass = b?.passcode === undefined ? null : b.passcode === '' ? newPasscode() : readPasscode(b.passcode);
  const again = pass !== null || (s.off_at !== null && off === null);
  run('UPDATE app_shares SET name = ?, ends_at = ?, off_at = ?, ai_per_day = ?, passcode = ?, version = ?, tz = ? WHERE id = ?', name, ends, off, ai, pass === null ? s.passcode : encrypt(pass), s.version + (again ? 1 : 0), readZone(b?.tz) ?? s.tz, sid);
  if (again) wrong.delete(sid);
  return viewOf(getShare(pid, sid));
}

/** Where a guest's own copy of the app's information is kept. */
const copyOf = (sid: string) => `share:${sid}`;

function forget(sid: string) {
  run('DELETE FROM app_data WHERE project_id = ?', copyOf(sid));
  run('DELETE FROM app_kv WHERE project_id = ?', copyOf(sid));
  run('DELETE FROM app_shares WHERE id = ?', sid);
  wrong.delete(sid);
  asked.delete(sid);
}
export function deleteShare(pid: string, sid: string) {
  forget(getShare(pid, sid).id);
}
export function deleteShares(pid: string) {
  for (const s of all<{ id: string }>('SELECT id FROM app_shares WHERE project_id = ?', pid)) forget(s.id);
}

// ——— the guest's side ———

/** The link, if it still works. */
export function liveShare(link: string): Share | null {
  const s = get<Share>('SELECT * FROM app_shares WHERE link = ?', link);
  return s && stateOf(s) === 'on' ? s : null;
}

/** Everything a guest is given is signed for this link, this passcode and one use only. */
const what = (s: Share, use: 'door' | 'files' | 'app') => `share.${use}.${s.id}.${s.version}`;
export const doorPass = (s: Share) => sign(what(s, 'door'));
export const doorOpen = (s: Share, cookie: string | undefined) => !!cookie && verifySigned(what(s, 'door'), cookie);
/** In the address of the app's pictures, whose requests carry no cookie from inside the sandbox. */
export const filesPass = (s: Share) => sign(what(s, 'files'));
export const filesOpen = (s: Share, key: string) => verifySigned(what(s, 'files'), key);
export const appPass = (s: Share) => `${s.id}.${sign(what(s, 'app'))}`;

/** The link a running app's request belongs to, if that link still works. */
export function shareOfPass(pid: string, pass: string | undefined): Share | null {
  const i = pass?.indexOf('.') ?? -1;
  if (!pass || i < 0) return null;
  const s = get<Share>('SELECT * FROM app_shares WHERE id = ? AND project_id = ?', pass.slice(0, i), pid);
  return s && stateOf(s) === 'on' && verifySigned(what(s, 'app'), pass.slice(i + 1)) ? s : null;
}

/** Whose information the app works with: the owner's, or this guest's own copy. */
export const spaceOf = (s: Share) => (s.own_data ? copyOf(s.id) : s.project_id);

/**
 * Wrong tries are counted for the link, not the visitor, because where a visitor comes from can be faked.
 * They never count towards the owner's own sign-in.
 */
const TRIES = 10;
const WAIT = 15 * 60_000;
/** `rounds` is how often every try was used up. Each time, the wait doubles, up to a day. */
const wrong = new Map<string, { n: number; until: number; rounds: number }>();

export function tryPasscode(s: Share, given: string): 'yes' | 'no' | 'wait' {
  const w = wrong.get(s.id) ?? { n: 0, until: 0, rounds: 0 };
  if (w.until <= Date.now()) w.n = 0;
  if (w.n >= TRIES) return 'wait';
  const hash = (v: string) => crypto.createHash('sha256').update(v.trim().toLowerCase()).digest();
  let right = '';
  try {
    right = decrypt(s.passcode);
  } catch {
    /* handled below */
  }
  if (right && crypto.timingSafeEqual(hash(given), hash(right))) {
    wrong.delete(s.id);
    return 'yes';
  }
  if (!w.n) w.until = Date.now() + WAIT;
  if (++w.n >= TRIES) w.until = Date.now() + Math.min(DAY, WAIT * 2 ** w.rounds++);
  wrong.set(s.id, w);
  return 'no';
}

export const noteOpened = (s: Share) => run('UPDATE app_shares SET opens = opens + 1, last_opened_at = ? WHERE id = ?', Date.now(), s.id);

/** One more AI request for this guest today, or false when the day's are used up. */
const asked = new Map<string, number[]>();
export function mayAsk(s: Share): boolean {
  const today = (asked.get(s.id) ?? []).filter((t) => t > Date.now() - DAY);
  if (today.length >= s.ai_per_day) return false;
  asked.set(s.id, [...today, Date.now()]);
  return true;
}

/** Whether a guest's own copy has room for this much more. */
export function hasRoom(s: Share, more: number): boolean {
  if (!s.own_data) return true;
  const size = (table: string, col: string) => get<{ n: number }>(`SELECT COALESCE(SUM(LENGTH(${col})), 0) AS n FROM ${table} WHERE project_id = ?`, copyOf(s.id))!.n;
  return size('app_data', 'data') + size('app_kv', 'value') + more <= GUEST_BYTES;
}
