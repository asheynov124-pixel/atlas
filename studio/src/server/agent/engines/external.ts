import type { AgentEvent } from '../loop.js';
import { getSecret } from '../../secrets.js';
import { cleanEnv } from '../tools/shell.js';

/**
 * External coding engines. Instead of Atlas's own loop, a build turn can be handed to:
 *   - Claude Code (via the Claude Agent SDK) — Anthropic's full coding harness
 *   - Codex (via the Codex SDK) — OpenAI's coding agent
 * Both run inside the project's workspace folder on this machine. Their events are mapped
 * onto Atlas's AgentEvent stream so the UI shows them the same way.
 *
 * Both packages are optional dependencies; if missing, the engine reports itself unavailable.
 */
export interface EngineRun {
  root: string;
  prompt: string;
  model?: string;
  plan?: boolean;
  signal: AbortSignal;
  onEvent: (ev: AgentEvent) => void;
  /** Resume an earlier engine session so the engine keeps its own context. */
  sessionId?: string;
  appendSystem?: string;
}
export interface EngineResult {
  text: string;
  costUsd: number;
  sessionId?: string;
  error?: string;
}

const DENY = /\b(rm\s+-rf\s+[/~]|sudo\b|mkfs|shutdown|reboot|curl[^|]*\|\s*(ba)?sh)/;

export async function engineAvailability() {
  const out: Record<string, { available: boolean; reason?: string }> = {};
  try {
    await import('@anthropic-ai/claude-agent-sdk');
    out['claude-code'] = getSecret('anthropic') ? { available: true } : { available: false, reason: 'Needs an Anthropic API key' };
  } catch {
    out['claude-code'] = { available: false, reason: 'npm install @anthropic-ai/claude-agent-sdk' };
  }
  try {
    await import('@openai/codex-sdk');
    out.codex = getSecret('openai') ? { available: true } : { available: false, reason: 'Needs an OpenAI API key' };
  } catch {
    out.codex = { available: false, reason: 'npm install @openai/codex-sdk' };
  }
  return out;
}

export async function runClaudeCode(r: EngineRun): Promise<EngineResult> {
  const { query } = await import('@anthropic-ai/claude-agent-sdk');
  const abortController = new AbortController();
  r.signal.addEventListener('abort', () => abortController.abort(), { once: true });
  const env = cleanEnv({ ANTHROPIC_API_KEY: getSecret('anthropic') ?? '' }) as Record<string, string>;
  let text = '';
  let cost = 0;
  let sessionId = r.sessionId;
  let error: string | undefined;
  const q = query({
    prompt: r.prompt,
    options: {
      cwd: r.root,
      model: r.model,
      env,
      abortController,
      resume: r.sessionId,
      permissionMode: r.plan ? 'plan' : 'acceptEdits',
      systemPrompt: { type: 'preset', preset: 'claude_code', append: r.appendSystem },
      settingSources: [],
      maxTurns: 80,
      // Auto-approve inside the workspace; refuse obviously destructive shell commands.
      canUseTool: async (toolName: string, input: Record<string, unknown>) => {
        if (toolName === 'Bash' && DENY.test(String(input.command ?? ''))) {
          return { behavior: 'deny', message: 'Command blocked by Atlas policy.' };
        }
        return { behavior: 'allow', updatedInput: input };
      },
    } as any,
  });
  for await (const m of q as AsyncIterable<any>) {
    if (m.type === 'system' && m.subtype === 'init') sessionId = m.session_id;
    if (m.type === 'assistant') {
      for (const b of m.message?.content ?? []) {
        if (b.type === 'text') {
          r.onEvent({ type: 'text', delta: b.text + '\n' });
          text = b.text;
        } else if (b.type === 'thinking' && b.thinking) r.onEvent({ type: 'reasoning', delta: b.thinking });
        else if (b.type === 'tool_use') r.onEvent({ type: 'tool_call', id: b.id, name: b.name, input: b.input });
      }
    } else if (m.type === 'user') {
      const content = Array.isArray(m.message?.content) ? m.message.content : [];
      for (const b of content) {
        if (b.type === 'tool_result') {
          const out = typeof b.content === 'string' ? b.content : (b.content ?? []).map((c: any) => c.text ?? '').join('');
          r.onEvent({ type: 'tool_result', id: b.tool_use_id, name: '', output: String(out).slice(0, 4000), isError: !!b.is_error, ms: 0 });
        }
      }
    } else if (m.type === 'result') {
      cost = m.total_cost_usd ?? 0;
      if (m.subtype === 'success') text = m.result ?? text;
      else error = m.subtype;
    }
  }
  return { text, costUsd: cost, sessionId, error };
}

export async function runCodex(r: EngineRun): Promise<EngineResult> {
  const { Codex } = await import('@openai/codex-sdk');
  const codex = new Codex({ apiKey: getSecret('openai'), env: cleanEnv() as Record<string, string> });
  const opts = {
    model: r.model,
    workingDirectory: r.root,
    skipGitRepoCheck: true,
    sandboxMode: r.plan ? 'read-only' : 'workspace-write',
    approvalPolicy: 'never',
    networkAccessEnabled: true,
  } as const;
  const thread = r.sessionId ? codex.resumeThread(r.sessionId, opts as any) : codex.startThread(opts as any);
  const prompt = (r.appendSystem ? `${r.appendSystem}\n\n` : '') + (r.plan ? `PLAN ONLY — do not modify files. Produce a step-by-step implementation plan.\n\n${r.prompt}` : r.prompt);
  const { events } = await thread.runStreamed(prompt, { signal: r.signal });
  let text = '';
  let tokensIn = 0;
  let tokensOut = 0;
  let error: string | undefined;
  for await (const ev of events as AsyncIterable<any>) {
    if (ev.type === 'item.started' || ev.type === 'item.completed') {
      const it = ev.item;
      if (it.type === 'agent_message' && ev.type === 'item.completed') {
        text = it.text;
        r.onEvent({ type: 'text', delta: it.text + '\n' });
      } else if (it.type === 'reasoning' && ev.type === 'item.completed') r.onEvent({ type: 'reasoning', delta: it.text });
      else if (it.type === 'command_execution') {
        if (ev.type === 'item.started') r.onEvent({ type: 'tool_call', id: it.id, name: 'run_command', input: { command: it.command } });
        else r.onEvent({ type: 'tool_result', id: it.id, name: 'run_command', output: (it.aggregated_output ?? '').slice(0, 4000), isError: it.exit_code !== 0, ms: 0 });
      } else if (it.type === 'file_change' && ev.type === 'item.completed') {
        r.onEvent({ type: 'tool_call', id: it.id, name: 'apply_patch', input: { changes: it.changes } });
        r.onEvent({ type: 'tool_result', id: it.id, name: 'apply_patch', output: it.changes.map((c: any) => `${c.kind} ${c.path}`).join('\n'), ms: 0 });
      } else if (it.type === 'web_search' && ev.type === 'item.started') r.onEvent({ type: 'tool_call', id: it.id, name: 'web_search', input: { query: it.query } });
      else if (it.type === 'error') r.onEvent({ type: 'notice', message: it.message });
    } else if (ev.type === 'turn.completed') {
      tokensIn += ev.usage?.input_tokens ?? 0;
      tokensOut += ev.usage?.output_tokens ?? 0;
    } else if (ev.type === 'turn.failed') error = ev.error?.message;
    else if (ev.type === 'error') error = ev.message;
  }
  // Codex reports tokens, not dollars: estimate with the Codex list price.
  const costUsd = (tokensIn * 1.25 + tokensOut * 10) / 1e6;
  return { text, costUsd, sessionId: thread.id ?? r.sessionId, error };
}
