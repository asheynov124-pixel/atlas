import { Hono } from 'hono';
import { all, get, run as dbRun } from '../db.js';
import { listRuns, getRun } from '../hub.js';
import { listServers } from '../mcp/manager.js';
import { addMemory, searchMemory } from '../agent/tools/memory.js';
import { HttpError } from '../util.js';
import {
  checkAgentKey,
  createAgent,
  deleteAgent,
  getAgent,
  listAgents,
  listExperiments,
  listVersions,
  revokeKey,
  rollback,
  rotateKey,
  saveAgent,
  ensureAgentTables,
} from '../agents/store.js';
import { TEMPLATES } from '../agents/templates.js';
import { draftAgent, improveAgent, installTemplate } from '../agents/draft.js';
import { createThread, listThreads, startAgentRun, threadForDisplay } from '../agents/runner.js';
import { createSchedule, deleteSchedule, listSchedules, updateSchedule, startScheduler as start } from '../agents/scheduler.js';

/** Agents API — mounted at /api/agents. */
export const router = new Hono();

router.get('/', (c) => c.json(listAgents()));

router.get('/templates', (c) =>
  c.json(TEMPLATES.map((t) => ({ id: t.id, name: t.name, description: t.description, tagline: t.tagline, icon: t.icon, kind: t.kind ?? 'standard', tools: t.config.tools ?? [], hasSchedule: !!t.schedule, evalCount: t.evalCases?.length ?? 0 }))),
);

router.post('/from-template', async (c) => {
  const body = await c.req.json();
  const tpl = body.template ?? TEMPLATES.find((t) => t.id === body.templateId);
  if (!tpl) throw new HttpError(404, 'Template not found');
  const a = await installTemplate(tpl);
  return c.json({ id: a.id });
});

router.post('/draft', async (c) => {
  const { prompt, model } = await c.req.json();
  if (!String(prompt ?? '').trim()) throw new HttpError(400, 'Describe the agent you want');
  const a = await draftAgent(String(prompt), model);
  return c.json({ id: a.id });
});

router.post('/', async (c) => {
  const b = await c.req.json();
  const a = createAgent({ name: b.name ?? 'New agent', description: b.description, kind: b.kind, config: b.config });
  return c.json(a);
});

router.get('/meta/mcp', (c) => c.json(listServers().map((s) => ({ id: s.id, name: s.name, transport: s.transport, enabled: !!s.enabled }))));
router.get('/experiments', (c) => c.json(listExperiments(c.req.query('agent'))));

router.get('/:id', (c) => {
  const a = getAgent(c.req.param('id'));
  return c.json({ ...a, schedules: listSchedules(a.id).length });
});

router.put('/:id', async (c) => {
  const b = await c.req.json();
  const r = saveAgent(c.req.param('id'), { name: b.name, description: b.description, kind: b.kind, config: b.config, note: b.note });
  return c.json({ ...r.agent, newVersion: r.newVersion });
});

router.delete('/:id', (c) => {
  deleteAgent(c.req.param('id'));
  return c.json({ ok: true });
});

router.post('/:id/duplicate', (c) => {
  const a = getAgent(c.req.param('id'));
  const copy = createAgent({ name: `${a.name} (copy)`, description: a.description ?? undefined, kind: a.kind, config: a.config, note: `Duplicated from ${a.name} v${a.version}` });
  return c.json({ id: copy.id });
});

// ——— versions ———
router.get('/:id/versions', (c) => c.json(listVersions(c.req.param('id'))));
router.post('/:id/rollback', async (c) => {
  const { version } = await c.req.json();
  return c.json(rollback(c.req.param('id'), Number(version)).agent);
});

// ——— running ———
router.post('/:id/run', async (c) => {
  const b = await c.req.json();
  const r = await startAgentRun(c.req.param('id'), { input: String(b.input ?? ''), model: b.model || undefined, version: b.version ? Number(b.version) : undefined, trigger: 'playground' });
  return c.json({ runId: r.runId });
});
router.get('/:id/runs', (c) => c.json(listRuns('agent', c.req.param('id'), Number(c.req.query('limit') ?? 30))));

router.post('/:id/chat', async (c) => {
  const aid = c.req.param('id');
  const b = await c.req.json();
  const message = String(b.message ?? '').trim();
  if (!message) throw new HttpError(400, 'Empty message');
  getAgent(aid);
  const threadId = b.threadId || createThread(aid, message);
  const r = await startAgentRun(aid, { input: message, model: b.model || undefined, threadId, trigger: 'chat' });
  return c.json({ runId: r.runId, threadId });
});
router.get('/:id/threads', (c) => c.json(listThreads(c.req.param('id'))));
router.get('/:id/threads/:tid', (c) => c.json(threadForDisplay(c.req.param('tid'))));
router.delete('/:id/threads/:tid', (c) => {
  ensureAgentTables();
  dbRun('DELETE FROM agent_threads WHERE id = ? AND agent_id = ?', c.req.param('tid'), c.req.param('id'));
  return c.json({ ok: true });
});

// ——— memory ———
router.get('/:id/memory', (c) => {
  const aid = c.req.param('id');
  const q = c.req.query('q');
  const kind = c.req.query('kind') || undefined;
  if (q) return c.json(searchMemory(aid, q, 50, kind));
  return c.json(
    kind
      ? all('SELECT * FROM agent_memory WHERE agent_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 300', aid, kind)
      : all('SELECT * FROM agent_memory WHERE agent_id = ? ORDER BY created_at DESC LIMIT 300', aid),
  );
});
router.post('/:id/memory', async (c) => {
  const b = await c.req.json();
  if (!String(b.content ?? '').trim()) throw new HttpError(400, 'Empty memory');
  const kind = ['fact', 'lesson', 'note'].includes(b.kind) ? b.kind : 'note';
  return c.json({ id: addMemory(c.req.param('id'), kind, String(b.content), String(b.tags ?? '')) });
});
router.delete('/:id/memory/:mid', (c) => {
  dbRun('DELETE FROM agent_memory WHERE id = ? AND agent_id = ?', c.req.param('mid'), c.req.param('id'));
  return c.json({ ok: true });
});
router.delete('/:id/memory', (c) => {
  dbRun('DELETE FROM agent_memory WHERE agent_id = ?', c.req.param('id'));
  return c.json({ ok: true });
});

// ——— deploy ———
router.post('/:id/key', (c) => c.json({ key: rotateKey(c.req.param('id')) }));
router.delete('/:id/key', (c) => {
  revokeKey(c.req.param('id'));
  return c.json({ ok: true });
});
router.get('/:id/schedules', (c) => c.json(listSchedules(c.req.param('id'))));
router.post('/:id/schedules', async (c) => {
  const b = await c.req.json();
  getAgent(c.req.param('id'));
  return c.json(createSchedule(c.req.param('id'), String(b.cron ?? ''), String(b.input ?? ''), b.enabled !== false));
});
router.patch('/:id/schedules/:sid', async (c) => c.json(updateSchedule(c.req.param('sid'), await c.req.json())));
router.delete('/:id/schedules/:sid', (c) => {
  deleteSchedule(c.req.param('sid'));
  return c.json({ ok: true });
});

router.post('/:id/improve', async (c) => {
  const b = await c.req.json().catch(() => ({}));
  return c.json(await improveAgent(c.req.param('id'), b.model));
});

/** Unauthenticated (API-key protected) agent endpoints — mounted at /api/public. */
export const publicRouter = new Hono();

function bearer(c: any): string | undefined {
  const h = c.req.header('authorization') ?? '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() ?? c.req.header('x-api-key') ?? undefined;
}

publicRouter.post('/agents/:id/run', async (c) => {
  const aid = c.req.param('id');
  if (!checkAgentKey(aid, bearer(c))) return c.json({ error: 'Invalid or missing API key' }, 401);
  const b = await c.req.json().catch(() => ({}));
  const input = String(b.input ?? b.message ?? '');
  const mode = b.mode === 'async' ? 'async' : 'sync';
  const r = await startAgentRun(aid, { input, trigger: 'api' });
  if (mode === 'async') return c.json({ runId: r.runId, status: 'running' }, 202);
  const waitMs = Math.min(Math.max(Number(b.wait ?? 120), 1), 300) * 1000;
  const timeout = new Promise<null>((res) => setTimeout(() => res(null), waitMs));
  const result = await Promise.race([r.done, timeout]);
  if (!result) return c.json({ runId: r.runId, status: 'running', note: 'Still running — poll GET /api/public/runs/:runId' }, 202);
  return c.json({ runId: r.runId, status: result.status, output: result.output, error: result.error, cost: result.cost });
});

publicRouter.get('/runs/:runId', (c) => {
  const runRow = getRun(c.req.param('runId'));
  if (!runRow || runRow.kind !== 'agent' || !checkAgentKey(runRow.ref_id, bearer(c))) return c.json({ error: 'Not found' }, 404);
  return c.json({ runId: runRow.id, status: runRow.status, output: runRow.output?.output ?? null, error: runRow.error, cost: runRow.cost, startedAt: runRow.started_at, endedAt: runRow.ended_at });
});

publicRouter.all('/agents/*', (c) => c.json({ error: 'not found' }, 404));

/** Starts the cron scheduler for agent schedules. */
export function startScheduler() {
  ensureAgentTables();
  start();
}

// Keep `get` referenced for future per-run checks without lint noise.
void get;
