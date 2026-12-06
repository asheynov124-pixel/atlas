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
    this.failures = new Map();
    this.globalFailures = [];
    this.initialPasswordFile = path.join(store.dir, 'initial-password.txt');
    this.firstRunPassword = null;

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
  throttle(ip) {
    const now = Date.now();
    this.globalFailures = this.globalFailures.filter((t) => now - t < 10 * 60_000);
    if (this.globalFailures.length >= 40) return 120;
    const rec = this.failures.get(ip);
    if (rec && rec.lockedUntil > now) return Math.ceil((rec.lockedUntil - now) / 1000);
    return 0;
  }

  recordFailure(ip) {
    const now = Date.now();
    this.globalFailures.push(now);
    const rec = this.failures.get(ip) || { count: 0, lockedUntil: 0, last: 0 };
    if (now - rec.last > 15 * 60_000) rec.count = 0;
    rec.count += 1;
    rec.last = now;
    // Five free tries, then a lock that doubles each time: 30s, 60s, 2m ... capped at 15m.
    if (rec.count >= 5) rec.lockedUntil = now + Math.min(15 * 60_000, 30_000 * 2 ** (rec.count - 5));
    this.failures.set(ip, rec);
    if (this.failures.size > 5000) this.failures.clear();
  }

  recordSuccess(ip) {
    this.failures.delete(ip);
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
    if (Date.now() - session.createdAt > SESSION_DAYS * 86_400_000) {
      delete this.store.config.sessions[key];
      this.store.saveConfig();
      return null;
    }
    return { key, ...session };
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

  #pruneSessions() {
    const now = Date.now();
    let changed = false;
    for (const [key, s] of Object.entries(this.store.config.sessions)) {
      if (now - s.createdAt > SESSION_DAYS * 86_400_000) {
        delete this.store.config.sessions[key];
        changed = true;
      }
    }
    if (changed) this.store.saveConfig();
  }
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

// The address to throttle on. When the socket is a local proxy (a tunnel
// running on this machine), trust the forwarding header it sets.
export function clientIp(req) {
  const remote = req.socket.remoteAddress || '';
  const local = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  if (local) {
    const cf = req.headers['cf-connecting-ip'];
    if (typeof cf === 'string' && cf) return cf;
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
