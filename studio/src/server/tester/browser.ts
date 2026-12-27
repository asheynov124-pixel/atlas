import { spawnSync } from 'node:child_process';
import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import type { BrowserContext, Route } from 'playwright-core';
import { config } from '../config.js';
import { HttpError } from '../util.js';
import { renderApp, SANDBOX_CSP, staticFor } from '../builder/serve.js';
import { COLL, MAX_DOC, MAX_KEY, MAX_VALUE } from '../routes/appRuntime.js';
import { assertPublicUrl, refused, safeFetch } from '../research/fetch.js';

/**
 * A real browser for testing apps, on this machine.
 *
 * The code it runs was written by an AI or came from GitHub, so it is kept in a box:
 * - The browser has no network of its own. Its proxy leads nowhere, and every request it makes is
 *   answered here: the app's own files from disk, and public libraries through `safeFetch`, which
 *   refuses private addresses. So an app under test can't reach Atlas or anything else on the machine.
 * - The app gets pretend storage and pretend AI that last for one test. Nothing it does is saved or costs money.
 * - Where Atlas runs as root, the browser runs as "nobody".
 */
export const APP_ORIGIN = 'https://app-under-test.invalid';

const HOMES = [process.env.ATLAS_BROWSER_DIR, '/opt/atlas-browser', path.join(os.homedir(), '.cache/ms-playwright'), path.join(os.homedir(), 'Library/Caches/ms-playwright')];
const NAMES = ['chrome-headless-shell', 'headless_shell', 'chrome', 'chromium', 'Google Chrome for Testing', 'Chromium'];
const INSTALLED = ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'];

function find(dir: string, depth = 5): string | null {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const hit = entries.find((e) => NAMES.includes(e.name) && !e.isDirectory());
  if (hit) return path.join(dir, hit.name);
  if (depth) for (const e of entries.sort((a, b) => b.name.localeCompare(a.name))) {
    const f = e.isDirectory() && find(path.join(dir, e.name), depth - 1);
    if (f) return f;
  }
  return null;
}

let known: string | null | undefined;
/** The browser to test with, or null. Tests of Atlas itself only use one when they ask for it by name. */
export function browserPath(): string | null {
  const named = process.env.ATLAS_CHROMIUM;
  if (named) return named !== 'off' && fs.existsSync(named) ? named : null;
  if (config.devMock) return null;
  if (known === undefined || (known && !fs.existsSync(known))) known = HOMES.map((d) => d && find(d)).find(Boolean) || INSTALLED.find((p) => fs.existsSync(p)) || null;
  // Looked for again next time, so installing one doesn't need a restart.
  const found = known;
  if (!found) known = undefined;
  return found;
}

export const NO_BROWSER = 'This machine has no browser to test with yet. Run "npm run install-browser" in Atlas’s folder once.';

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** Whether a program can be started with no network at all here. Needs root, and not every container allows it. */
let boxed: boolean | undefined;
const canBox = () => (boxed ??= process.getuid?.() === 0 && spawnSync('unshare', ['--net', 'true'], { timeout: 3000 }).status === 0);

const PREFIX = 'atlas-browser-';
/** Ends a browser and everything it started. Its number is kept where the browser can't change it. */
function endBrowser(home: string) {
  try {
    const pid = Number(fs.readFileSync(path.join(home, 'pid'), 'utf8'));
    // Playwright gives the browser its own group, which holds all of its helpers.
    if (Number.isInteger(pid) && pid > 1) process.kill(-pid, 'SIGKILL');
  } catch {
    /* it has already gone */
  }
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

/** Folders left behind when Atlas itself was cut off in the middle of a test. Another copy of Atlas may be testing right now, so recent ones stay. */
export function clearOldBrowsers() {
  for (const n of fs.readdirSync(os.tmpdir())) {
    const home = path.join(os.tmpdir(), n);
    try {
      if (n.startsWith(PREFIX) && Date.now() - fs.statSync(home).mtimeMs > 10 * 60_000) endBrowser(home);
    } catch {
      /* not ours to clear */
    }
  }
}

/** One private browser for one test. `close` takes everything it left behind with it. */
export async function openBrowser(size: { width: number; height: number }, signal: AbortSignal): Promise<{ context: BrowserContext; close: () => Promise<void> }> {
  const exe = browserPath();
  if (!exe) throw new HttpError(503, NO_BROWSER);
  const { chromium } = await import('playwright-core');
  signal.throwIfAborted();
  // The folder belongs to Atlas. Only the two inside it are the browser's to write in.
  const home = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX));
  fs.chmodSync(home, 0o755);
  const profile = path.join(home, 'profile');
  const temp = path.join(home, 'temp');
  for (const p of [profile, temp]) fs.mkdirSync(p);
  // Started through a script that writes down its process number, so an app stuck in a loop can't keep the browser alive.
  const executablePath = path.join(home, 'browser.sh');
  const setpriv = ['/usr/bin/setpriv', '/bin/setpriv'].find((p) => fs.existsSync(p));
  const asNobody = process.getuid?.() === 0 && setpriv ? `${setpriv} --reuid=65534 --regid=65534 --clear-groups --no-new-privs -- ` : '';
  fs.writeFileSync(executablePath, `#!/bin/sh\necho $$ > ${quote(path.join(home, 'pid'))}\nexec ${canBox() ? 'unshare --net -- ' : ''}${asNobody}${quote(exe)} "$@"\n`, { mode: 0o755 });
  if (asNobody) for (const p of [profile, temp]) fs.chownSync(p, 65534, 65534);
  let ended: Promise<void> | undefined;
  try {
    const context = await chromium.launchPersistentContext(profile, {
      executablePath,
      headless: true,
      chromiumSandbox: false,
      viewport: size,
      deviceScaleFactor: 1,
      isMobile: size.width < 600,
      hasTouch: size.width < 600,
      serviceWorkers: 'block',
      acceptDownloads: false,
      ignoreHTTPSErrors: false,
      proxy: { server: 'http://127.0.0.1:9', bypass: '<-loopback>' },
      env: { HOME: temp, TMPDIR: temp, PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8' },
      args: ['--disable-dev-shm-usage', '--disable-gpu', '--renderer-process-limit=2', '--js-flags=--max-old-space-size=384', '--webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-background-networking', '--no-first-run'],
      timeout: 30_000,
    });
    const close = () => (ended ??= Promise.race([context.close().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]).then(() => endBrowser(home)));
    // With no network of its own the browser would tell apps they are offline, and they would act like it.
    await context.addInitScript("Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => true })");
    // Stopped while it was starting.
    if (signal.aborted) await close();
    signal.throwIfAborted();
    return { context, close };
  } catch (e) {
    endBrowser(home);
    throw e;
  }
}

// ——— answering everything the app asks for ———

/** Libraries that apps load from the web, kept for a while so the second test is quick. */
const libraries = new Map<string, { at: number; status: number; type: string; body: Buffer }>();
/** What one test may use: libraries at once, their size in all, and what the app may save. */
export const MOST = { atOnce: 4, bytes: 60_000_000, saved: 5_000_000 };
const KEEP = { ms: 60 * 60_000, bytes: 60_000_000, one: 12_000_000 };

/** Checks the very address that is connected to, so a name that changes its answer between the check and the call gets nowhere. */
const lookup: any = (host: string, o: dns.LookupOptions, cb: (e: Error | null, a?: any, family?: number) => void) =>
  dns.lookup(host, { ...o, all: true }, (e, all: any) => {
    if (e) return cb(e);
    if (process.env.ATLAS_ALLOW_PRIVATE_FETCH !== '1' && all.some((a: dns.LookupAddress) => refused(a.address))) return cb(new Error('Blocked address'));
    if (o.all) cb(null, all);
    else cb(null, all[0].address, all[0].family);
  });

type Got = { status: number; type: string; body: Buffer };
async function collect(parts: AsyncIterable<Uint8Array>, most: number) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const c of parts) {
    size += c.length;
    if (size > most) throw new Error('too big');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

/** Behind a proxy it is the proxy that looks names up, so there is no address here to check. */
const proxied = () => process.env.NODE_USE_ENV_PROXY === '1' || process.env.HTTPS_PROXY !== undefined || process.env.https_proxy !== undefined;

async function download(url: string, headers: Record<string, string>, signal: AbortSignal, most: number): Promise<Got> {
  if (proxied()) {
    const r = await safeFetch(url, { signal, timeoutMs: 20_000, headers });
    return { status: r.status, type: r.headers.get('content-type') ?? '', body: await collect(r.body as any, most) };
  }
  let at = url;
  for (let hop = 0; hop < 6; hop++) {
    const u = await assertPublicUrl(at);
    const res = await new Promise<http.IncomingMessage>((ok, no) => {
      const req = (u.protocol === 'https:' ? https : http).get(u, { lookup, headers: { ...headers, 'accept-encoding': 'identity' }, signal, timeout: 20_000, agent: false }, ok);
      req.on('timeout', () => req.destroy(new Error('too slow'))).on('error', no);
    });
    const next = res.headers.location;
    if (res.statusCode! >= 300 && res.statusCode! < 400 && next) {
      res.destroy();
      at = new URL(next, at).href;
      continue;
    }
    return { status: res.statusCode!, type: res.headers['content-type'] ?? '', body: await collect(res, most) };
  }
  throw new Error('Too many redirects');
}

async function library(url: string, accept: string | undefined, signal: AbortSignal, most: number) {
  const known = libraries.get(url);
  if (known && Date.now() - known.at < KEEP.ms) return known;
  if (config.publicUrl && new URL(url).host === new URL(config.publicUrl).host) throw new Error('Atlas itself');
  const r = await download(url, { accept: accept ?? '*/*', 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' }, signal, Math.min(KEEP.one, most));
  const got = { at: Date.now(), ...r, type: r.type || 'application/octet-stream' };
  if (got.status === 200) {
    libraries.set(url, got);
    let total = [...libraries.values()].reduce((t, l) => t + l.body.length, 0);
    for (const [k, l] of libraries) {
      if (total <= KEEP.bytes) break;
      total -= l.body.length;
      libraries.delete(k);
    }
  }
  return got;
}

const lengthOf = (v: unknown) => JSON.stringify(v ?? null).length;
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** The app's storage and AI for one test, kept in memory. The same answers as the real ones in routes/appRuntime.ts. */
export function pretendBackend() {
  const docs = new Map<string, any[]>();
  const kv = new Map<string, unknown>();
  let n = 0;
  let saved = 0;
  return (method: string, parts: string[], query: URLSearchParams, body: any, size = 0) => {
    if ((saved += size) > MOST.saved) return json({ error: 'The pretend storage for this test is full.' }, 413);
    const [what, a, b] = parts;
    if (what === 'ai') return json({ text: 'A sample answer for testing.', data: {} });
    if (what === 'kv') {
      if (method === 'GET') return json({ value: kv.get(a) ?? null });
      if (a.length > MAX_KEY) return json({ error: 'key too long' }, 400);
      if (lengthOf(body?.value) > MAX_VALUE) return json({ error: 'value too large' }, 413);
      kv.set(a, body?.value);
      return json({ ok: true });
    }
    if (what !== 'db' || !a) return json({ error: 'not found' }, 404);
    if ((method === 'POST' || (method === 'GET' && b === undefined)) && !COLL.test(a)) return json({ error: 'bad collection name' }, 400);
    const rows = docs.get(a) ?? [];
    docs.set(a, rows);
    const now = Date.now();
    if (method === 'POST') {
      if (lengthOf(body) > MAX_DOC) return json({ error: 'document too large' }, 413);
      const row = { ...body, id: `test${++n}`, created_at: now, updated_at: now };
      rows.unshift(row);
      return json(row);
    }
    if (b === undefined) {
      let where: Record<string, unknown> = {};
      try {
        where = JSON.parse(query.get('where') ?? '{}');
      } catch {
        /* all of them */
      }
      const most = Math.min(5000, Number(query.get('limit') ?? 500) || 500);
      return json(rows.filter((r) => Object.entries(where).every(([k, v]) => JSON.stringify(r[k]) === JSON.stringify(v))).slice(0, most));
    }
    const at = rows.findIndex((r) => r.id === b);
    if (method === 'DELETE') {
      if (at >= 0) rows.splice(at, 1);
      return json({ ok: true });
    }
    if (at < 0) return json({ error: 'not found' }, 404);
    if (method === 'PATCH') {
      const { id, created_at, updated_at: _u, ...was } = rows[at];
      const { id: _i, created_at: _c, updated_at: _v, ...patch } = body ?? {};
      if (lengthOf({ ...was, ...patch }) > MAX_DOC) return json({ error: 'document too large' }, 413);
      rows[at] = { ...was, ...patch, id, created_at, updated_at: now };
    }
    return json(rows[at]);
  };
}

export interface Served {
  /** Files of its own that the app asked for and doesn't have. */
  missing: Set<string>;
  /** Libraries that couldn't be fetched, so a failure may not be the app's fault. */
  unreachable: Set<string>;
  /** Pages of its own it tried to go to that don't exist: an app here is a single page. */
  lost: string[];
  /** Counts everything asked for, to tell whether a press did anything. */
  asked: number;
}

/** The address the app is opened at. The same path as its real preview, so links behave the same way. */
export const addressOf = (projectId: string) => `${APP_ORIGIN}/preview/${projectId}/`;

/** Serves one app to a browser, and nothing else. `html` replaces the usual page, with the rules it is served under. */
export async function serveApp(context: BrowserContext, projectId: string, signal: AbortSignal, html?: { page: () => Promise<string | null>; csp: string }): Promise<Served> {
  const served: Served = { missing: new Set(), unreachable: new Set(), lost: [], asked: 0 };
  const backend = pretendBackend();
  const base = `/preview/${projectId}/`;
  const api = `/api/app-runtime/${projectId}/`;
  const page = html?.page ?? (() => renderApp(projectId, { report: false, runtimeBase: api.slice(0, -1), basePath: base, pretend: true }));
  // The app runs with no address of its own, as in its real preview, so all of its requests count as from elsewhere.
  const open = { 'access-control-allow-origin': '*' };
  // Everything still on its way is dropped when the test ends, however it ends.
  const over = new AbortController();
  context.on('close', () => over.abort());
  const until = AbortSignal.any([signal, over.signal]);
  let bytes = 0;
  let going = 0;
  const waiting: (() => void)[] = [];
  /** A few at a time and so much in all, so an app that asks for a thousand big files can't fill the server's memory. */
  const fetchOne = async (href: string, accept: string | undefined) => {
    if (going >= MOST.atOnce) await new Promise<void>((r) => waiting.push(r));
    going++;
    try {
      until.throwIfAborted();
      if (bytes >= MOST.bytes) return null;
      const l = await library(href, accept, until, MOST.bytes - bytes);
      bytes += l.body.length;
      return l;
    } catch {
      return null;
    } finally {
      going--;
      waiting.shift()?.();
    }
  };
  // WebSockets don't go through the routes below, and would only meet the proxy that leads nowhere.
  await context.routeWebSocket(/.*/, (ws) => void ws.close());
  await context.route('**/*', async (route: Route) => {
    try {
      const req = route.request();
      const url = new URL(req.url());
      let opening = false;
      if (req.isNavigationRequest()) {
        try {
          opening = req.frame().parentFrame() === null;
        } catch {
          // A new tab, which has no frame yet. It is never followed, only noticed.
          served.asked++;
          if (url.origin === APP_ORIGIN && url.pathname !== base) served.lost.push(url.pathname);
          return await route.abort('aborted');
        }
      }
      if (url.protocol === 'data:' || url.protocol === 'blob:') return await route.continue();
      served.asked++;
      if (url.origin !== APP_ORIGIN) {
        // Only fetching: an app under test never sends anything to the outside world, or goes there.
        if (req.method() !== 'GET' || req.isNavigationRequest()) return await route.abort('aborted');
        const l = await fetchOne(url.href, req.headers().accept);
        if (!l) {
          served.unreachable.add(url.hostname);
          return await route.abort('failed');
        }
        return await route.fulfill({ status: l.status, contentType: l.type, body: l.body, headers: open });
      }
      if (opening) {
        if (url.pathname !== base) {
          served.lost.push(url.pathname);
          return await route.abort('aborted');
        }
        const body = await page();
        return await route.fulfill(body === null ? { status: 404, body: 'Not found' } : { status: 200, contentType: 'text/html; charset=utf-8', body, headers: { 'content-security-policy': html?.csp ?? SANDBOX_CSP } });
      }
      if (url.pathname.startsWith(api)) {
        let body: any = {};
        const sent = req.postData() ?? '{}';
        try {
          if (sent.length <= MOST.saved) body = JSON.parse(sent);
        } catch {
          /* nothing sent */
        }
        return await route.fulfill({ ...backend(req.method(), url.pathname.slice(api.length).split('/').map(decodeURIComponent), url.searchParams, body, sent.length), headers: open });
      }
      const file = url.pathname.startsWith(base) ? staticFor(projectId, decodeURIComponent(url.pathname.slice(base.length))) : null;
      if (file) return await route.fulfill({ status: 200, contentType: file.type, body: file.body, headers: open });
      if (url.pathname !== '/favicon.ico') served.missing.add(url.pathname.replace(base, ''));
      return await route.fulfill({ status: 404, body: 'Not found', headers: open });
    } catch {
      // The page has gone, or the test is over.
      await route.abort().catch(() => {});
    }
  });
  return served;
}
