import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BrowserContext, Route } from 'playwright-core';
import { config } from '../config.js';
import { HttpError } from '../util.js';
import { renderApp, SANDBOX_CSP, staticFor } from '../builder/serve.js';
import { safeFetch } from '../research/fetch.js';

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

/** One private browser for one test. `close` takes everything it left behind with it. */
export async function openBrowser(size: { width: number; height: number }): Promise<{ context: BrowserContext; close: () => Promise<void> }> {
  const exe = browserPath();
  if (!exe) throw new HttpError(503, NO_BROWSER);
  const { chromium } = await import('playwright-core');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-tester-'));
  const profile = path.join(home, 'profile');
  fs.mkdirSync(profile);
  // Started through a script that writes down its process number, so an app stuck in a loop can't keep the browser alive.
  const pid = path.join(home, 'pid');
  const executablePath = path.join(home, 'browser.sh');
  const setpriv = ['/usr/bin/setpriv', '/bin/setpriv'].find((p) => fs.existsSync(p));
  const asNobody = process.getuid?.() === 0 && setpriv ? `${setpriv} --reuid=65534 --regid=65534 --clear-groups --no-new-privs -- ` : '';
  fs.writeFileSync(executablePath, `#!/bin/sh\necho $$ > ${quote(pid)}\nexec ${asNobody}${quote(exe)} "$@"\n`, { mode: 0o755 });
  if (asNobody) for (const p of [home, profile]) fs.chownSync(p, 65534, 65534);
  const end = () => {
    try {
      // Playwright gives the browser its own group, which holds all of its helpers.
      process.kill(-Number(fs.readFileSync(pid, 'utf8')), 'SIGKILL');
    } catch {
      /* it has already gone */
    }
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };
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
      env: { HOME: home, TMPDIR: home, PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8' },
      args: ['--disable-dev-shm-usage', '--disable-gpu', '--renderer-process-limit=2', '--js-flags=--max-old-space-size=384', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-background-networking', '--no-first-run'],
      timeout: 30_000,
    });
    return {
      context,
      close: () => (ended ??= Promise.race([context.close().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]).then(end)),
    };
  } catch (e) {
    end();
    throw e;
  }
}

// ——— answering everything the app asks for ———

/** Libraries that apps load from the web, kept for a while so the second test is quick. */
const libraries = new Map<string, { at: number; status: number; type: string; body: Buffer }>();
const KEEP = { ms: 60 * 60_000, bytes: 60_000_000, one: 12_000_000 };

async function library(url: string, accept: string | undefined, signal: AbortSignal) {
  const known = libraries.get(url);
  if (known && Date.now() - known.at < KEEP.ms) return known;
  const res = await safeFetch(url, { signal, timeoutMs: 20_000, headers: { accept: accept ?? '*/*', 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' } });
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const c of res.body as any as AsyncIterable<Uint8Array>) {
    size += c.length;
    if (size > KEEP.one) throw new Error('too big');
    chunks.push(c);
  }
  const got = { at: Date.now(), status: res.status, type: res.headers.get('content-type') ?? 'application/octet-stream', body: Buffer.concat(chunks) };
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

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** The app's storage and AI for one test, kept in memory. The same answers as the real ones in routes/appRuntime.ts. */
export function pretendBackend() {
  const docs = new Map<string, any[]>();
  const kv = new Map<string, unknown>();
  let n = 0;
  return (method: string, parts: string[], query: URLSearchParams, body: any) => {
    const [what, a, b] = parts;
    if (what === 'ai') return json({ text: 'A sample answer for testing.', data: {} });
    if (what === 'kv') {
      if (method === 'GET') return json({ value: kv.get(a) ?? null });
      kv.set(a, body?.value);
      return json({ ok: true });
    }
    if (what !== 'db' || !a) return json({ error: 'not found' }, 404);
    const rows = docs.get(a) ?? [];
    docs.set(a, rows);
    const now = Date.now();
    if (method === 'POST') {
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
      return json(rows.filter((r) => Object.entries(where).every(([k, v]) => JSON.stringify(r[k]) === JSON.stringify(v))));
    }
    const at = rows.findIndex((r) => r.id === b);
    if (method === 'DELETE') {
      if (at >= 0) rows.splice(at, 1);
      return json({ ok: true });
    }
    if (at < 0) return json({ error: 'not found' }, 404);
    if (method === 'PATCH') Object.assign(rows[at], body, { id: rows[at].id, created_at: rows[at].created_at, updated_at: now });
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
  // WebSockets don't go through the routes below, and would only meet the proxy that leads nowhere.
  await context.routeWebSocket(/.*/, (ws) => void ws.close());
  await context.route('**/*', async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const opening = req.isNavigationRequest() && req.frame().parentFrame() === null;
    try {
      if (url.protocol === 'data:' || url.protocol === 'blob:') return await route.continue();
      served.asked++;
      if (url.origin !== APP_ORIGIN) {
        // Only fetching: an app under test never sends anything to the outside world, or goes there.
        if (req.method() !== 'GET' || req.isNavigationRequest()) return await route.abort('aborted');
        const l = await library(url.href, req.headers().accept, signal).catch(() => null);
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
        try {
          body = JSON.parse(req.postData() ?? '{}');
        } catch {
          /* nothing sent */
        }
        return await route.fulfill({ ...backend(req.method(), url.pathname.slice(api.length).split('/').map(decodeURIComponent), url.searchParams, body), headers: open });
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
