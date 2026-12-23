import { Hono } from 'hono';
import { startRun } from '../hub.js';
import { saveServer, testServer } from '../mcp/manager.js';
import { featured, search, inspect, install, installed, toggle, remove, readmeFor, type InstallRequest } from '../marketplace/catalog.js';
import { agentTemplates } from '../marketplace/agents.js';
import { readSkill } from '../marketplace/skills.js';
import { validRepo, rateLimits } from '../marketplace/github.js';
import { MarketError, type ItemType } from '../marketplace/types.js';

/** Marketplace API — mounted at /api/marketplace. */
export const router = new Hono();

const TYPES: ItemType[] = ['template', 'skill', 'mcp', 'plugin', 'agent'];
const asType = (t?: string): ItemType => {
  const map: Record<string, ItemType> = { templates: 'template', skills: 'skill', plugins: 'plugin', agents: 'agent' };
  const v = (map[t ?? ''] ?? t) as ItemType;
  if (!TYPES.includes(v)) throw new MarketError(`Unknown type "${t}"`);
  return v;
};

router.onError((err, c) => {
  const status = err instanceof MarketError ? err.status : 500;
  // Never echo tokens back in error text.
  const msg = String(err.message ?? err).replace(/(gh[pousr]_[A-Za-z0-9]{20,}|Bearer\s+[A-Za-z0-9._-]{12,})/g, '[redacted]');
  if (status >= 500) console.error('[marketplace]', msg);
  return c.json({ error: msg }, status as any);
});

router.get('/featured', async (c) => c.json(await featured()));

router.get('/search', async (c) => {
  const type = asType(c.req.query('type'));
  const r = await search(type, c.req.query('q') ?? '', { framework: c.req.query('framework') || undefined, styling: c.req.query('styling') || undefined, kind: c.req.query('kind') || undefined }, Number(c.req.query('page') ?? 1) || 1);
  return c.json({ ...r, rateLimits });
});

router.post('/inspect', async (c) => {
  const body = await c.req.json();
  return c.json(await inspect({ url: body.url, item: body.item, type: body.type ? asType(body.type) : undefined }));
});

router.get('/readme', async (c) => {
  const owner = c.req.query('owner') ?? '';
  const repo = c.req.query('repo') ?? '';
  if (!validRepo(owner, repo)) throw new MarketError('Invalid repository');
  return c.json({ markdown: await readmeFor(owner, repo, c.req.query('ref') || undefined, c.req.query('path') || undefined) });
});

/** Installs run as background Runs so the UI can show progress and survive reloads. */
router.post('/install', async (c) => {
  const body = (await c.req.json()) as InstallRequest;
  body.type = asType(body.type);
  const label = body.item?.name ?? body.url ?? body.type;
  const r = startRun('install', { title: `Install ${body.type}: ${label}`, input: { type: body.type, url: body.url, id: body.item?.id } });
  void (async () => {
    try {
      const result = await install(body, (message) => r.emit({ type: 'progress', message }));
      r.emit({ type: 'result', result });
      r.finish(result);
    } catch (e) {
      r.emit({ type: 'notice', message: (e as Error).message });
      r.fail(e);
    }
  })();
  return c.json({ runId: r.id });
});

router.get('/installed', (c) => c.json(installed()));
router.post('/installed/:id/toggle', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  return c.json(toggle(decodeURIComponent(c.req.param('id')), typeof body.enabled === 'boolean' ? body.enabled : undefined));
});
router.delete('/installed/:id', (c) => {
  remove(decodeURIComponent(c.req.param('id')));
  return c.json({ ok: true });
});

router.get('/skills/:dir', (c) => c.json(readSkill(c.req.param('dir'))));

router.post('/mcp/:id/test', async (c) => {
  try {
    return c.json({ ok: true, tools: await testServer(c.req.param('id')) });
  } catch (e) {
    return c.json({ ok: false, error: (e as Error).message });
  }
});

/** Add an MCP server by hand: { name, transport, command?, args?, env?, url?, headers? }. */
router.post('/mcp', async (c) => {
  const b = await c.req.json();
  const name = String(b.name ?? '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 40);
  if (!name) throw new MarketError('Name is required');
  if (b.transport === 'http' ? !/^https?:\/\//.test(b.url ?? '') : !b.command) throw new MarketError(b.transport === 'http' ? 'A valid URL is required' : 'A command is required');
  const sid = saveServer({
    name,
    transport: b.transport === 'http' ? 'http' : 'stdio',
    command: b.command,
    args: Array.isArray(b.args) ? b.args.map(String) : typeof b.args === 'string' ? b.args.split(/\s+/).filter(Boolean) : [],
    env: b.env ?? {},
    url: b.url,
    headers: b.headers ?? {},
    enabled: 1,
    source: 'manual',
  });
  let tools: any[] = [];
  let testError: string | undefined;
  if (b.test !== false) {
    try {
      tools = await testServer(sid);
    } catch (e) {
      testError = (e as Error).message;
    }
  }
  return c.json({ id: sid, name, tools, testError });
});

/** Agent templates saved from the Marketplace (for the Agents page to import). */
router.get('/agent-templates', (c) => c.json(agentTemplates()));
