import { all, db, get, run, tx } from '../db.js';
import { id, HttpError } from '../util.js';
import { getSettings } from '../settings.js';
import { newApiKey, hashApiKey } from '../auth.js';
import type { Effort } from '../llm/index.js';

/**
 * Agents: a named, versioned config. Every material change to the config writes a new row in
 * agent_versions, so any run can be traced to the exact prompt/tools/model it used and any
 * version can be restored. API keys are stored only as SHA-256 hashes.
 */
export interface ResearcherConfig {
  /** Default research question for scheduled or empty-input runs. */
  goal?: string;
  cycles: number;
  hypothesesPerCycle: number;
  /** Rubric the verifier scores each cycle's findings against. */
  metric: string;
  /** The section of the prompt the agent is allowed to rewrite about itself. */
  playbook: string;
  selfImprove: boolean;
  /** Lab suite used to decide whether a self-proposed playbook is better. */
  evalSuiteId?: string;
  /** Stop after this many cycles without a better score. */
  plateau: number;
  /** A candidate must beat the incumbent by at least this much to be promoted. */
  minGain: number;
  /** Max eval cases used per promotion check (cost control). */
  promotionCases: number;
}

export interface AgentConfig {
  system: string;
  model: string;
  tools: string[];
  mcpServers: string[];
  skills?: string[];
  maxSteps: number;
  budgetUsd: number;
  maxDepth: number;
  effort?: Effort;
  memory: boolean;
  outputFormat?: 'text' | 'json';
  researcher?: ResearcherConfig;
}

export interface AgentRow {
  id: string;
  name: string;
  description: string | null;
  kind: 'standard' | 'researcher';
  config: AgentConfig;
  version: number;
  hasKey: boolean;
  created_at: number;
  updated_at: number;
}

let ensured = false;
/** Tables this module adds on top of the core schema. */
export function ensureAgentTables() {
  if (ensured) return;
  db().exec(`
    CREATE TABLE IF NOT EXISTS agent_threads (
      id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, title TEXT, messages TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS threads_agent ON agent_threads(agent_id, updated_at);
    CREATE TABLE IF NOT EXISTS agent_experiments (
      id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, run_id TEXT, cycle INTEGER, kind TEXT NOT NULL,
      before TEXT, after TEXT, rationale TEXT, candidate_score REAL, incumbent_score REAL,
      promoted INTEGER NOT NULL DEFAULT 0, version INTEGER, note TEXT, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS exp_agent ON agent_experiments(agent_id, created_at);
  `);
  ensured = true;
}

export const DEFAULT_RESEARCHER: ResearcherConfig = {
  cycles: 3,
  hypothesesPerCycle: 3,
  metric:
    'Score 0–1. 1.0 = findings directly answer the question, every claim is supported by a cited primary or high-quality source, contradictions are surfaced, and remaining uncertainty is stated. Deduct for unsupported claims, vague answers, stale or low-quality sources, and missed obvious angles.',
  playbook:
    '1. Start from what memory already says; do not repeat failed approaches.\n2. Prefer primary sources (papers, statutes, opinions, datasets, official docs) over commentary.\n3. When a claim is quantitative, try to reproduce or sanity-check it with code.\n4. Keep each sub-investigation narrow; record sources for every finding.',
  selfImprove: true,
  plateau: 2,
  minGain: 0.02,
  promotionCases: 8,
};

export function defaultConfig(kind: 'standard' | 'researcher' = 'standard'): AgentConfig {
  const s = getSettings();
  const base: AgentConfig = {
    system: 'You are a capable, careful assistant. Think through the task, use tools when they help, and finish with a clear, complete answer.',
    model: s.models.default,
    tools: ['web', 'memory'],
    mcpServers: [],
    maxSteps: 30,
    budgetUsd: s.agents.defaultBudgetUsd || 2,
    maxDepth: 2,
    memory: true,
    outputFormat: 'text',
  };
  if (kind === 'researcher') {
    return {
      ...base,
      system:
        'You are an autonomous research scientist. You investigate questions rigorously, design small experiments when possible, cite every claim, and learn from your own past runs.',
      model: s.models.research,
      tools: ['web', 'research', 'code', 'memory', 'subagents'],
      maxSteps: 40,
      budgetUsd: Math.max(5, s.agents.defaultBudgetUsd || 5),
      researcher: { ...DEFAULT_RESEARCHER },
    };
  }
  return base;
}

/** Fill in any missing fields so older/partial configs are always runnable. */
export function normalizeConfig(c: Partial<AgentConfig> | undefined, kind: 'standard' | 'researcher'): AgentConfig {
  const d = defaultConfig(kind);
  const out: AgentConfig = {
    ...d,
    ...(c ?? {}),
    tools: Array.isArray(c?.tools) ? c!.tools.filter((t) => typeof t === 'string') : d.tools,
    mcpServers: Array.isArray(c?.mcpServers) ? c!.mcpServers : [],
    maxSteps: clamp(Number(c?.maxSteps ?? d.maxSteps), 1, 200),
    budgetUsd: clamp(Number(c?.budgetUsd ?? d.budgetUsd), 0, 500),
    maxDepth: clamp(Number(c?.maxDepth ?? d.maxDepth), 0, 5),
    memory: c?.memory ?? d.memory,
  };
  if (kind === 'researcher') out.researcher = { ...DEFAULT_RESEARCHER, ...(c?.researcher ?? {}) };
  else delete out.researcher;
  return out;
}

function clamp(n: number, lo: number, hi: number) {
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo;
}

function hydrate(row: any): AgentRow {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    kind: row.kind,
    config: normalizeConfig(JSON.parse(row.config), row.kind),
    version: row.version,
    hasKey: !!row.api_key,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function listAgents() {
  ensureAgentTables();
  const rows = all<any>(`
    SELECT a.*,
      (SELECT COUNT(*) FROM runs r WHERE r.kind = 'agent' AND r.ref_id = a.id) AS run_count,
      (SELECT COALESCE(SUM(cost), 0) FROM runs r WHERE r.kind = 'agent' AND r.ref_id = a.id) AS total_cost,
      (SELECT status FROM runs r WHERE r.kind = 'agent' AND r.ref_id = a.id ORDER BY started_at DESC LIMIT 1) AS last_status,
      (SELECT started_at FROM runs r WHERE r.kind = 'agent' AND r.ref_id = a.id ORDER BY started_at DESC LIMIT 1) AS last_run_at
    FROM agents a ORDER BY a.updated_at DESC`);
  return rows.map((r) => {
    let model = '';
    try {
      model = JSON.parse(r.config).model ?? '';
    } catch {
      /* ignore */
    }
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      kind: r.kind,
      version: r.version,
      updated_at: r.updated_at,
      model,
      runs: r.run_count,
      cost: r.total_cost,
      lastStatus: r.last_status,
      lastRunAt: r.last_run_at,
      deployed: !!r.api_key,
    };
  });
}

export function getAgent(aid: string): AgentRow {
  const row = get('SELECT * FROM agents WHERE id = ?', aid);
  if (!row) throw new HttpError(404, 'Agent not found');
  return hydrate(row);
}

export function getAgentVersionConfig(aid: string, version: number): AgentConfig {
  const a = getAgent(aid);
  const v = get<{ config: string }>('SELECT config FROM agent_versions WHERE agent_id = ? AND version = ?', aid, version);
  if (!v) throw new HttpError(404, `Version ${version} not found`);
  return normalizeConfig(JSON.parse(v.config), a.kind);
}

export function createAgent(input: { name: string; description?: string; kind?: 'standard' | 'researcher'; config?: Partial<AgentConfig>; note?: string }): AgentRow {
  ensureAgentTables();
  const kind = input.kind === 'researcher' ? 'researcher' : 'standard';
  const config = normalizeConfig(input.config, kind);
  const aid = id('agt_');
  const now = Date.now();
  tx(() => {
    run(
      'INSERT INTO agents (id, name, description, kind, config, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
      aid,
      (input.name || 'Untitled agent').slice(0, 120),
      input.description ?? null,
      kind,
      JSON.stringify(config),
      now,
      now,
    );
    run('INSERT INTO agent_versions (id, agent_id, version, config, note, created_at) VALUES (?, ?, 1, ?, ?, ?)', id('agv_'), aid, JSON.stringify(config), input.note ?? 'Created', now);
  });
  return getAgent(aid);
}

/**
 * Save name/description/config. A changed config creates a new version (with an optional note
 * and score); metadata-only edits don't.
 */
export function saveAgent(aid: string, patch: { name?: string; description?: string; kind?: 'standard' | 'researcher'; config?: Partial<AgentConfig>; note?: string; score?: number }): { agent: AgentRow; newVersion: boolean } {
  const a = getAgent(aid);
  const kind = patch.kind ?? a.kind;
  const next = patch.config ? normalizeConfig({ ...a.config, ...patch.config }, kind) : normalizeConfig(a.config, kind);
  const changed = JSON.stringify(next) !== JSON.stringify(a.config) || kind !== a.kind;
  const now = Date.now();
  let version = a.version;
  tx(() => {
    if (changed) {
      const max = get<{ v: number }>('SELECT MAX(version) AS v FROM agent_versions WHERE agent_id = ?', aid)?.v ?? a.version;
      version = max + 1;
      run('INSERT INTO agent_versions (id, agent_id, version, config, note, score, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id('agv_'), aid, version, JSON.stringify(next), patch.note ?? null, patch.score ?? null, now);
    }
    run(
      'UPDATE agents SET name = ?, description = ?, kind = ?, config = ?, version = ?, updated_at = ? WHERE id = ?',
      (patch.name ?? a.name).slice(0, 120),
      patch.description ?? a.description,
      kind,
      JSON.stringify(next),
      version,
      now,
      aid,
    );
  });
  return { agent: getAgent(aid), newVersion: changed };
}

export function listVersions(aid: string) {
  return all('SELECT version, note, score, config, created_at FROM agent_versions WHERE agent_id = ? ORDER BY version DESC', aid).map((v: any) => ({ ...v, config: JSON.parse(v.config) }));
}

export function setVersionScore(aid: string, version: number, score: number) {
  run('UPDATE agent_versions SET score = ? WHERE agent_id = ? AND version = ?', score, aid, version);
}

export function rollback(aid: string, version: number) {
  const cfg = getAgentVersionConfig(aid, version);
  return saveAgent(aid, { config: cfg, note: `Rolled back to v${version}` });
}

export function deleteAgent(aid: string) {
  ensureAgentTables();
  tx(() => {
    run('DELETE FROM agents WHERE id = ?', aid);
    run('DELETE FROM agent_versions WHERE agent_id = ?', aid);
    run('DELETE FROM agent_memory WHERE agent_id = ?', aid);
    run('DELETE FROM schedules WHERE agent_id = ?', aid);
    run('DELETE FROM agent_threads WHERE agent_id = ?', aid);
  });
}

// ——— API keys ———
export function rotateKey(aid: string): string {
  getAgent(aid);
  const { key, hash } = newApiKey();
  run('UPDATE agents SET api_key = ?, updated_at = ? WHERE id = ?', hash, Date.now(), aid);
  return key;
}
export function revokeKey(aid: string) {
  run('UPDATE agents SET api_key = NULL WHERE id = ?', aid);
}
export function checkAgentKey(aid: string, key: string | undefined): boolean {
  if (!key) return false;
  const row = get<{ api_key: string | null }>('SELECT api_key FROM agents WHERE id = ?', aid);
  return !!row?.api_key && row.api_key === hashApiKey(key);
}

// ——— templates ———
export interface AgentTemplate {
  id?: string;
  name: string;
  description?: string;
  kind?: 'standard' | 'researcher';
  config: Partial<AgentConfig>;
  evalCases?: any[];
  schedule?: { cron: string; input: string };
}

/** Create an agent from a template (used by the gallery and by Marketplace installs). */
export function createAgentFromTemplate(tpl: AgentTemplate): AgentRow {
  const a = createAgent({ name: tpl.name, description: tpl.description, kind: tpl.kind, config: tpl.config, note: `From template${tpl.id ? ` "${tpl.id}"` : ''}` });
  if (tpl.schedule?.cron) {
    run('INSERT INTO schedules (id, agent_id, cron, input, enabled, created_at) VALUES (?, ?, ?, ?, 0, ?)', id('sch_'), a.id, tpl.schedule.cron, tpl.schedule.input ?? '', Date.now());
  }
  return a;
}

// ——— experiments log ———
export function logExperiment(e: {
  agentId: string;
  runId?: string;
  cycle?: number;
  kind: string;
  before?: string;
  after?: string;
  rationale?: string;
  candidateScore?: number | null;
  incumbentScore?: number | null;
  promoted?: boolean;
  version?: number | null;
  note?: string;
}) {
  ensureAgentTables();
  const eid = id('exp_');
  run(
    'INSERT INTO agent_experiments (id, agent_id, run_id, cycle, kind, before, after, rationale, candidate_score, incumbent_score, promoted, version, note, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    eid,
    e.agentId,
    e.runId ?? null,
    e.cycle ?? null,
    e.kind,
    e.before ?? null,
    e.after ?? null,
    e.rationale ?? null,
    e.candidateScore ?? null,
    e.incumbentScore ?? null,
    e.promoted ? 1 : 0,
    e.version ?? null,
    e.note ?? null,
    Date.now(),
  );
  return eid;
}

export function listExperiments(agentId?: string) {
  ensureAgentTables();
  const rows = agentId
    ? all('SELECT e.*, a.name AS agent_name FROM agent_experiments e LEFT JOIN agents a ON a.id = e.agent_id WHERE e.agent_id = ? ORDER BY e.created_at DESC LIMIT 200', agentId)
    : all('SELECT e.*, a.name AS agent_name FROM agent_experiments e LEFT JOIN agents a ON a.id = e.agent_id ORDER BY e.created_at DESC LIMIT 200');
  return rows.map((r: any) => ({ ...r, promoted: !!r.promoted }));
}
