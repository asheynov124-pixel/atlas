import { completeJson, resolveModel, providerStatus } from '../llm/index.js';
import { TOOL_CATALOG } from '../agent/tools/index.js';
import { listRuns, getRun } from '../hub.js';
import { all } from '../db.js';
import { createAgentFromTemplate, getAgent, normalizeConfig, type AgentConfig, type AgentRow } from './store.js';
import { createSuite } from '../lab/suites.js';
import { parseCron } from './cron.js';
import { truncate } from '../util.js';

/**
 * Turn a plain-English description into a complete agent: a strong system prompt, the right
 * tools, a model, starter eval cases (saved as a Lab suite) and an optional schedule.
 */
function availableModels(): string[] {
  return providerStatus()
    .filter((p) => p.configured && p.kind !== 'mock')
    .flatMap((p) => p.models.slice(0, 4).map((m) => `${p.id}:${m.id}`));
}

const PROMPT_GUIDE = `Write the system prompt the way an expert prompt engineer would:
- Open with the role and the job in one or two sentences.
- Give a numbered method (how to approach the task, which tools to use when, how to verify).
- Specify the output format precisely.
- State hard rules (what never to do: invent sources, give unchecked numbers, etc.).
- Plain English, no fluff, 120–350 words.`;

export async function draftAgent(prompt: string, model?: string): Promise<AgentRow> {
  const models = availableModels();
  const { data } = await completeJson<any>({
    model: resolveModel(model ?? 'default'),
    system: `You design AI agents for Atlas Studio. Given a description, produce a complete agent definition.\n\n${PROMPT_GUIDE}`,
    messages: [
      {
        role: 'user',
        parts: [
          {
            type: 'text',
            text: `DESCRIPTION:\n${prompt}

AVAILABLE TOOL GROUPS (choose only what is needed):
${TOOL_CATALOG.map((t) => `- ${t.id}: ${t.description}`).join('\n')}

AVAILABLE MODELS (pick one, or "default"): ${models.join(', ') || 'default'}

Use kind "researcher" only if the description asks for an autonomous, multi-cycle, self-improving researcher; otherwise "standard".

Return JSON:
{
  "name": string (2-4 words),
  "description": string (one sentence),
  "kind": "standard" | "researcher",
  "system": string,
  "tools": string[],
  "model": string,
  "maxSteps": number,
  "budgetUsd": number,
  "memory": boolean,
  "outputFormat": "text" | "json",
  "researcherGoal"?: string,
  "evalCases": [{"input": string, "grader": "contains"|"regex"|"llm_judge"|"exact"|"json_match", "graderArg"?: string, "rubric"?: string, "expected"?: string}] (3-6 cases),
  "schedule"?: {"cron": "5-field cron", "input": string} (only if the description implies a recurring job)
}`,
          },
        ],
      },
    ],
    maxTokens: 8000,
    source: 'agents:draft',
  });
  const kind = data?.kind === 'researcher' ? 'researcher' : 'standard';
  const validGroups = new Set<string>(TOOL_CATALOG.map((t) => t.id));
  const cfg: Partial<AgentConfig> = {
    system: String(data?.system ?? '').trim() || undefined,
    tools: Array.isArray(data?.tools) ? data.tools.filter((t: string) => validGroups.has(t)) : undefined,
    model: typeof data?.model === 'string' && data.model.includes(':') ? data.model : undefined,
    maxSteps: Number(data?.maxSteps) || undefined,
    budgetUsd: Number(data?.budgetUsd) || undefined,
    memory: typeof data?.memory === 'boolean' ? data.memory : undefined,
    outputFormat: data?.outputFormat === 'json' ? 'json' : 'text',
  };
  for (const k of Object.keys(cfg) as (keyof AgentConfig)[]) if (cfg[k] === undefined) delete cfg[k];
  if (kind === 'researcher') cfg.researcher = { ...(normalizeConfig({}, 'researcher').researcher!), goal: data?.researcherGoal ? String(data.researcherGoal) : undefined };

  let schedule: { cron: string; input: string } | undefined;
  if (data?.schedule?.cron) {
    try {
      parseCron(String(data.schedule.cron));
      schedule = { cron: String(data.schedule.cron), input: String(data.schedule.input ?? '') };
    } catch {
      /* ignore invalid cron suggestions */
    }
  }
  const agent = createAgentFromTemplate({ name: String(data?.name ?? 'New agent'), description: data?.description ? String(data.description) : prompt.slice(0, 200), kind, config: cfg, schedule });

  if (Array.isArray(data?.evalCases) && data.evalCases.length) {
    const suite = createSuite(`${agent.name} — starter evals`, `Generated with the agent from: ${truncate(prompt, 200, '…')}`, data.evalCases);
    if (kind === 'researcher') {
      const { saveAgent } = await import('./store.js');
      saveAgent(agent.id, { config: { researcher: { ...agent.config.researcher!, evalSuiteId: suite.id } }, note: 'Linked starter eval suite' });
    }
  }
  return getAgent(agent.id);
}

/**
 * Ask a model to critique an agent's config against its recent runs and propose a better one.
 * Returns the proposal; the user accepts or rejects it in the UI.
 */
export async function improveAgent(aid: string, model?: string) {
  const agent = getAgent(aid);
  const runs = listRuns('agent', aid, 8).map((r: any) => getRun(r.id));
  const evidence = runs
    .map((r: any) => `- [${r.status}] input: ${truncate(String(r.input?.input ?? ''), 200, '…')}\n  output: ${truncate(String(r.output?.output ?? r.error ?? ''), 500, '…')}`)
    .join('\n');
  const evalRows = all<any>("SELECT score, target FROM eval_runs WHERE target LIKE ? AND status = 'done' ORDER BY created_at DESC LIMIT 5", `%${aid}%`);
  const { data } = await completeJson<any>({
    model: resolveModel(model ?? 'default'),
    system: `You are an expert agent designer reviewing an existing agent. Critique it honestly, then propose a concrete improved configuration. Only change what you can justify from the evidence or clear best practice.\n\n${PROMPT_GUIDE}`,
    messages: [
      {
        role: 'user',
        parts: [
          {
            type: 'text',
            text: `AGENT: ${agent.name} — ${agent.description ?? ''}\nCURRENT CONFIG:\n${JSON.stringify({ ...agent.config, researcher: undefined }, null, 2)}\n\nRECENT RUNS:\n${evidence || '(none yet)'}\n\nRECENT EVAL SCORES: ${evalRows.map((e) => e.score?.toFixed(2)).join(', ') || '(none)'}\n\nAVAILABLE TOOL GROUPS: ${TOOL_CATALOG.map((t) => t.id).join(', ')}\n\nReturn JSON: {"critique": "markdown, 3-8 bullets", "changes": {"system"?: string, "tools"?: string[], "model"?: string, "maxSteps"?: number, "budgetUsd"?: number, "memory"?: boolean, "outputFormat"?: "text"|"json"}, "rationale": "one paragraph"}`,
          },
        ],
      },
    ],
    maxTokens: 8000,
    source: `agent:${aid}:improve`,
  });
  const changes = data?.changes && typeof data.changes === 'object' ? data.changes : {};
  const proposed = normalizeConfig({ ...agent.config, ...changes }, agent.kind);
  return { critique: String(data?.critique ?? ''), rationale: String(data?.rationale ?? ''), current: agent.config, proposed };
}

/** Gallery/marketplace install: the agent, its schedule (disabled) and its starter eval suite. */
export async function installTemplate(tpl: import('./store.js').AgentTemplate): Promise<AgentRow> {
  const agent = createAgentFromTemplate(tpl);
  if (Array.isArray(tpl.evalCases) && tpl.evalCases.length) {
    const suite = createSuite(`${agent.name} — starter evals`, `Starter cases from the "${tpl.name}" template.`, tpl.evalCases);
    if (agent.kind === 'researcher') {
      const { saveAgent } = await import('./store.js');
      saveAgent(agent.id, { config: { researcher: { ...agent.config.researcher!, evalSuiteId: suite.id } }, note: 'Linked starter eval suite' });
    }
  }
  return getAgent(agent.id);
}
