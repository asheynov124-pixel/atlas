import { stream as llmStream, type Effort, type Msg, type Part, type ToolDef, type Usage, LlmError, chosenModel, isLimit, switchNote } from '../llm/index.js';
import { truncate } from '../util.js';

/**
 * The one agent loop every feature shares — builder, research helpers, user-built agents,
 * sub-agents, lab runs. Provider-agnostic: it works the same on Claude, GPT, Grok, Gemini
 * or Hermes.
 *
 * Guardrails that matter for an always-on box running autonomous agents:
 *  - a shared Budget (dollars + steps) that sub-agents draw from, so recursion can't run away
 *  - cancellation via AbortSignal everywhere
 *  - every tool input validated against its schema before it runs (model output is untrusted)
 *  - truncated tool calls (max_tokens) are answered with an error instead of executed
 *  - old tool output is elided when the transcript grows huge
 */
export interface ToolOutput {
  content: string;
  isError?: boolean;
  /** Small structured payload for the UI (e.g. a file diff, search results). */
  display?: any;
}

export interface Budget {
  maxUsd: number; // 0 = unlimited
  spentUsd: number;
  maxSteps: number;
  steps: number;
}

export function newBudget(maxUsd = 0, maxSteps = 60): Budget {
  return { maxUsd, spentUsd: 0, maxSteps, steps: 0 };
}

export interface ToolContext {
  signal: AbortSignal;
  emit: (ev: AgentEvent) => void;
  budget: Budget;
  model: string;
  depth: number;
  /** Free-form bag tools can use (workspace root, agent id, project id…). */
  env: Record<string, any>;
}

export interface Tool {
  def: ToolDef;
  readOnly?: boolean;
  run(input: any, ctx: ToolContext): Promise<string | ToolOutput>;
}

export type AgentEvent =
  | { type: 'step'; n: number; channel?: string }
  | { type: 'text'; delta: string; channel?: string }
  | { type: 'reasoning'; delta: string; channel?: string }
  | { type: 'tool_call'; id: string; name: string; input: any; channel?: string }
  | { type: 'tool_result'; id: string; name: string; output: string; isError?: boolean; display?: any; ms: number; channel?: string }
  | { type: 'usage'; usage: Usage; model: string; channel?: string }
  | { type: 'notice'; message: string; channel?: string }
  | { type: 'subagent'; phase: 'start' | 'end'; channel: string; task: string; result?: string };

export interface AgentOptions {
  model: string;
  system: string;
  messages: Msg[];
  tools: Tool[];
  budget?: Budget;
  maxTokens?: number;
  effort?: Effort;
  signal: AbortSignal;
  onEvent?: (ev: AgentEvent) => void;
  depth?: number;
  env?: Record<string, any>;
  source?: string;
  /** A tool call while it is still being written: the arguments so far are cut-off JSON. Only for showing. */
  onDraft?: (d: { id: string; name: string; delta: string }) => void;
  /** See ChatRequest.showThinking. */
  showThinking?: boolean;
  /** See ChatRequest.exact. */
  exact?: 'company' | 'model';
  /** Label applied to every event (used to separate sub-agent streams in the UI). */
  channel?: string;
}

export interface AgentResult {
  /** Full transcript including the input messages. */
  messages: Msg[];
  /** Text of the final assistant turn. */
  text: string;
  steps: number;
  usage: { inputTokens: number; outputTokens: number; costUsd: number };
  stop: 'end' | 'budget' | 'steps' | 'refusal' | 'cancelled' | 'error';
  error?: string;
  /** The original error behind `error`, so callers can tell a spending limit from a failure. */
  cause?: unknown;
}

/** Lightweight JSON-schema check: required keys and primitive types at the top level. */
export function validateInput(schema: ToolDef['schema'], input: any): string | null {
  if (input == null || typeof input !== 'object' || Array.isArray(input)) return 'Input must be a JSON object.';
  if ('__invalid_json' in input) return `Arguments were not valid JSON: ${String(input.__invalid_json).slice(0, 200)}`;
  for (const k of schema.required ?? []) {
    if (input[k] === undefined || input[k] === null) return `Missing required field "${k}".`;
  }
  for (const [k, spec] of Object.entries<any>(schema.properties ?? {})) {
    const v = input[k];
    if (v === undefined || v === null || !spec?.type) continue;
    const t = spec.type;
    const ok =
      (t === 'string' && typeof v === 'string') ||
      ((t === 'number' || t === 'integer') && typeof v === 'number') ||
      (t === 'boolean' && typeof v === 'boolean') ||
      (t === 'array' && Array.isArray(v)) ||
      (t === 'object' && typeof v === 'object' && !Array.isArray(v)) ||
      Array.isArray(t);
    if (!ok) return `Field "${k}" should be ${t}, got ${Array.isArray(v) ? 'array' : typeof v}.`;
    if (spec.enum && !spec.enum.includes(v)) return `Field "${k}" must be one of ${spec.enum.join(', ')}.`;
  }
  return null;
}

const MAX_TOOL_OUTPUT = 30_000;
const ELIDE_AFTER_CHARS = 700_000;

function elideOldToolOutput(messages: Msg[]) {
  let total = 0;
  for (const m of messages) for (const p of m.parts) if (p.type === 'tool_result' || p.type === 'text') total += (p as any).content?.length ?? (p as any).text?.length ?? 0;
  if (total < ELIDE_AFTER_CHARS) return;
  // Elide from the oldest, keeping the most recent 10 messages intact.
  for (let i = 0; i < messages.length - 10 && total > ELIDE_AFTER_CHARS * 0.6; i++) {
    for (const p of messages[i].parts) {
      if (p.type === 'tool_result' && p.content.length > 500) {
        total -= p.content.length - 120;
        p.content = `${p.content.slice(0, 100)}… [older output elided to save context]`;
      }
    }
  }
}

export async function runAgent(opts: AgentOptions): Promise<AgentResult> {
  const budget = opts.budget ?? newBudget();
  const messages = [...opts.messages];
  const toolMap = new Map(opts.tools.map((t) => [t.def.name, t]));
  const emit = (ev: AgentEvent) => opts.onEvent?.(opts.channel ? ({ ...ev, channel: opts.channel } as AgentEvent) : ev);
  const usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  let finalText = '';
  let steps = 0;
  let maxTokens = opts.maxTokens ?? 32000;

  const ctx: ToolContext = {
    signal: opts.signal,
    emit,
    budget,
    model: opts.model,
    depth: opts.depth ?? 0,
    env: opts.env ?? {},
  };

  const done = (stop: AgentResult['stop'], error?: string, cause?: unknown): AgentResult => ({ messages, text: finalText, steps, usage, stop, error, cause });
  let toldAboutSwitch = false;

  for (;;) {
    if (opts.signal.aborted) return done('cancelled');
    if (budget.maxUsd > 0 && budget.spentUsd >= budget.maxUsd) {
      emit({ type: 'notice', message: `Stopped: budget of $${budget.maxUsd.toFixed(2)} reached.` });
      return done('budget');
    }
    if (budget.steps >= budget.maxSteps) {
      emit({ type: 'notice', message: `Stopped after ${budget.maxSteps} steps.` });
      return done('steps');
    }
    steps++;
    budget.steps++;
    emit({ type: 'step', n: steps });
    elideOldToolOutput(messages);

    let assistant: Msg | null = null;
    let stop = 'end';
    let refusal: string | undefined;
    const drafts = new Map<string, string>();
    try {
      for await (const ev of llmStream({
        model: opts.model,
        system: opts.system,
        messages,
        tools: opts.tools.map((t) => t.def),
        maxTokens,
        effort: opts.effort,
        signal: opts.signal,
        source: opts.source,
        exact: opts.exact,
        showThinking: opts.showThinking,
      })) {
        if (ev.type === 'text') emit({ type: 'text', delta: ev.delta });
        else if (ev.type === 'reasoning') emit({ type: 'reasoning', delta: ev.delta });
        else if (ev.type === 'tool_call_start') drafts.set(ev.id, ev.name);
        else if (ev.type === 'tool_call_delta') opts.onDraft?.({ id: ev.id, name: drafts.get(ev.id) ?? '', delta: ev.delta });
        else if (ev.type === 'done') {
          assistant = ev.message;
          stop = ev.stop;
          refusal = ev.refusal;
          const cost = ev.usage.costUsd ?? 0;
          usage.inputTokens += ev.usage.inputTokens;
          usage.outputTokens += ev.usage.outputTokens;
          usage.costUsd += cost;
          budget.spentUsd += cost;
          emit({ type: 'usage', usage: ev.usage, model: ev.model });
          const note = !toldAboutSwitch && ev.ref ? switchNote(chosenModel(opts.model), ev.ref) : null;
          if (note) {
            toldAboutSwitch = true;
            emit({ type: 'notice', message: note });
          }
        }
      }
    } catch (err) {
      if (opts.signal.aborted) return done('cancelled');
      const msg = err instanceof LlmError ? err.message : (err as Error).message;
      emit({ type: 'notice', message: isLimit(err) ? msg : `Model error: ${msg}` });
      return done('error', msg, err);
    }
    if (!assistant) return done('error', 'No response from model');
    messages.push(assistant);

    const text = assistant.parts.filter((p) => p.type === 'text').map((p: any) => p.text).join('');
    if (text.trim()) finalText = text;

    if (stop === 'refusal') {
      emit({ type: 'notice', message: refusal ?? 'The model declined to continue.' });
      return done('refusal', refusal);
    }

    const calls = assistant.parts.filter((p): p is Extract<Part, { type: 'tool_call' }> => p.type === 'tool_call');
    if (!calls.length) {
      if (stop === 'max_tokens') emit({ type: 'notice', message: 'The reply hit the length limit and may be cut off.' });
      return done('end');
    }

    const results: Part[] = [];
    if (stop === 'max_tokens') {
      // A tool input cut off mid-way can still look valid. Never run it.
      maxTokens = Math.min(maxTokens * 2, 128_000);
      for (const c of calls)
        results.push({
          type: 'tool_result',
          id: c.id,
          name: c.name,
          isError: true,
          content: 'Your reply hit the output length limit and this tool call was truncated, so it was not run. Split large content into several smaller calls.',
        });
      messages.push({ role: 'user', parts: results });
      continue;
    }

    // Read-only tools run in parallel; anything that writes runs in order.
    const runOne = async (c: Extract<Part, { type: 'tool_call' }>): Promise<Part> => {
      const tool = toolMap.get(c.name);
      emit({ type: 'tool_call', id: c.id, name: c.name, input: c.input });
      const t0 = Date.now();
      let out: ToolOutput;
      if (!tool) out = { content: `Unknown tool "${c.name}". Available: ${[...toolMap.keys()].join(', ')}`, isError: true };
      else {
        const invalid = validateInput(tool.def.schema, c.input);
        if (invalid) out = { content: `Invalid input for ${c.name}: ${invalid}`, isError: true };
        else {
          try {
            const r = await tool.run(c.input, ctx);
            out = typeof r === 'string' ? { content: r } : r;
          } catch (e) {
            out = { content: `Error: ${(e as Error).message}`, isError: true };
          }
        }
      }
      const content = truncate(out.content ?? '', MAX_TOOL_OUTPUT);
      emit({
        type: 'tool_result',
        id: c.id,
        name: c.name,
        output: truncate(content, 4000),
        isError: out.isError,
        display: out.display,
        ms: Date.now() - t0,
      });
      return { type: 'tool_result', id: c.id, name: c.name, content, isError: out.isError };
    };

    const allReadOnly = calls.every((c) => toolMap.get(c.name)?.readOnly);
    if (allReadOnly) results.push(...(await Promise.all(calls.map(runOne))));
    else for (const c of calls) results.push(await runOne(c));

    // All results go back in a single user message (keeps parallel tool use working).
    messages.push({ role: 'user', parts: results });
  }
}
