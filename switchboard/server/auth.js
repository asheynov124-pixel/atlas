// Single-owner sign-in: one password, cookie sessions, and throttled login.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SESSION_DAYS = 30;
const COOKIE = 'sb_session';

function scrypt(password, salt) {
  return crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 });
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${scrypt(password, salt).toString('base64')}`;
}

export function verifyPassword(password, stored) {
  const [scheme, saltB64, hashB64] = String(stored || '').split('$');
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = scrypt(password, Buffer.from(saltB64, 'base64'));
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function generatePassword() {
  // 20 characters from an alphabet without look-alikes (no 0/O, 1/l/I).
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(20);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
  return [0, 5, 10, 15].map((i) => chars.slice(i, i + 5).join('')).join('-');
}

export class Auth {
  constructor(store) {
    this.store = store;
    this.envPassword = process.env.SWITCHBOARD_PASSWORD || '';
    // Two doors, each with its own lock: the public address, and everything
    // else (this computer and a private network). A stranger who trips the
    // public lock does not lock the owner's private way in.
    this.doors = { public: newDoor(), private: newDoor() };
    this.initialPasswordFile = path.join(store.dir, 'initial-password.txt');
    this.firstRunPassword = null;
    this.#matchSessionsToEnvPassword();

    if (!this.envPassword && !store.config.passwordHash) {
      const password = generatePassword();
      store.config.passwordHash = hashPassword(password);
      fs.writeFileSync(this.initialPasswordFile, password + '\n', { mode: 0o600 });
      store.saveConfig();
      this.firstRunPassword = password;
    }
    this.#pruneSessions();
  }

  get managedByEnv() {
    return Boolean(this.envPassword);
  }

  checkPassword(password) {
    if (typeof password !== 'string' || !password) return false;
    if (this.envPassword) {
      const a = Buffer.from(sha256(password));
      const b = Buffer.from(sha256(this.envPassword));
      return crypto.timingSafeEqual(a, b);
    }
    return verifyPassword(password, this.store.config.passwordHash);
  }

  // Returns the number of seconds the caller must wait, or 0 if it may try.
  throttle(ip, door = 'private') {
    const now = Date.now();
    const { failures, lock } = this.doors[door];
    return Math.max(waitLeft(failures.get(ip), now), waitLeft(lock, now));
  }

  recordFailure(ip, door = 'private') {
    const now = Date.now();
    const at = this.doors[door];
    at.failures.set(ip, strike(at.failures.get(ip), now, { forgiveQuiet: true }));
    at.lock = strike(at.lock, now, { forgiveQuiet: false });
    if (at.failures.size > 5000) evictUnlocked(at.failures);
  }

  // A correct password clears the door it came through, and only that one.
  recordSuccess(ip, door = 'private') {
    this.doors[door].failures.delete(ip);
    this.doors[door].lock = { count: 0, lockedUntil: 0, last: 0 };
  }

  createSession() {
    const token = crypto.randomBytes(32).toString('base64url');
    this.store.config.sessions[sha256(token)] = { createdAt: Date.now(), seenAt: Date.now() };
    this.store.saveConfig();
    return token;
  }

  sessionFromRequest(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (!token) return null;
    const key = sha256(token);
    const session = this.store.config.sessions[key];
    if (!session) return null;
    if (expired(session)) {
      delete this.store.config.sessions[key];
      this.store.saveConfig();
      return null;
    }
    return { key, ...session };
  }

  // Whether a session that was good earlier still is. Anything that stays
  // open after the sign-in check has to keep asking this.
  sessionStands(key) {
    const session = this.store.config.sessions[key];
    return Boolean(session) && !expired(session);
  }

  destroySession(key) {
    delete this.store.config.sessions[key];
    return this.store.saveConfig();
  }

  destroyAllSessions() {
    this.store.config.sessions = {};
    return this.store.saveConfig();
  }

  async changePassword(current, next) {
    if (this.managedByEnv) throw new Error('The password is set by the SWITCHBOARD_PASSWORD environment variable, so it has to be changed there.');
    if (!this.checkPassword(current)) throw new Error('The current password is not correct.');
    if (typeof next !== 'string' || next.length < 10) throw new Error('Choose a new password of at least 10 characters.');
    this.store.config.passwordHash = hashPassword(next);
    this.store.config.sessions = {};
    await this.store.saveConfig();
    fs.rmSync(this.initialPasswordFile, { force: true });
  }

  cookieHeader(token, secure) {
    const parts = [`${COOKIE}=${token}`, 'HttpOnly', 'SameSite=Strict', 'Path=/', `Max-Age=${SESSION_DAYS * 86_400}`];
    if (secure) parts.push('Secure');
    return parts.join('; ');
  }

  clearCookieHeader() {
    return `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;
  }

  // Sessions belong to the password that opened them. A password set from
  // outside changes while this app is stopped, so a salted hash of the last
  // one is kept and compared at the start.
  #matchSessionsToEnvPassword() {
    const { config } = this.store;
    const known = config.envPasswordHash;
    if (this.envPassword ? verifyPassword(this.envPassword, known) : !known) return;
    config.sessions = {};
    if (this.envPassword) config.envPasswordHash = hashPassword(this.envPassword);
    else delete config.envPasswordHash;
    this.store.saveConfig();
  }

  #pruneSessions() {
    let changed = false;
    for (const [key, s] of Object.entries(this.store.config.sessions)) {
      if (expired(s)) {
        delete this.store.config.sessions[key];
        changed = true;
      }
    }
    if (changed) this.store.saveConfig();
  }
}

function expired(session) {
  return Date.now() - session.createdAt > SESSION_DAYS * 86_400_000;
}

// One password for the whole app, so each door also has one lock shared by
// every address. A new address does not get a fresh set of tries.
function newDoor() {
  return { failures: new Map(), lock: { count: 0, lockedUntil: 0, last: 0 } };
}

// Drop old addresses that are not locked. A lock that is still running stays.
function evictUnlocked(failures) {
  const now = Date.now();
  for (const [key, rec] of failures) {
    if (failures.size <= 4000) return;
    if (!rec || rec.lockedUntil <= now) failures.delete(key);
  }
}

function waitLeft(rec, now) {
  if (!rec || rec.lockedUntil <= now) return 0;
  return Math.ceil((rec.lockedUntil - now) / 1000);
}

// Five free tries, then a lock that doubles each time: 30s, 60s, 2m ... capped at 15m.
// A door's shared lock does not forgive a quiet gap. Waiting, or arriving from a
// new address, does not start the count over. A correct password does.
function strike(rec, now, { forgiveQuiet }) {
  const next = rec ? { ...rec } : { count: 0, lockedUntil: 0, last: 0 };
  const quiet = now - next.last > 15 * 60_000;
  if (forgiveQuiet && next.lockedUntil <= now && quiet) next.count = 0;
  next.count += 1;
  next.last = now;
  if (next.count >= 5) next.lockedUntil = now + Math.min(15 * 60_000, 30_000 * 2 ** (next.count - 5));
  return next;
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function fromThisComputer(req) {
  const remote = req.socket.remoteAddress || '';
  return remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
}

function cloudflareAddress(req) {
  const cf = req.headers['cf-connecting-ip'];
  return fromThisComputer(req) && typeof cf === 'string' ? cf : '';
}

// Which door a sign-in came through. Cloudflare names the visitor on all
// public traffic. That header counts only when the tunnel on this computer
// passed it on, so a direct caller cannot pick a door by sending it.
export function signInDoor(req) {
  return cloudflareAddress(req) ? 'public' : 'private';
}

// The address to throttle on. When the socket is a local proxy (a tunnel
// running on this machine), trust the forwarding header it sets.
export function clientIp(req) {
  const remote = req.socket.remoteAddress || '';
  if (fromThisComputer(req)) {
    const cf = cloudflareAddress(req);
    if (cf) return cf;
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff) return xff.split(',').pop().trim();
  }
  return remote;
}

export function isSecureRequest(req) {
  return Boolean(req.socket.encrypted) || req.headers['x-forwarded-proto'] === 'https';
}

// A browser sends Origin on cross-site requests and on WebSocket handshakes.
// If it is present it must name this server.
export function sameOrigin(req, { required = false } = {}) {
  const origin = req.headers.origin;
  if (!origin) return !required;
  try {
    // Some hosting proxies rewrite Host and pass the public name along in
    // X-Forwarded-Host. A page on another site cannot set that header on a
    // request the browser will send, so it is safe to accept either.
    const host = new URL(origin).host;
    return host === req.headers.host || host === req.headers['x-forwarded-host'];
  } catch {
    return false;
  }
}
