import { all, db, get, run as dbRun } from '../db.js';
import { id, mapLimit, HttpError, truncate } from '../util.js';
import { startRun, type RunHandle } from '../hub.js';
import { completeJson, resolveModel, stream as llmStream } from '../llm/index.js';
import { getAgent, getAgentVersionConfig, normalizeConfig, type AgentConfig } from '../agents/store.js';
import { executeAgent, pipeToRun } from '../agents/runner.js';
import { grade, type EvalCase, type GraderKind } from './graders.js';
import { newBudget } from '../agent/loop.js';
import { getSettings } from '../settings.js';

/**
 * The Lab: eval suites, batch runs over one or more targets (A/B "arena" when 2+), and a
 * quick blind prompt arena. A batch = one hub run (live progress) + one eval_runs row per
 * target, all sharing the batch's run_id so the UI can render a results matrix.
 */
export type Target =
  | { type: 'agent'; agentId: string; version?: number; label?: string }
  | { type: 'model'; model: string; system?: string; label?: string };

export interface CaseResult {
  caseId: string;
  output: string;
  score: number;
  reason: string;
  latencyMs: number;
  cost: number;
  runId?: string;
  error?: string;
}

const GRADERS: GraderKind[] = ['exact', 'contains', 'regex', 'json_match', 'llm_judge', 'js'];

let ensured = false;
function ensureLabTables() {
  if (ensured) return;
  db().exec(`
    CREATE TABLE IF NOT EXISTS lab_arenas (
      id TEXT PRIMARY KEY, run_id TEXT NOT NULL, prompt TEXT NOT NULL, system TEXT, models TEXT NOT NULL,
      winner INTEGER, created_at INTEGER NOT NULL, voted_at INTEGER
    );
  `);
  ensured = true;
}

export function normalizeCases(cases: any[]): EvalCase[] {
  return (Array.isArray(cases) ? cases : [])
    .map((c: any) => ({
      id: String(c?.id || id('case_')),
      input: String(c?.input ?? '').trim(),
      expected: c?.expected === '' ? undefined : c?.expected,
      rubric: c?.rubric ? String(c.rubric) : undefined,
      grader: (GRADERS.includes(c?.grader) ? c.grader : c?.rubric ? 'llm_judge' : c?.expected !== undefined && c?.expected !== '' ? 'contains' : 'llm_judge') as GraderKind,
      graderArg: c?.graderArg ? String(c.graderArg) : undefined,
      weight: Number.isFinite(Number(c?.weight)) && Number(c?.weight) > 0 ? Number(c.weight) : 1,
    }))
    .filter((c) => c.input);
}

/**
 * Bulk paste: a JSON array, CSV with a header (input,expected,grader,rubric…), tab-separated
 * "input<TAB>expected", or one input per line.
 */
export function parseBulkCases(text: string): EvalCase[] {
  const t = text.trim();
  if (!t) return [];
  if (t.startsWith('[') || t.startsWith('{')) {
    try {
      const j = JSON.parse(t);
      return normalizeCases(Array.isArray(j) ? j : j.cases ?? [j]);
    } catch {
      /* fall through */
    }
  }
  const lines = t.split(/\r?\n/).filter((l) => l.trim());
  const header = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  if (header.includes('input')) {
    return normalizeCases(
      lines.slice(1).map((l) => {
        const cells = parseCsvLine(l);
        const o: any = {};
        header.forEach((h, i) => (o[h === 'grader_arg' || h === 'graderarg' ? 'graderArg' : h] = cells[i]));
        return o;
      }),
    );
  }
  return normalizeCases(
    lines.map((l) => {
      const [input, expected] = l.split('\t');
      return { input, expected: expected?.trim() || undefined };
    }),
  );
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

// ——— suites ———
export function listSuites() {
  return all('SELECT id, name, description, cases, created_at, updated_at FROM eval_suites ORDER BY updated_at DESC').map((s: any) => {
    const cases = JSON.parse(s.cases);
    const last = get<any>('SELECT score, created_at FROM eval_runs WHERE suite_id = ? AND status = ? ORDER BY created_at DESC LIMIT 1', s.id, 'done');
    return { id: s.id, name: s.name, description: s.description, caseCount: cases.length, created_at: s.created_at, updated_at: s.updated_at, lastScore: last?.score ?? null, lastRunAt: last?.created_at ?? null };
  });
}

export interface Suite {
  id: string;
  name: string;
  description: string | null;
  cases: EvalCase[];
  created_at: number;
  updated_at: number;
}

export function getSuite(sid: string): Suite {
  const s = get<any>('SELECT * FROM eval_suites WHERE id = ?', sid);
  if (!s) throw new HttpError(404, 'Suite not found');
  return { id: s.id, name: s.name, description: s.description, cases: JSON.parse(s.cases) as EvalCase[], created_at: s.created_at, updated_at: s.updated_at };
}

export function createSuite(name: string, description = '', cases: any[] = []) {
  const sid = id('ste_');
  dbRun('INSERT INTO eval_suites (id, name, description, cases, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', sid, name.slice(0, 120) || 'Untitled suite', description, JSON.stringify(normalizeCases(cases)), Date.now(), Date.now());
  return getSuite(sid);
}

export function updateSuite(sid: string, patch: { name?: string; description?: string; cases?: any[] }) {
  const s = getSuite(sid);
  dbRun(
    'UPDATE eval_suites SET name = ?, description = ?, cases = ?, updated_at = ? WHERE id = ?',
    patch.name ?? s.name,
    patch.description ?? s.description,
    JSON.stringify(patch.cases ? normalizeCases(patch.cases) : s.cases),
    Date.now(),
    sid,
  );
  return getSuite(sid);
}

export function deleteSuite(sid: string) {
  dbRun('DELETE FROM eval_suites WHERE id = ?', sid);
  dbRun('DELETE FROM eval_runs WHERE suite_id = ?', sid);
}

export async function generateCases(description: string, count = 8, model?: string): Promise<EvalCase[]> {
  const { data } = await completeJson<{ cases: any[] }>({
    model: resolveModel(model ?? 'default'),
    system:
      'You design evaluation suites for AI agents. Write diverse, realistic test cases that probe the described behaviour, including edge cases and at least one adversarial or tricky case. Prefer objective graders (contains, regex, json_match, exact) when the answer is checkable; use llm_judge with a crisp rubric otherwise.',
    messages: [
      {
        role: 'user',
        parts: [
          {
            type: 'text',
            text: `Describe-what-to-test:\n${description}\n\nReturn JSON: {"cases": [{"input": string, "expected"?: string, "grader": "exact"|"contains"|"regex"|"json_match"|"llm_judge", "graderArg"?: string (newline-separated strings for contains, a regex for regex), "rubric"?: string}]} with exactly ${Math.min(Math.max(count, 1), 40)} cases.`,
          },
        ],
      },
    ],
    maxTokens: 12000,
    source: 'lab:generate',
  });
  return normalizeCases(data?.cases ?? []);
}

// ——— running ———
export function targetLabel(t: Target): string {
  if (t.label) return t.label;
  if (t.type === 'model') return t.model;
  try {
    const a = getAgent(t.agentId);
    return `${a.name} v${t.version ?? a.version}`;
  } catch {
    return t.agentId;
  }
}

function resolveTarget(t: Target): { agentId: string; config: AgentConfig } {
  if (t.type === 'agent') {
    const a = getAgent(t.agentId);
    return { agentId: a.id, config: t.version && t.version !== a.version ? getAgentVersionConfig(a.id, t.version) : a.config };
  }
  return {
    agentId: `lab-model`,
    config: normalizeConfig({ system: t.system || 'You are a helpful assistant. Answer the user directly.', model: t.model, tools: [], memory: false, maxSteps: 4, budgetUsd: 0 }, 'standard'),
  };
}

/** Run one case against a config. Each case gets its own trace run so it can be inspected. */
export async function runCase(agentId: string, config: AgentConfig, c: EvalCase, opts: { signal: AbortSignal; batchId?: string; label?: string; traced?: boolean; appendSystem?: string; judgeModel?: string }): Promise<CaseResult> {
  const t0 = Date.now();
  let trace: RunHandle | undefined;
  if (opts.traced !== false) trace = startRun('eval', { refId: opts.batchId, title: `${opts.label ?? ''} · ${truncate(c.input, 60, '…')}`, input: { caseId: c.id, input: c.input } });
  const signal = trace ? AbortSignal.any([opts.signal, trace.signal]) : opts.signal;
  try {
    const r = await executeAgent({
      agentId,
      config,
      input: c.input,
      signal,
      onEvent: trace ? pipeToRun(trace) : undefined,
      budget: newBudget(config.budgetUsd, config.maxSteps),
      appendSystem: opts.appendSystem,
      source: 'lab',
      noMemoryWrite: true,
      exact: agentId === 'lab-model' ? 'model' : undefined,
    });
    const g = await grade(c, r.output, { judgeModel: opts.judgeModel, signal: opts.signal });
    trace?.emit({ type: 'grade', score: g.score, reason: g.reason });
    trace?.finish({ output: r.output, score: g.score, reason: g.reason }, r.usage);
    return { caseId: c.id, output: r.output, score: g.score, reason: g.reason, latencyMs: Date.now() - t0, cost: r.usage.costUsd + (g.cost ?? 0), runId: trace?.id, error: r.stop === 'error' ? r.error : undefined };
  } catch (e) {
    trace?.fail(e);
    return { caseId: c.id, output: '', score: 0, reason: 'Run failed', latencyMs: Date.now() - t0, cost: 0, runId: trace?.id, error: (e as Error).message };
  }
}

export function weightedScore(cases: EvalCase[], results: CaseResult[]) {
  let w = 0;
  let s = 0;
  for (const r of results) {
    const c = cases.find((x) => x.id === r.caseId);
    const wt = c?.weight ?? 1;
    w += wt;
    s += wt * r.score;
  }
  return w ? s / w : 0;
}

/**
 * Evaluate a config on (a subset of) a suite without creating batch rows — used by the
 * researcher's guarded self-improvement.
 */
export async function scoreConfig(suiteId: string, agentId: string, config: AgentConfig, opts: { signal: AbortSignal; maxCases?: number; appendSystem?: string; label?: string }) {
  const suite = getSuite(suiteId);
  const cases = suite.cases.slice(0, opts.maxCases ?? suite.cases.length);
  const results = await mapLimit(cases, 3, (c) => runCase(agentId, config, c, { signal: opts.signal, traced: false, appendSystem: opts.appendSystem, label: opts.label }));
  return { score: weightedScore(cases, results), cost: results.reduce((a, r) => a + r.cost, 0), results };
}

export async function startSuiteRun(sid: string, targets: Target[], opts: { concurrency?: number; caseIds?: string[] } = {}) {
  const suite = getSuite(sid);
  if (!targets.length) throw new HttpError(400, 'Pick at least one target');
  if (!suite.cases.length) throw new HttpError(400, 'This suite has no cases yet');
  const cases = opts.caseIds?.length ? suite.cases.filter((c) => opts.caseIds!.includes(c.id)) : suite.cases;
  const labels = targets.map(targetLabel);
  const resolved = targets.map(resolveTarget);
  const batch = startRun('eval', { refId: sid, title: `${suite.name} · ${labels.join(' vs ')}`, input: { targets, labels, caseCount: cases.length } });
  const evalIds = targets.map((t, i) => {
    const eid = id('evr_');
    dbRun('INSERT INTO eval_runs (id, suite_id, target, status, results, score, cost, run_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', eid, sid, JSON.stringify({ ...t, label: labels[i] }), 'running', '[]', null, 0, batch.id, Date.now());
    return eid;
  });
  const judgeModel = getSettings().models.verifier;

  void (async () => {
    const results: CaseResult[][] = targets.map(() => []);
    const jobs = cases.flatMap((c) => targets.map((_, ti) => ({ c, ti })));
    let done = 0;
    try {
      await mapLimit(jobs, Math.max(1, Math.min(opts.concurrency ?? 3, 8)), async ({ c, ti }) => {
        if (batch.signal.aborted) return;
        const r = await runCase(resolved[ti].agentId, resolved[ti].config, c, { signal: batch.signal, batchId: batch.id, label: labels[ti], judgeModel });
        results[ti].push(r);
        batch.addCost(r.cost);
        done++;
        batch.emit({ type: 'case_result', target: ti, label: labels[ti], caseId: c.id, score: r.score, reason: r.reason, latencyMs: r.latencyMs, cost: r.cost, traceRunId: r.runId, error: r.error, progress: { done, total: jobs.length } });
        dbRun('UPDATE eval_runs SET results = ?, cost = ? WHERE id = ?', JSON.stringify(results[ti]), results[ti].reduce((a, x) => a + x.cost, 0), evalIds[ti]);
      });
      const summary = targets.map((_, ti) => {
        const score = weightedScore(cases, results[ti]);
        dbRun('UPDATE eval_runs SET status = ?, score = ? WHERE id = ?', batch.signal.aborted ? 'cancelled' : 'done', score, evalIds[ti]);
        if (targets[ti].type === 'agent') {
          const t = targets[ti] as Extract<Target, { type: 'agent' }>;
          const v = t.version ?? getAgent(t.agentId).version;
          dbRun('UPDATE agent_versions SET score = ? WHERE agent_id = ? AND version = ?', score, t.agentId, v);
        }
        return { label: labels[ti], score };
      });
      batch.emit({ type: 'batch_done', summary });
      batch.finish({ summary, evalRunIds: evalIds });
    } catch (e) {
      for (const eid of evalIds) dbRun("UPDATE eval_runs SET status = 'error' WHERE id = ?", eid);
      batch.fail(e);
    }
  })();
  return { runId: batch.id, evalRunIds: evalIds };
}

export function listSuiteRuns(sid: string) {
  const rows = all<any>('SELECT id, target, status, score, cost, run_id, created_at FROM eval_runs WHERE suite_id = ? ORDER BY created_at DESC LIMIT 300', sid);
  const batches = new Map<string, any>();
  for (const r of rows) {
    const t = JSON.parse(r.target);
    const b = batches.get(r.run_id) ?? { runId: r.run_id, created_at: r.created_at, targets: [] as any[] };
    b.targets.push({ evalRunId: r.id, label: t.label, target: t, status: r.status, score: r.score, cost: r.cost });
    batches.set(r.run_id, b);
  }
  return [...batches.values()];
}

/** Matrix view for a batch: cases × targets with win-rate, cost and latency per target. */
export function batchDetail(runId: string) {
  const rows = all<any>('SELECT * FROM eval_runs WHERE run_id = ? ORDER BY created_at, id', runId);
  if (!rows.length) throw new HttpError(404, 'Batch not found');
  const suite = getSuite(rows[0].suite_id);
  const targets: any[] = rows.map((r) => ({ evalRunId: r.id, ...JSON.parse(r.target), status: r.status, score: r.score, cost: r.cost, results: JSON.parse(r.results || '[]') as CaseResult[] }));
  const caseIds = suite.cases.map((c) => c.id).filter((cid) => targets.some((t) => t.results.some((r: CaseResult) => r.caseId === cid)));
  const wins = targets.map(() => 0);
  let decided = 0;
  for (const cid of caseIds) {
    const scores = targets.map((t) => t.results.find((r: CaseResult) => r.caseId === cid)?.score ?? -1);
    const best = Math.max(...scores);
    const winners = scores.map((s, i) => (s === best ? i : -1)).filter((i) => i >= 0);
    if (winners.length === 1 && targets.length > 1) {
      wins[winners[0]]++;
      decided++;
    }
  }
  return {
    suite: { id: suite.id, name: suite.name },
    cases: suite.cases.filter((c) => caseIds.includes(c.id)),
    targets: targets.map((t, i) => ({
      ...t,
      winRate: decided ? wins[i] / caseIds.length : null,
      wins: wins[i],
      avgLatencyMs: t.results.length ? Math.round(t.results.reduce((a: number, r: CaseResult) => a + r.latencyMs, 0) / t.results.length) : 0,
    })),
    ties: caseIds.length - decided,
  };
}

// ——— prompt arena (blind) ———
export function startArena(prompt: string, models: string[], system?: string) {
  ensureLabTables();
  if (models.length < 2) throw new HttpError(400, 'Pick at least two models');
  const run = startRun('eval', { refId: 'arena', title: `Arena: ${truncate(prompt, 60, '…')}`, input: { slots: models.length } });
  const aid = id('arn_');
  dbRun('INSERT INTO lab_arenas (id, run_id, prompt, system, models, created_at) VALUES (?, ?, ?, ?, ?, ?)', aid, run.id, prompt, system ?? null, JSON.stringify(models), Date.now());
  void (async () => {
    const stats = await Promise.all(
      models.map(async (m, i) => {
        const channel = `slot-${i}`;
        const t0 = Date.now();
        try {
          for await (const ev of llmStream({ model: m, system, messages: [{ role: 'user', parts: [{ type: 'text', text: prompt }] }], signal: run.signal, source: 'lab:arena', maxTokens: 16000, exact: 'model' })) {
            if (ev.type === 'text') run.text(ev.delta, channel);
            else if (ev.type === 'done') {
              run.addCost(ev.usage.costUsd ?? 0);
              run.emit({ type: 'slot_done', slot: i, ms: Date.now() - t0, tokens: ev.usage.outputTokens, cost: ev.usage.costUsd });
            }
          }
          return { slot: i, ok: true };
        } catch (e) {
          run.emit({ type: 'slot_error', slot: i, error: (e as Error).message });
          return { slot: i, ok: false };
        }
      }),
    );
    run.finish({ stats });
  })();
  return { arenaId: aid, runId: run.id, slots: models.length };
}

/** Record a blind preference and only then reveal which model was which. */
export function voteArena(aid: string, winner: number | null) {
  ensureLabTables();
  const a = get<any>('SELECT * FROM lab_arenas WHERE id = ?', aid);
  if (!a) throw new HttpError(404, 'Arena not found');
  dbRun('UPDATE lab_arenas SET winner = ?, voted_at = ? WHERE id = ?', winner, Date.now(), aid);
  return { models: JSON.parse(a.models) as string[], winner };
}

/** Aggregated blind-vote leaderboard. */
export function arenaLeaderboard() {
  ensureLabTables();
  const rows = all<any>('SELECT models, winner FROM lab_arenas WHERE voted_at IS NOT NULL');
  const t = new Map<string, { model: string; wins: number; appearances: number }>();
  for (const r of rows) {
    const models: string[] = JSON.parse(r.models);
    models.forEach((m, i) => {
      const e = t.get(m) ?? { model: m, wins: 0, appearances: 0 };
      e.appearances++;
      if (r.winner === i) e.wins++;
      t.set(m, e);
    });
  }
  return [...t.values()].sort((a, b) => b.wins / Math.max(1, b.appearances) - a.wins / Math.max(1, a.appearances));
}
