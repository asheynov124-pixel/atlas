import crypto from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { config } from './config.js';
import { encrypt } from './secrets.js';
import { getRaw, setRaw } from './settings.js';

/**
 * Single-owner auth for a box that is reachable from the internet through a tunnel.
 *
 *  - Passcode hashed with scrypt.
 *  - Session = signed, expiring cookie (HttpOnly, SameSite=Strict, Secure behind HTTPS).
 *  - Every state-changing /api request must carry `x-atlas: 1`. Browsers cannot attach a
 *    custom header cross-origin without a CORS preflight we never grant, so this blocks CSRF —
 *    including from AI-generated preview apps, which run in an opaque, sandboxed origin.
 *  - Login attempts are rate limited per IP.
 */
const COOKIE = 'atlas_session';
const TTL_MS = 30 * 24 * 3600 * 1000;

let _signKey: Buffer | null = null;
function signKey(): Buffer {
  if (_signKey) return _signKey;
  let stored = getRaw<string | null>('sessionKey', null);
  if (!stored) {
    stored = crypto.randomBytes(32).toString('base64');
    setRaw('sessionKey', stored);
  }
  _signKey = Buffer.from(stored, 'base64');
  return _signKey;
}

export function sign(payload: string): string {
  return crypto.createHmac('sha256', signKey()).update(payload).digest('base64url');
}

export function verifySigned(payload: string, sig: string): boolean {
  const expected = Buffer.from(sign(payload));
  const got = Buffer.from(sig);
  return expected.length === got.length && crypto.timingSafeEqual(expected, got);
}

function hashPass(pass: string, salt: string) {
  return crypto.scryptSync(pass, salt, 64).toString('base64');
}

export function passcodeIsSet(): boolean {
  return !!config.passcode || !!getRaw<any>('auth', null);
}

export function setPasscode(pass: string) {
  if (pass.length < 8) throw new Error('Use at least 8 characters.');
  const salt = crypto.randomBytes(16).toString('base64');
  setRaw('auth', { salt, hash: hashPass(pass, salt) });
  // Rotating the signing key logs out every other session.
  setRaw('sessionKey', crypto.randomBytes(32).toString('base64'));
  _signKey = null;
}

export function checkPasscode(pass: string): boolean {
  if (config.passcode) {
    const a = Buffer.from(pass);
    const b = Buffer.from(config.passcode);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  const stored = getRaw<{ salt: string; hash: string } | null>('auth', null);
  if (!stored) return false;
  const a = Buffer.from(hashPass(pass, stored.salt));
  const b = Buffer.from(stored.hash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function isHttps(c: Context) {
  return c.req.header('x-forwarded-proto') === 'https' || c.req.url.startsWith('https:');
}

export function issueSession(c: Context) {
  const exp = Date.now() + TTL_MS;
  const payload = `v1.${exp}`;
  setCookie(c, COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    sameSite: 'Strict',
    secure: isHttps(c),
    path: '/',
    maxAge: TTL_MS / 1000,
  });
}

export function clearSession(c: Context) {
  deleteCookie(c, COOKIE, { path: '/' });
}

export function hasSession(c: Context): boolean {
  if (config.auth === 'off') return true;
  const raw = getCookie(c, COOKIE);
  if (!raw) return false;
  const i = raw.lastIndexOf('.');
  if (i < 0) return false;
  const payload = raw.slice(0, i);
  const sig = raw.slice(i + 1);
  if (!verifySigned(payload, sig)) return false;
  const exp = Number(payload.split('.')[1]);
  return Number.isFinite(exp) && exp > Date.now();
}

const attempts = new Map<string, { n: number; until: number }>();
export function loginAllowed(ip: string): boolean {
  const a = attempts.get(ip);
  return !a || a.until < Date.now() || a.n < 8;
}
export function noteFailedLogin(ip: string) {
  const a = attempts.get(ip);
  if (!a || a.until < Date.now()) attempts.set(ip, { n: 1, until: Date.now() + 15 * 60_000 });
  else a.n++;
}

const PUBLIC_API = [/^\/api\/auth\//, /^\/api\/health$/, /^\/api\/app-runtime\//, /^\/api\/public\//];

/** Gate for /api/*. */
/** Tells the page this 401 is Atlas's own. Others, like a refusal passed on from GitHub, don't mean you are signed out. */
export const SIGNED_OUT = 'x-atlas-signed-out';

export const requireAuth: MiddlewareHandler = async (c, next) => {
  const p = c.req.path;
  if (PUBLIC_API.some((r) => r.test(p))) return next();
  if (!hasSession(c)) return c.json({ error: 'unauthorized' }, 401, { [SIGNED_OUT]: '1' });
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.header('x-atlas') !== '1') {
    return c.json({ error: 'missing x-atlas header' }, 403);
  }
  return next();
};

/** Per-project token handed to sandboxed preview apps so they can reach their own data only. */
export function runtimeToken(projectId: string) {
  return sign(`rt.${projectId}`);
}
export function checkRuntimeToken(projectId: string, token: string | undefined) {
  return !!token && verifySigned(`rt.${projectId}`, token);
}

/** API keys for deployed agents (shown once, stored encrypted-at-rest as a hash). */
export function newApiKey() {
  const key = `atl_${crypto.randomBytes(24).toString('base64url')}`;
  return { key, hash: crypto.createHash('sha256').update(key).digest('hex') };
}
export function hashApiKey(key: string) {
  return crypto.createHash('sha256').update(key).digest('hex');
}

export { encrypt };
