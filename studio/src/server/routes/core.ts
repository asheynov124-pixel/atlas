import { Hono } from 'hono';
import { config } from '../config.js';
import {
  checkPasscode,
  clearSession,
  hasSession,
  issueSession,
  loginAllowed,
  noteFailedLogin,
  passcodeIsSet,
  setPasscode,
} from '../auth.js';
import { getSettings, updateSettings, type Settings } from '../settings.js';
import { secretStatus, setSecret } from '../secrets.js';
import { budgetStatus, chosenModel, monthSpend, providerStatus, refreshModels, resolveModel, switchNote, testProvider } from '../llm/index.js';
import { all, get } from '../db.js';
import { backupStatus, runBackup } from '../backup.js';
import { cancelRun, getRun, listRuns } from '../hub.js';
import { estimate, type EstimateKind } from '../estimate.js';
import { library } from '../library.js';
import { sseRun } from './sse.js';
import { engineStatus } from '../research/search.js';
import { engineAvailability } from '../agent/engines/external.js';
import { TOOL_CATALOG } from '../agent/tools/index.js';
import { listSkills } from '../agent/skills.js';

export const core = new Hono();

const ip = (c: any) => c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0] ?? 'local';

core.get('/health', (c) => c.json({ ok: true, version: '0.1.0', time: Date.now() }));

core.get('/auth/status', (c) =>
  c.json({ authed: hasSession(c), passcodeSet: passcodeIsSet(), authDisabled: config.auth === 'off' }),
);

core.post('/auth/setup', async (c) => {
  if (passcodeIsSet()) return c.json({ error: 'Passcode already set' }, 400);
  const { passcode } = await c.req.json();
  try {
    setPasscode(String(passcode ?? ''));
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
  issueSession(c);
  return c.json({ ok: true });
});

core.post('/auth/login', async (c) => {
  if (!loginAllowed(ip(c))) return c.json({ error: 'Too many attempts. Try again in 15 minutes.' }, 429);
  const { passcode } = await c.req.json();
  if (!checkPasscode(String(passcode ?? ''))) {
    noteFailedLogin(ip(c));
    return c.json({ error: 'Wrong passcode' }, 401);
  }
  issueSession(c);
  return c.json({ ok: true });
});

core.post('/auth/logout', (c) => {
  clearSession(c);
  return c.json({ ok: true });
});

core.post('/account/passcode', async (c) => {
  const { current, next } = await c.req.json();
  if (passcodeIsSet() && !checkPasscode(String(current ?? ''))) return c.json({ error: 'Current passcode is wrong' }, 401);
  try {
    setPasscode(String(next ?? ''));
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
  issueSession(c);
  return c.json({ ok: true });
});

// ——— settings & keys ———
core.get('/settings', (c) => c.json(getSettings()));
core.patch('/settings', async (c) => {
  const patch = (await c.req.json()) as Partial<Settings>;
  if ('monthlyBudgetUsd' in patch && !(Number.isFinite(patch.monthlyBudgetUsd) && patch.monthlyBudgetUsd! > 0)) return c.json({ error: 'Enter a monthly limit above $0.' }, 400);
  if ('monthlyBudgetOn' in patch && typeof patch.monthlyBudgetOn !== 'boolean') return c.json({ error: 'The monthly limit is either on or off.' }, 400);
  if ('backups' in patch) {
    const b = patch.backups as any;
    if (!b || typeof b !== 'object' || Object.keys(b).some((k) => k !== 'auto' && k !== 'keep')) return c.json({ error: 'Unknown backup setting.' }, 400);
    if ('auto' in b && typeof b.auto !== 'boolean') return c.json({ error: 'Nightly backups are either on or off.' }, 400);
    if ('keep' in b && !(Number.isInteger(b.keep) && (b.keep === 0 || (b.keep >= 7 && b.keep <= 365)))) return c.json({ error: 'Keep every backup, or between 7 and 365.' }, 400);
  }
  if ('autoSwitch' in patch && typeof patch.autoSwitch !== 'boolean') return c.json({ error: 'Automatic switching is either on or off.' }, 400);
  if ('workflows' in patch && typeof patch.workflows?.enabled !== 'boolean') return c.json({ error: 'Workflows are either on or off.' }, 400);
  return c.json(updateSettings(patch));
});

// ——— backups ———
core.get('/backups', (c) => c.json(backupStatus()));
core.post('/backups', async (c) => {
  try {
    await runBackup();
  } catch (e) {
    return c.json({ error: (e as Error).message }, 500);
  }
  return c.json(backupStatus());
});

core.get('/secrets', (c) => c.json(secretStatus()));
core.put('/secrets/:name', async (c) => {
  const name = c.req.param('name');
  if (!/^[a-z0-9_-]{2,40}$/.test(name) || name === 'mail') return c.json({ error: 'bad name' }, 400);
  const { value } = await c.req.json();
  setSecret(name, value ? String(value) : null);
  return c.json(secretStatus()[name] ?? { set: false });
});

// ——— models ———
core.get('/providers', async (c) => {
  // For each role in Settings, a sentence when another AI is standing in for the chosen one.
  const roles = Object.keys(getSettings().models);
  const standIns = Object.fromEntries(roles.flatMap((r) => { const note = switchNote(chosenModel(r), resolveModel(r)); return note ? [[r, note]] : []; }));
  return c.json({ providers: providerStatus(), engines: await engineAvailability(), standIns });
});
core.post('/providers/:id/test', async (c) => c.json(await testProvider(c.req.param('id'))));
core.post('/providers/:id/refresh', async (c) => {
  try {
    return c.json({ models: await refreshModels(c.req.param('id')) });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});

core.get('/search-engines', (c) => c.json(engineStatus()));
core.get('/tool-catalog', (c) => c.json({ groups: TOOL_CATALOG, skills: listSkills() }));

// ——— everything made, and what it cost ———
core.get('/estimate', (c) => {
  const q = c.req.query();
  return c.json(estimate({ what: q.what as EstimateKind, model: q.model || undefined, mode: q.mode, type: q.type, app: q.app, agent: q.agent, limitUsd: Number(q.limit) || undefined }));
});

core.get('/library', (c) => c.json(library()));

// ——— usage ———
core.get('/usage', (c) => {
  const since = Date.now() - 30 * 864e5;
  const byDay = all(
    "SELECT strftime('%Y-%m-%d', ts / 1000, 'unixepoch', 'localtime') AS day, SUM(cost) AS cost, SUM(input_tokens) AS input, SUM(output_tokens) AS output FROM usage WHERE ts >= ? GROUP BY day ORDER BY day",
    since,
  );
  const byModel = all(
    'SELECT provider, model, SUM(cost) AS cost, SUM(input_tokens) AS input, SUM(output_tokens) AS output, COUNT(*) AS calls FROM usage WHERE ts >= ? GROUP BY provider, model ORDER BY cost DESC',
    since,
  );
  const bySource = all('SELECT source, SUM(cost) AS cost, COUNT(*) AS calls FROM usage WHERE ts >= ? GROUP BY source ORDER BY cost DESC', since);
  return c.json({ month: monthSpend(), limit: budgetStatus(), byDay, byModel, bySource });
});

// ——— runs ———
core.get('/runs', (c) => c.json(listRuns(c.req.query('kind'), c.req.query('ref'), Number(c.req.query('limit') ?? 50))));
core.get('/runs/:id', (c) => {
  const r = getRun(c.req.param('id'));
  return r ? c.json(r) : c.json({ error: 'not found' }, 404);
});
core.get('/runs/:id/events', (c) => sseRun(c, c.req.param('id')));
core.post('/runs/:id/cancel', (c) => c.json({ ok: cancelRun(c.req.param('id')) }));

// Dev-only: script the mock model over HTTP for UI end-to-end tests.
if (config.devMock) {
  core.post('/dev/mock', async (c) => {
    const { mock } = await import('../llm/mock.js');
    const { replies = [], reset } = await c.req.json();
    if (reset) mock.reset();
    mock.push(...replies);
    return c.json({ ok: true });
  });
}

core.get('/stats', (c) => {
  const count = (t: string) => get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`)?.n ?? 0;
  return c.json({
    projects: count('projects'),
    research: count('research'),
    documents: count('documents'),
    agents: count('agents'),
    skills: listSkills().length,
    mcp: count('mcp_servers'),
    month: monthSpend(),
    recentRuns: listRuns(undefined, undefined, 12),
  });
});
