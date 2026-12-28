import { Hono, type Context } from 'hono';
import { all, get, run } from '../db.js';
import { checkRuntimeToken } from '../auth.js';
import { id } from '../util.js';
import { complete } from '../llm/index.js';
import { extractJson } from '../util.js';
import { resolveModel } from '../llm/index.js';
import { getProject } from '../builder/projects.js';
import { hasRoom, mayAsk, shareOfPass, spaceOf, type Share } from '../builder/shares.js';

/**
 * The backend every generated app gets for free (Base44-style): document collections, a
 * key/value store and an AI endpoint. Reached from sandboxed previews and published apps,
 * so it is CORS-open and authenticated only by the per-project runtime token, or by the pass
 * of a private link, which is checked against the link on every request.
 */
export const router = new Hono<{ Variables: { space: string; guest?: Share } }>();

const FULL = { error: 'app storage limit reached' };
/** A guest's own copy may only grow so far. */
const full = (c: Context, more: number) => {
  const guest = c.get('guest') as Share | undefined;
  return !!guest && !hasRoom(guest, more);
};

router.use('*', async (c, next) => {
  c.header('Access-Control-Allow-Origin', '*');
  c.header('Access-Control-Allow-Headers', 'content-type, x-atlas-app-token');
  c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  if (c.req.method === 'OPTIONS') return c.body(null, 204);
  return next();
});

router.use('/:pid/*', async (c, next) => {
  const pid = c.req.param('pid');
  const pass = c.req.header('x-atlas-app-token');
  const guest = checkRuntimeToken(pid, pass) ? undefined : shareOfPass(pid, pass);
  if (guest === null) return c.json({ error: 'invalid app token' }, 401);
  c.set('guest', guest);
  c.set('space', guest ? spaceOf(guest) : pid);
  if (!get('SELECT 1 FROM projects WHERE id = ?', pid)) return c.json({ error: 'unknown app' }, 404);
  return next();
});

/** What an app may keep. The tester's pretend storage says no to the same things. */
export const COLL = /^[A-Za-z0-9_-]{1,64}$/;
export const MAX_DOC = 256_000;
const MAX_DOCS = 50_000;
export const MAX_KEY = 128;
export const MAX_VALUE = 1_000_000;

function row(r: any) {
  return { ...JSON.parse(r.data), id: r.id, created_at: r.created_at, updated_at: r.updated_at };
}

function matches(doc: any, where: Record<string, any>) {
  return Object.entries(where).every(([k, v]) => JSON.stringify(doc[k]) === JSON.stringify(v));
}

router.get('/:pid/db/:coll', (c) => {
  const { coll } = c.req.param();
  const pid = c.get('space');
  if (!COLL.test(coll)) return c.json({ error: 'bad collection name' }, 400);
  let where: Record<string, any> = {};
  try {
    where = JSON.parse(c.req.query('where') ?? '{}');
  } catch {
    /* ignore */
  }
  const limit = Math.min(5000, Number(c.req.query('limit') ?? 500) || 500);
  const rows = all('SELECT * FROM app_data WHERE project_id = ? AND collection = ? ORDER BY created_at DESC', pid, coll).map(row);
  return c.json(rows.filter((d) => matches(d, where)).slice(0, limit));
});

router.get('/:pid/db/:coll/:id', (c) => {
  const { coll, id: did } = c.req.param();
  const pid = c.get('space');
  const r = get('SELECT * FROM app_data WHERE project_id = ? AND collection = ? AND id = ?', pid, coll, did);
  return r ? c.json(row(r)) : c.json({ error: 'not found' }, 404);
});

router.post('/:pid/db/:coll', async (c) => {
  const { coll } = c.req.param();
  const pid = c.get('space');
  if (!COLL.test(coll)) return c.json({ error: 'bad collection name' }, 400);
  const body = await c.req.json();
  const text = JSON.stringify(body ?? {});
  if (text.length > MAX_DOC) return c.json({ error: 'document too large' }, 413);
  const count = get<{ n: number }>('SELECT COUNT(*) AS n FROM app_data WHERE project_id = ?', pid)?.n ?? 0;
  if (count >= MAX_DOCS || full(c, text.length)) return c.json(FULL, 507);
  const { id: _i, created_at: _c, updated_at: _u, ...data } = body ?? {};
  const did = id();
  const now = Date.now();
  run('INSERT INTO app_data (project_id, collection, id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', pid, coll, did, JSON.stringify(data), now, now);
  return c.json({ ...data, id: did, created_at: now, updated_at: now });
});

router.patch('/:pid/db/:coll/:id', async (c) => {
  const { coll, id: did } = c.req.param();
  const pid = c.get('space');
  const r = get<any>('SELECT * FROM app_data WHERE project_id = ? AND collection = ? AND id = ?', pid, coll, did);
  if (!r) return c.json({ error: 'not found' }, 404);
  const { id: _i, created_at: _c, updated_at: _u, ...patch } = (await c.req.json()) ?? {};
  const next = { ...JSON.parse(r.data), ...patch };
  const text = JSON.stringify(next);
  if (text.length > MAX_DOC) return c.json({ error: 'document too large' }, 413);
  if (full(c, text.length - r.data.length)) return c.json(FULL, 507);
  const now = Date.now();
  run('UPDATE app_data SET data = ?, updated_at = ? WHERE project_id = ? AND collection = ? AND id = ?', text, now, pid, coll, did);
  return c.json({ ...next, id: did, created_at: r.created_at, updated_at: now });
});

router.delete('/:pid/db/:coll/:id', (c) => {
  const { coll, id: did } = c.req.param();
  const pid = c.get('space');
  run('DELETE FROM app_data WHERE project_id = ? AND collection = ? AND id = ?', pid, coll, did);
  return c.json({ ok: true });
});

router.get('/:pid/kv/:key', (c) => {
  const { key } = c.req.param();
  const pid = c.get('space');
  const r = get<{ value: string }>('SELECT value FROM app_kv WHERE project_id = ? AND key = ?', pid, key);
  return c.json({ value: r ? JSON.parse(r.value) : null });
});

router.put('/:pid/kv/:key', async (c) => {
  const { key } = c.req.param();
  const pid = c.get('space');
  if (key.length > MAX_KEY) return c.json({ error: 'key too long' }, 400);
  const { value } = await c.req.json();
  const text = JSON.stringify(value ?? null);
  if (text.length > MAX_VALUE) return c.json({ error: 'value too large' }, 413);
  const before = get<{ n: number }>('SELECT LENGTH(value) AS n FROM app_kv WHERE project_id = ? AND key = ?', pid, key)?.n ?? 0;
  if (full(c, text.length - before)) return c.json(FULL, 507);
  run('INSERT INTO app_kv (project_id, key, value) VALUES (?, ?, ?) ON CONFLICT(project_id, key) DO UPDATE SET value = excluded.value', pid, key, text);
  return c.json({ ok: true });
});

// AI: rate limited per app (a published app is public, so this must not become an open proxy).
const aiCalls = new Map<string, number[]>();
router.post('/:pid/ai', async (c) => {
  const pid = c.req.param('pid');
  const p = getProject(pid);
  const perHour = Number(p.settings.aiPerHour ?? 60);
  const now = Date.now();
  const recent = (aiCalls.get(pid) ?? []).filter((t) => now - t < 3600_000);
  if (perHour <= 0) return c.json({ error: 'AI is switched off for this app. An app from the factory gets it once you pick it, or you can set it in the app’s Settings tab in Builder.' }, 429);
  const guest = c.get('guest');
  // Guests have their own daily number, so they can't use up the owner's hour.
  if (!guest && recent.length >= perHour) return c.json({ error: `AI limit reached (${perHour}/hour for this app)` }, 429);
  if (guest && !guest.ai_per_day) return c.json({ error: 'AI is switched off for this link. The person who shared the app can turn it on.' }, 429);
  const { prompt, system, json } = await c.req.json();
  if (typeof prompt !== 'string' || !prompt.trim()) return c.json({ error: 'prompt required' }, 400);
  if (prompt.length > 40_000) return c.json({ error: 'prompt too long' }, 413);
  if (guest && !mayAsk(guest)) return c.json({ error: `That’s all the AI requests for today (${guest.ai_per_day}). Try again tomorrow.` }, 429);
  if (!guest) aiCalls.set(pid, [...recent, now]);
  const r = await complete({
    model: resolveModel(p.settings.appModel ?? 'fast'),
    system: (system ? String(system).slice(0, 8000) : 'You are a helpful assistant inside a web app.') + (json ? '\nReply with JSON only.' : ''),
    messages: [{ role: 'user', parts: [{ type: 'text', text: prompt }] }],
    maxTokens: 4000,
    effort: 'low',
    json: !!json,
    source: `app:${pid}`,
  });
  let data: any;
  if (json) {
    try {
      data = extractJson(r.text);
    } catch {
      data = null;
    }
  }
  return c.json({ text: r.text, data });
});
