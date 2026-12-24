import { runAgent, newBudget, type AgentEvent, type Budget, type AgentResult } from '../agent/loop.js';
import { buildAgentTools } from '../agent/tools/index.js';
import { searchMemory, addMemory } from '../agent/tools/memory.js';
import { skillsPrompt } from '../agent/skills.js';
import { startRun, type RunHandle } from '../hub.js';
import { get, run as dbRun, all } from '../db.js';
import type { Msg } from '../llm/index.js';
import { id, truncate, HttpError } from '../util.js';
import { getAgent, getAgentVersionConfig, ensureAgentTables, type AgentConfig, type AgentRow } from './store.js';

/**
 * Executes agents. One function (`executeAgent`) does the actual work and is shared by the
 * Playground, chat threads, the public API, schedules, Lab evals and the researcher runtime,
 * so every surface behaves identically.
 */
export interface ExecuteOptions {
  agentId: string;
  config: AgentConfig;
  input: string;
  history?: Msg[];
  signal: AbortSignal;
  onEvent?: (ev: AgentEvent) => void;
  budget?: Budget;
  model?: string;
  /** Extra system text appended after the agent's own prompt (researcher playbooks, eval hints). */
  appendSystem?: string;
  source?: string;
  /** See ChatRequest.exact. */
  exact?: 'company' | 'model';
  depth?: number;
  channel?: string;
  /** Skip automatic episodic-memory notes (evals shouldn't pollute memory). */
  noMemoryWrite?: boolean;
}

export interface ExecuteResult extends AgentResult {
  output: string;
  system: string;
}

export function composeSystem(config: AgentConfig, agentId: string, input: string, appendSystem?: string) {
  const parts = [config.system.trim()];
  if (appendSystem) parts.push(appendSystem.trim());
  if (config.tools.includes('skills')) {
    const sp = skillsPrompt(config.skills);
    if (sp) parts.push(sp);
  }
  if (config.memory) {
    const lessons = searchMemory(agentId, input, 5, 'lesson');
    const facts = searchMemory(agentId, input, 5, 'fact');
    const notes = searchMemory(agentId, input, 3, 'note');
    const rows = [...lessons, ...facts, ...notes];
    if (rows.length) {
      parts.push(
        ['## What you remember from earlier runs', 'Use these if relevant. Lessons are advice from your past self — follow them unless clearly wrong.', ...rows.map((r) => `- [${r.kind}] ${r.content}`)].join('\n'),
      );
    }
  }
  if (config.outputFormat === 'json') parts.push('## Output format\nYour final answer must be a single JSON value and nothing else.');
  parts.push(`Today is ${new Date().toDateString()}.`);
  return parts.join('\n\n');
}

export async function executeAgent(o: ExecuteOptions): Promise<ExecuteResult> {
  const config = o.config;
  const groups = config.memory && !config.tools.includes('memory') ? [...config.tools, 'memory'] : config.tools;
  const system = composeSystem(config, o.agentId, o.input, o.appendSystem);
  const getTools = await buildAgentTools({
    agentId: o.agentId,
    groups,
    mcpServers: config.mcpServers,
    skills: config.skills,
    maxDepth: config.maxDepth,
    system,
    onNotice: (message) => o.onEvent?.({ type: 'notice', message }),
  });
  const budget = o.budget ?? newBudget(config.budgetUsd, config.maxSteps);
  const messages: Msg[] = [...(o.history ?? []), { role: 'user', parts: [{ type: 'text', text: o.input || '(no input)' }] }];
  const r = await runAgent({
    model: o.model ?? config.model,
    system,
    messages,
    tools: getTools(o.depth ?? 0),
    budget,
    effort: config.effort,
    signal: o.signal,
    onEvent: o.onEvent,
    depth: o.depth ?? 0,
    channel: o.channel,
    env: { agentId: o.agentId },
    source: o.source ?? `agent:${o.agentId}`,
    exact: o.exact,
  });
  if (config.memory && !o.noMemoryWrite && r.text.trim() && r.stop === 'end') {
    // Lightweight episodic note so the agent knows what it has already answered.
    addMemory(o.agentId, 'note', `Asked: ${truncate(o.input, 200, '…')} → Answered: ${truncate(r.text.replace(/\s+/g, ' '), 300, '…')}`, 'episode', 0.5);
  }
  return { ...r, output: r.text, system };
}

/** Forward loop events onto a hub run (text and reasoning are coalesced there). */
export function pipeToRun(handle: RunHandle) {
  return (ev: AgentEvent) => {
    switch (ev.type) {
      case 'text':
        handle.text(ev.delta, ev.channel);
        break;
      case 'reasoning':
        handle.reasoning(ev.delta, ev.channel);
        break;
      case 'usage':
        handle.addCost(ev.usage.costUsd ?? 0);
        handle.emit({ ...ev });
        break;
      default:
        handle.emit({ ...ev });
    }
  };
}

export interface StartedRun {
  runId: string;
  done: Promise<{ status: 'done' | 'error' | 'cancelled'; output: string; error?: string; cost: number }>;
}

/** Start an agent run detached from the request. Researchers get their research-program runtime. */
export async function startAgentRun(aid: string, opts: { input: string; model?: string; version?: number; trigger?: string; threadId?: string }): Promise<StartedRun> {
  const agent = getAgent(aid);
  const config = opts.version && opts.version !== agent.version ? getAgentVersionConfig(aid, opts.version) : agent.config;
  const title = `${agent.name}: ${(opts.input || config.researcher?.goal || '').slice(0, 80)}`;
  const handle = startRun('agent', { refId: aid, title, input: { input: opts.input, version: opts.version ?? agent.version, model: opts.model, trigger: opts.trigger ?? 'manual', threadId: opts.threadId } });
  const done = (async () => {
    try {
      if (agent.kind === 'researcher' && !opts.threadId) {
        const { runResearchProgram } = await import('./researcher.js');
        const out = await runResearchProgram({ agent, config, question: opts.input || config.researcher?.goal || '', handle, model: opts.model });
        handle.finish({ output: out.report, bestScore: out.bestScore, cycles: out.cycles, stop: out.stop });
        return { status: 'done' as const, output: out.report, cost: handle.cost };
      }
      const history = opts.threadId ? loadThread(opts.threadId).messages : undefined;
      const r = await executeAgent({ agentId: aid, config, input: opts.input, history, model: opts.model, signal: handle.signal, onEvent: pipeToRun(handle) });
      if (opts.threadId) saveThreadMessages(opts.threadId, r.messages, opts.input);
      if (r.stop === 'error') {
        handle.fail(new Error(r.error ?? 'Agent failed'));
        return { status: 'error' as const, output: r.output, error: r.error, cost: handle.cost };
      }
      handle.finish({ output: r.output, stop: r.stop, steps: r.steps }, r.usage);
      return { status: handle.signal.aborted ? ('cancelled' as const) : ('done' as const), output: r.output, cost: handle.cost };
    } catch (e) {
      handle.fail(e);
      return { status: 'error' as const, output: '', error: (e as Error).message, cost: handle.cost };
    }
  })();
  return { runId: handle.id, done };
}

// ——— chat threads ———
export function createThread(aid: string, title: string) {
  ensureAgentTables();
  const tid = id('thr_');
  dbRun('INSERT INTO agent_threads (id, agent_id, title, messages, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', tid, aid, title.slice(0, 120), '[]', Date.now(), Date.now());
  return tid;
}
export function loadThread(tid: string): { id: string; agent_id: string; title: string; messages: Msg[] } {
  ensureAgentTables();
  const row = get<any>('SELECT * FROM agent_threads WHERE id = ?', tid);
  if (!row) throw new HttpError(404, 'Thread not found');
  return { ...row, messages: JSON.parse(row.messages) };
}
function saveThreadMessages(tid: string, messages: Msg[], lastInput: string) {
  dbRun('UPDATE agent_threads SET messages = ?, updated_at = ? WHERE id = ?', JSON.stringify(messages), Date.now(), tid);
  void lastInput;
}
export function listThreads(aid: string) {
  ensureAgentTables();
  return all('SELECT id, title, created_at, updated_at FROM agent_threads WHERE agent_id = ? ORDER BY updated_at DESC LIMIT 50', aid);
}
/** Flatten a stored transcript to {role, text} for display. */
export function threadForDisplay(tid: string) {
  const t = loadThread(tid);
  const msgs = t.messages
    .map((m) => ({
      role: m.role,
      text: m.parts.filter((p) => p.type === 'text').map((p: any) => p.text).join(''),
      tools: m.parts.filter((p) => p.type === 'tool_call').map((p: any) => p.name),
    }))
    .filter((m) => m.text.trim() || m.tools.length);
  return { id: t.id, title: t.title, messages: msgs };
}

export type { AgentRow };
