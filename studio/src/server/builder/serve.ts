import fs from 'node:fs';
import path from 'node:path';
import { Hono, type Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { get } from '../db.js';
import { hasSession, isHttps, runtimeToken } from '../auth.js';
import { config } from '../config.js';
import { resolveInside } from '../util.js';
import { bundleProject, formatErrors, TAILWIND_BROWSER, type BundleResult } from './bundler.js';
import { getProject, projectDir } from './projects.js';
import { appPass, doorOpen, doorPass, filesOpen, filesPass, liveShare, noteOpened, spaceOf, tryPasscode, type Share } from './shares.js';
import { closedPage, DOOR_CSP, doorPage } from './door.js';
import { probeScript, PROBE_CSP } from '../factory/probe.js';
import { isCurrentBuild } from '../factory/store.js';

/**
 * Serves previews (/preview/:projectId/), published apps (/apps/:slug/) and private links (/s/:link/).
 *
 * Security model: generated code is untrusted (it may come from a model or an imported
 * GitHub template). Every page is served with `Content-Security-Policy: sandbox`, which gives
 * it an opaque origin even when opened in its own tab — so it can never ride the owner's
 * session cookie to call the Atlas API. It talks only to /api/app-runtime/:id with a
 * per-project token that unlocks nothing but that app's own data.
 */
export const previewRouter = new Hono();

export const SANDBOX_CSP = 'sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads';

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Runs before the app: error reporting to the Builder, and a storage shim for the opaque origin. */
function bootScript(opts: { base: string; token: string; projectId: string; lsSnapshot: Record<string, string>; report: boolean }) {
  return `<script>
(function(){
  window.__ATLAS__ = ${JSON.stringify({ base: opts.base, token: opts.token, app: opts.projectId })};
  var report = ${opts.report ? 'true' : 'false'};
  function send(kind, message, stack){
    if (!report) return;
    try { parent.postMessage({ type: 'atlas-preview', kind: kind, message: String(message).slice(0, 4000), stack: stack ? String(stack).slice(0, 4000) : undefined }, '*'); } catch (e) {}
  }
  window.addEventListener('error', function(e){ send('error', e.message || 'Script error', e.error && e.error.stack); });
  window.addEventListener('unhandledrejection', function(e){ var r = e.reason || {}; send('error', 'Unhandled promise rejection: ' + (r.message || r), r.stack); });
  var ce = console.error; console.error = function(){ try { send('console', Array.prototype.map.call(arguments, function(a){ return a && a.stack ? a.stack : (typeof a === 'object' ? JSON.stringify(a) : String(a)); }).join(' ')); } catch (e) {} return ce.apply(console, arguments); };
  window.addEventListener('load', function(){ send('ready', 'loaded'); });
  // Sandboxed pages can't use localStorage. Provide a compatible Storage persisted via the app runtime.
  try { window.localStorage.getItem('__probe'); } catch (e) {
    var data = ${JSON.stringify(opts.lsSnapshot)};
    var t = null;
    function flush(){ t = null; try { fetch(window.__ATLAS__.base + '/kv/__localStorage', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-atlas-app-token': window.__ATLAS__.token }, body: JSON.stringify({ value: data }) }); } catch (e) {} }
    function sched(){ if (!t) t = setTimeout(flush, 400); }
    var store = {
      getItem: function(k){ return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
      setItem: function(k, v){ data[k] = String(v); sched(); },
      removeItem: function(k){ delete data[k]; sched(); },
      clear: function(){ data = {}; sched(); },
      key: function(i){ return Object.keys(data)[i] || null; },
      get length(){ return Object.keys(data).length; }
    };
    var mem = {}, session = { getItem: function(k){ return mem[k] ?? null; }, setItem: function(k, v){ mem[k] = String(v); }, removeItem: function(k){ delete mem[k]; }, clear: function(){ mem = {}; }, key: function(i){ return Object.keys(mem)[i] || null; }, get length(){ return Object.keys(mem).length; } };
    Object.defineProperty(window, 'localStorage', { value: store, configurable: true });
    Object.defineProperty(window, 'sessionStorage', { value: session, configurable: true });
  }
})();
</script>`;
}

function errorPage(r: BundleResult, report: boolean) {
  const msg = formatErrors(r);
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;font:14px/1.5 ui-monospace,Menlo,monospace;background:#1a0f12;color:#fecaca;padding:24px}h1{font:600 16px system-ui;color:#fff;margin:0 0 12px}pre{white-space:pre-wrap;background:#2a1418;border:1px solid #5b1f27;border-radius:10px;padding:14px}</style></head>
<body><h1>Build error — the preview couldn't compile</h1><pre>${esc(msg)}</pre>
<script>${report ? `try{parent.postMessage({type:'atlas-preview',kind:'build',message:${JSON.stringify(msg.slice(0, 4000))}},'*')}catch(e){}` : ''}</script></body></html>`;
}

/**
 * `probe` adds the app factory's phone test: the app then runs on pretend data, with no pass to its real storage.
 * `pretend` is the same without the test, for the tester in ../tester, which answers the app's requests itself.
 * `guest` is for a private link: the app gets that link's pass, never the project's own.
 */
export async function renderApp(projectId: string, opts: { report: boolean; runtimeBase: string; basePath: string; probe?: number; pretend?: boolean; guest?: Share }) {
  const dir = projectDir(projectId);
  if (!fs.existsSync(dir)) return null;
  const r = await bundleProject(dir, { env: { VITE_ATLAS_APP: projectId } });
  if (!r.ok) return errorPage(r, opts.report);

  const probing = opts.probe !== undefined;
  const pretend = probing || !!opts.pretend;
  const ls = pretend ? undefined : get<{ value: string }>('SELECT value FROM app_kv WHERE project_id = ? AND key = ?', opts.guest ? spaceOf(opts.guest) : projectId, '__localStorage');
  let snapshot: Record<string, string> = {};
  try {
    snapshot = ls ? JSON.parse(ls.value) ?? {} : {};
  } catch {
    /* ignore */
  }

  const indexPath = path.join(dir, 'index.html');
  let html = fs.existsSync(indexPath)
    ? fs.readFileSync(indexPath, 'utf8')
    : '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>';
  // Remove the dev entry script; we inline the bundle instead.
  html = html.replace(/<script[^>]*type=["']module["'][^>]*src=["'](?!https?:)[^"']+["'][^>]*>\s*<\/script>/gi, '');

  const head = [
    `<base href="${opts.basePath}">`,
    probing ? probeScript(projectId, opts.probe!) : '',
    bootScript({ base: opts.runtimeBase, token: pretend ? '' : opts.guest ? appPass(opts.guest) : runtimeToken(projectId), projectId, lsSnapshot: snapshot, report: opts.report }),
    `<script type="importmap">${JSON.stringify(r.importMap).replace(/</g, '\\u003c')}</script>`,
    ...r.cssLinks.map((l) => `<link rel="stylesheet" href="${esc(l)}">`),
    r.tailwind ? `<script src="${TAILWIND_BROWSER}"></script>` : '',
    r.css ? (r.tailwind ? `<style type="text/tailwindcss">${r.css}</style>` : `<style>${r.css}</style>`) : '',
  ].join('\n');
  const body = `<script type="module">${r.js.replace(/<\/script/gi, '<\\/script')}</script>`;
  html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => `${m}\n${head}`) : `${head}${html}`;
  html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${body}\n</body>`) : `${html}${body}`;
  return html;
}

function sandboxed(c: Context, html: string, csp = SANDBOX_CSP) {
  c.header('Content-Security-Policy', csp);
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  return c.html(html);
}

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.txt': 'text/plain',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.pdf': 'application/pdf',
};

/** Static files: public/<path> first (Vite convention), then the project root. Never source files. */
export function staticFor(projectId: string, rel: string): { type: string; body: Buffer } | null {
  const dir = projectDir(projectId);
  for (const base of [path.join(dir, 'public'), dir]) {
    try {
      if (!fs.existsSync(base)) continue;
      const abs = resolveInside(base, rel);
      const ext = path.extname(abs).toLowerCase();
      if (!MIME[ext] || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
      return { type: MIME[ext], body: fs.readFileSync(abs) };
    } catch {
      /* try next */
    }
  }
  return null;
}

function staticFile(c: Context, projectId: string, rel: string) {
  const f = staticFor(projectId, rel);
  if (!f) return c.text('Not found', 404);
  c.header('Content-Type', f.type);
  c.header('Access-Control-Allow-Origin', '*');
  c.header('Content-Security-Policy', SANDBOX_CSP);
  return c.body(new Uint8Array(f.body));
}

function runtimeBase(c: Context, projectId: string) {
  return `${config.publicUrl || new URL(c.req.url).origin}/api/app-runtime/${projectId}`;
}

// Owner-only preview (needs a session; the HTML itself is still sandboxed).
previewRouter.get('/preview/:pid/*', async (c) => {
  if (!hasSession(c)) return c.text('Sign in to Atlas Studio to view previews.', 401);
  const pid = c.req.param('pid');
  const rest = c.req.path.slice(`/preview/${pid}/`.length);
  if (rest && rest !== 'index.html') return staticFile(c, pid, decodeURIComponent(rest));
  const base = { runtimeBase: `/api/app-runtime/${pid}`, basePath: `/preview/${pid}/` };
  const probe = c.req.query('probe');
  if (probe !== undefined) {
    // Never test files that are being changed, or label a test with a build it didn't see.
    // The address the app sees keeps its ?probe=, or a "#" link would load the ordinary page in its place.
    const page = isCurrentBuild(pid, Number(probe)) && (await renderApp(pid, { ...base, basePath: `${base.basePath}?probe=${Number(probe)}`, report: false, probe: Number(probe) }));
    return page ? sandboxed(c, page, PROBE_CSP) : c.text('This version has changed since. Go back to its page to test the new one.', 409);
  }
  const html = await renderApp(pid, { ...base, report: true });
  return html ? sandboxed(c, html) : c.text('Project not found', 404);
});
previewRouter.get('/preview/:pid', (c) => c.redirect(`/preview/${c.req.param('pid')}/`));

// Published apps — public.
previewRouter.get('/apps/:slug/*', async (c) => {
  const slug = c.req.param('slug');
  const row = get<{ id: string; published_at: number | null }>('SELECT id, published_at FROM projects WHERE publish_slug = ?', slug);
  if (!row?.published_at) return c.text('This app is not published.', 404);
  const rest = c.req.path.slice(`/apps/${slug}/`.length);
  if (rest && rest !== 'index.html') return staticFile(c, row.id, decodeURIComponent(rest));
  const html = await renderApp(row.id, { report: false, runtimeBase: runtimeBase(c, row.id), basePath: `/apps/${slug}/` });
  return html ? sandboxed(c, html) : c.text('Not found', 404);
});
previewRouter.get('/apps/:slug', (c) => c.redirect(`/apps/${c.req.param('slug')}/`));

/**
 * Private links. /s/:link/ asks for the passcode. The app itself is at /s/:link/:key/, because pictures asked for
 * from inside the sandbox carry no cookie: the key in the address lets those through, and only those. The page
 * needs the cookie as well, so an address copied from the browser still asks the next person for the passcode.
 */
const DOOR = 'atlas_share';

previewRouter.use('/s/*', async (c, next) => {
  c.header('Referrer-Policy', 'no-referrer');
  c.header('X-Robots-Tag', 'noindex, nofollow');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Cache-Control', 'no-store');
  return next();
});

function door(c: Context, html: string, status: 200 | 401 | 404 | 429) {
  c.header('Content-Security-Policy', DOOR_CSP);
  return c.html(html, status);
}
const doorFor = (c: Context, s: Share, problem?: 'no' | 'wait') =>
  door(c, doorPage({ app: getProject(s.project_id).name, until: new Date(s.ends_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }), problem }), problem === 'wait' ? 429 : problem ? 401 : 200);

previewRouter.get('/s/:link', (c) => c.redirect(`/s/${encodeURIComponent(c.req.param('link'))}/`));
previewRouter.get('/s/:link/', (c) => {
  const s = liveShare(c.req.param('link'));
  if (!s) return door(c, closedPage(), 404);
  return doorOpen(s, getCookie(c, DOOR)) ? c.redirect(`/s/${s.link}/${filesPass(s)}/`) : doorFor(c, s);
});
previewRouter.post('/s/:link/', async (c) => {
  const s = liveShare(c.req.param('link'));
  if (!s) return door(c, closedPage(), 404);
  if (Number(c.req.header('content-length') ?? 0) > 4096) return c.text('Too long', 413);
  const given = (await c.req.parseBody().catch(() => ({}) as Record<string, unknown>)).passcode;
  const r = tryPasscode(s, typeof given === 'string' ? given.slice(0, 200) : '');
  if (r !== 'yes') return doorFor(c, s, r);
  setCookie(c, DOOR, doorPass(s), { httpOnly: true, sameSite: 'Lax', secure: isHttps(c), path: `/s/${s.link}/`, maxAge: Math.max(1, Math.floor((s.ends_at - Date.now()) / 1000)) });
  return c.redirect(`/s/${s.link}/${filesPass(s)}/`, 303);
});
previewRouter.get('/s/:link/:key', (c) => c.redirect(`/s/${encodeURIComponent(c.req.param('link'))}/`));
previewRouter.get('/s/:link/:key/*', async (c) => {
  const { link, key } = c.req.param();
  const s = liveShare(link);
  if (!s) return door(c, closedPage(), 404);
  const base = `/s/${link}/${key}/`;
  const rest = c.req.path.slice(base.length);
  const keyed = filesOpen(s, key);
  if (rest && rest !== 'index.html') return keyed ? staticFile(c, s.project_id, decodeURIComponent(rest)) : c.text('Not found', 404);
  if (!keyed || !doorOpen(s, getCookie(c, DOOR))) return c.redirect(`/s/${link}/`);
  const html = await renderApp(s.project_id, { report: false, runtimeBase: runtimeBase(c, s.project_id), basePath: base, guest: s });
  if (html) noteOpened(s);
  return html ? sandboxed(c, html) : door(c, closedPage(), 404);
});
