import { Hono } from 'hono';
import { HttpError } from '../util.js';
import { listAgents, listExperiments, listVersions } from '../agents/store.js';
import {
  arenaLeaderboard,
  batchDetail,
  createSuite,
  deleteSuite,
  generateCases,
  getSuite,
  listSuiteRuns,
  listSuites,
  parseBulkCases,
  startArena,
  startSuiteRun,
  updateSuite,
  voteArena,
  type Target,
} from '../lab/suites.js';

/** Lab API — mounted at /api/lab. */
export const router = new Hono();

router.get('/suites', (c) => c.json(listSuites()));
router.post('/suites', async (c) => {
  const b = await c.req.json();
  return c.json(createSuite(String(b.name ?? 'Untitled suite'), String(b.description ?? ''), b.cases ?? []));
});
router.get('/suites/:id', (c) => c.json(getSuite(c.req.param('id'))));
router.put('/suites/:id', async (c) => c.json(updateSuite(c.req.param('id'), await c.req.json())));
router.delete('/suites/:id', (c) => {
  deleteSuite(c.req.param('id'));
  return c.json({ ok: true });
});
router.post('/suites/:id/generate', async (c) => {
  const b = await c.req.json();
  const suite = getSuite(c.req.param('id'));
  const description = String(b.description ?? suite.description ?? suite.name);
  return c.json({ cases: await generateCases(description, Number(b.count ?? 8), b.model) });
});
router.post('/parse-cases', async (c) => {
  const { text } = await c.req.json();
  return c.json({ cases: parseBulkCases(String(text ?? '')) });
});
router.post('/suites/:id/run', async (c) => {
  const b = await c.req.json();
  const targets: Target[] = (Array.isArray(b.targets) ? b.targets : []).filter((t: any) => (t?.type === 'agent' && t.agentId) || (t?.type === 'model' && t.model));
  if (!targets.length) throw new HttpError(400, 'Choose at least one agent or model to evaluate');
  return c.json(await startSuiteRun(c.req.param('id'), targets.slice(0, 6), { concurrency: b.concurrency, caseIds: b.caseIds }));
});
router.get('/suites/:id/runs', (c) => c.json(listSuiteRuns(c.req.param('id'))));
router.get('/batches/:runId', (c) => c.json(batchDetail(c.req.param('runId'))));

router.get('/targets', (c) => c.json(listAgents().map((a) => ({ id: a.id, name: a.name, kind: a.kind, version: a.version, versions: listVersions(a.id).map((v: any) => ({ version: v.version, note: v.note, score: v.score })) }))));
router.get('/experiments', (c) => c.json(listExperiments(c.req.query('agent'))));

router.post('/arena', async (c) => {
  const b = await c.req.json();
  const models: string[] = (Array.isArray(b.models) ? b.models : []).filter(Boolean).slice(0, 4);
  if (!String(b.prompt ?? '').trim()) throw new HttpError(400, 'Enter a prompt');
  return c.json(startArena(String(b.prompt), models, b.system || undefined));
});
router.post('/arena/:id/vote', async (c) => {
  const b = await c.req.json();
  return c.json(voteArena(c.req.param('id'), b.winner === null || b.winner === undefined ? null : Number(b.winner)));
});
router.get('/arena/leaderboard', (c) => c.json(arenaLeaderboard()));
