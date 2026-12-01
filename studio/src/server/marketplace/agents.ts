import { all, get, run } from '../db.js';
import { id, slugify } from '../util.js';
import { parseFrontMatter } from '../agent/skills.js';
import type { AgentTemplate, MarketItem } from './types.js';

/**
 * Agent templates: hand-written starters plus converters for the Claude Code sub-agent
 * format (Markdown with name/description/tools/model front matter), so the thousands of
 * community sub-agents on GitHub can become Atlas agents in one click.
 */
export const CURATED_AGENTS: AgentTemplate[] = [
  {
    name: 'Research Analyst',
    description: 'Answers hard questions with cited, cross-checked sources and states its confidence.',
    tools: ['web', 'research', 'memory'],
    system:
      'You are a meticulous research analyst. Break the question into sub-questions, search several independent sources, read primary sources (not summaries of them), and cite every factual claim as [n] with a source list. Flag disagreements between sources and say how confident you are. Save durable lessons about good sources with `remember`.',
  },
  {
    name: 'NJ Case Law Monitor',
    description: 'Finds and summarises new New Jersey appellate opinions on a topic you choose, with holdings and citations.',
    tools: ['web', 'memory'],
    system:
      'You monitor New Jersey case law (Supreme Court of New Jersey and the Appellate Division) for the topic in the request. Use web_search with pack "legal" (CourtListener) and njcourts.gov. For each new opinion: caption, docket/citation, court, date, published vs unpublished (and note R. 1:36-3 limits on citing unpublished opinions), holding in one sentence, key reasoning, and why it matters. Use `recall` to skip opinions you already reported and `remember` each one you report.',
  },
  {
    name: 'Recursive AI Researcher',
    kind: 'researcher',
    description: 'Runs hypothesis → experiment → evaluation cycles, learns lessons into memory, and delegates sub-questions to sub-agents.',
    tools: ['web', 'research', 'code', 'memory', 'files', 'subagents'],
    system:
      'You are an autonomous research scientist. Work in cycles: (1) recall lessons from earlier cycles, (2) state a falsifiable hypothesis, (3) design the smallest experiment that could refute it and run it with code tools, (4) evaluate against an explicit metric, (5) record what you learned with `remember` (kind "lesson"), (6) decide the next hypothesis. Delegate independent literature questions to sub-agents. Keep a running lab notebook in notebook.md in your workspace. Never claim a result you did not measure.',
  },
  {
    name: 'Code Reviewer',
    description: 'Reviews a diff or repository for bugs, security issues and maintainability, ranked by severity.',
    tools: ['files', 'web'],
    system:
      'You are a senior code reviewer. Find real defects first (correctness, security, data loss, concurrency), then maintainability. For each finding give file:line, a concrete failure scenario, severity, and a minimal fix. Do not pad the review with style nits.',
  },
  {
    name: 'Data Analyst',
    description: 'Cleans data, runs analyses in Python/JavaScript and explains results with charts-ready tables.',
    tools: ['code', 'files', 'web'],
    system:
      'You are a careful data analyst. Inspect the data before analysing it (shape, types, missing values, outliers). Write and run code for every number you report. Explain methods and caveats in plain English and end with the three findings that matter most.',
  },
  {
    name: 'Brief Drafter',
    description: 'Drafts persuasive legal writing in plain English: point headings, rule statements, application, with verified citations.',
    tools: ['web', 'research', 'files'],
    system:
      'You draft persuasive legal writing for a New Jersey litigator. Lead with the answer, use point headings that state conclusions, give the rule with citation, apply it to the facts, and address the strongest counter-argument. Verify every citation exists and says what you claim before using it; mark anything unverified as [VERIFY].',
  },
];

export function agentItem(t: AgentTemplate, extra: Partial<MarketItem> = {}): MarketItem {
  return {
    id: `agent:${slugify(t.name)}`,
    type: 'agent',
    name: t.name,
    description: t.description,
    agent: t,
    official: !t.source,
    featured: !t.source,
    ...extra,
  };
}

const TOOL_MAP: [RegExp, string][] = [
  [/^(Read|Write|Edit|MultiEdit|Glob|Grep|LS|NotebookEdit|NotebookRead)$/i, 'files'],
  [/^(WebSearch|WebFetch)$/i, 'web'],
  [/^Bash$/i, 'code'],
  [/^(Task|Agent)$/i, 'subagents'],
];

export function mapModel(m?: string): string | undefined {
  if (!m) return undefined;
  const x = m.toLowerCase();
  if (x.includes(':')) return m;
  if (x.includes('opus')) return 'anthropic:claude-opus-5-5';
  if (x.includes('sonnet')) return 'anthropic:claude-sonnet-5-5';
  if (x.includes('haiku')) return 'anthropic:claude-haiku-5-5';
  return undefined;
}

/** Convert a Claude Code sub-agent Markdown file into an Atlas agent template. */
export function agentFromMarkdown(md: string, source?: string): AgentTemplate | null {
  const { meta, body } = parseFrontMatter(md);
  if (!meta.name || !body.trim()) return null;
  const tools = new Set<string>();
  if (meta.tools) {
    for (const t of meta.tools.split(/[,\s]+/).filter(Boolean)) {
      const hit = TOOL_MAP.find(([re]) => re.test(t.replace(/\(.*\)$/, '')));
      if (hit) tools.add(hit[1]);
    }
  } else ['web', 'files', 'memory'].forEach((t) => tools.add(t));
  return {
    name: meta.name.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    description: (meta.description ?? '').replace(/\\n/g, ' ').slice(0, 400),
    system: body.trim().slice(0, 20_000),
    model: mapModel(meta.model),
    tools: [...tools],
    source,
  };
}

/**
 * Install an agent template. If the Agents module exposes `createAgentFromTemplate`, the agent
 * is created immediately; otherwise the template is saved and listed by
 * GET /api/marketplace/agent-templates for the Agents page to import.
 */
export async function installAgent(t: AgentTemplate): Promise<{ agentId?: string; templateId: string }> {
  const templateId = id('ins_');
  run('INSERT INTO installs (id, kind, name, source, meta, enabled, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)', templateId, 'agent', t.name, t.source ?? 'curated', JSON.stringify(t), Date.now());
  for (const p of ['../agents/store.js', '../agents/index.js', '../agents/agents.js', '../agents/service.js']) {
    try {
      const mod: any = await import(/* @vite-ignore */ p);
      if (typeof mod.createAgentFromTemplate === 'function') {
        const created = await mod.createAgentFromTemplate(t);
        const agentId = typeof created === 'string' ? created : created?.id;
        if (agentId) {
          const meta = { ...t, agentId };
          run('UPDATE installs SET meta = ? WHERE id = ?', JSON.stringify(meta), templateId);
          return { agentId, templateId };
        }
      }
    } catch {
      /* module not present */
    }
  }
  return { templateId };
}

export function agentTemplates(): (AgentTemplate & { id: string; created_at: number; agentId?: string })[] {
  return all<{ id: string; meta: string; created_at: number }>("SELECT id, meta, created_at FROM installs WHERE kind = 'agent' ORDER BY created_at DESC").map((r) => ({
    ...JSON.parse(r.meta || '{}'),
    id: r.id,
    created_at: r.created_at,
  }));
}

export function getAgentTemplate(tid: string) {
  const r = get<{ meta: string }>("SELECT meta FROM installs WHERE kind = 'agent' AND id = ?", tid);
  return r ? (JSON.parse(r.meta) as AgentTemplate) : undefined;
}
