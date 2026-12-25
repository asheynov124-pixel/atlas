import OpenAI from 'openai';
import type { AdapterContext, ChatRequest, ModelInfo, Msg, Opened, Part, ProviderAdapter, StreamEvent, StopReason, ToolDef } from './types.js';
import { LlmError } from './types.js';
import { openaiError } from './openai-error.js';

/**
 * Chat Completions adapter for every OpenAI-compatible endpoint: Grok (xAI), Gemini (Google's
 * compat layer), Hermes (Nous Portal, OpenRouter, local Ollama) and custom servers.
 *
 * Two compatibility details matter in practice:
 *  1. Gemini attaches `extra_content.google.thought_signature` to tool calls and rejects the
 *     next turn if it is not echoed back. We keep any non-standard tool-call fields in `meta`
 *     and spread them back verbatim.
 *  2. Hermes is trained to emit `<tool_call>{"name":…,"arguments":…}</tool_call>` in plain
 *     text. Some hosts don't translate that into native tool calls, and some reject the
 *     `tools` parameter outright. We parse the tags, and if the host refuses `tools` we
 *     retry with the tool schemas in the system prompt using Hermes' native format.
 */
const clients = new Map<string, OpenAI>();
function client(ctx: AdapterContext) {
  const k = `${ctx.apiKey}|${ctx.baseURL}`;
  let c = clients.get(k);
  if (!c) {
    c = new OpenAI({
      apiKey: ctx.apiKey || 'not-needed',
      baseURL: ctx.baseURL,
      maxRetries: 3,
      defaultHeaders: ctx.headers,
      fetch: unwrapErrors,
    });
    clients.set(k, c);
  }
  return c;
}

/** Google wraps its errors in a one-item list, which the SDK reports as "no body". Take the item out. */
async function unwrapErrors(url: any, init?: any): Promise<Response> {
  const res = await fetch(url, init);
  if (res.ok) return res;
  const text = await res.text();
  let body = text;
  try {
    const j = JSON.parse(text);
    if (Array.isArray(j) && j[0]?.error) body = JSON.stringify(j[0]);
  } catch {
    /* not JSON: pass it on as it came */
  }
  const headers = new Headers(res.headers);
  for (const h of ['content-length', 'content-encoding']) headers.delete(h);
  return new Response(body, { status: res.status, statusText: res.statusText, headers });
}

const STD_TC_KEYS = new Set(['id', 'type', 'function', 'index']);

function toMessages(req: ChatRequest, inlineTools: boolean): any[] {
  const out: any[] = [];
  let system = req.system ?? '';
  if (inlineTools && req.tools?.length) system += '\n\n' + hermesToolPrompt(req.tools);
  if (req.json) system += '\n\nRespond with a single JSON value only — no prose, no code fences.';
  if (system.trim()) out.push({ role: 'system', content: system });
  for (const m of req.messages) {
    if (m.role === 'assistant') {
      const text = m.parts.filter((p) => p.type === 'text').map((p: any) => p.text).join('');
      const calls = m.parts.filter((p) => p.type === 'tool_call') as Extract<Part, { type: 'tool_call' }>[];
      if (inlineTools) {
        const tags = calls.map((c) => `<tool_call>\n${JSON.stringify({ name: c.name, arguments: c.input })}\n</tool_call>`).join('\n');
        out.push({ role: 'assistant', content: [text, tags].filter(Boolean).join('\n') || '(empty)' });
      } else {
        out.push({
          role: 'assistant',
          content: text || null,
          tool_calls: calls.length
            ? calls.map((c) => ({
                ...(c.meta ?? {}),
                id: c.id,
                type: 'function',
                function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) },
              }))
            : undefined,
        });
      }
    } else {
      const results = m.parts.filter((p) => p.type === 'tool_result') as Extract<Part, { type: 'tool_result' }>[];
      if (inlineTools && results.length) {
        out.push({
          role: 'user',
          content: results.map((r) => `<tool_response>\n${JSON.stringify({ name: r.name, content: r.content })}\n</tool_response>`).join('\n'),
        });
      } else {
        for (const r of results) out.push({ role: 'tool', tool_call_id: r.id, content: r.content || '(empty)' });
      }
      const content: any[] = [];
      for (const p of m.parts) {
        if (p.type === 'text' && p.text) content.push({ type: 'text', text: p.text });
        if (p.type === 'image') content.push({ type: 'image_url', image_url: { url: `data:${p.mediaType};base64,${p.data}` } });
      }
      if (content.length) {
        const onlyText = content.every((c) => c.type === 'text');
        out.push({ role: 'user', content: onlyText ? content.map((c) => c.text).join('\n') : content });
      }
    }
  }
  return out;
}

function hermesToolPrompt(tools: ToolDef[]) {
  const sigs = tools.map((t) => JSON.stringify({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } }));
  return [
    'You are a function calling AI model. You are provided with function signatures within <tools></tools> XML tags.',
    'You may call one or more functions to assist with the user query. Don\'t make assumptions about what values to plug into functions.',
    `<tools>\n${sigs.join('\n')}\n</tools>`,
    'For each function call return a JSON object with function name and arguments within <tool_call></tool_call> XML tags:',
    '<tool_call>\n{"name": <function-name>, "arguments": <args-dict>}\n</tool_call>',
  ].join('\n');
}

/** Pull Hermes-style `<tool_call>` blocks out of plain text. */
export function parseTextToolCalls(text: string): { calls: { name: string; input: any }[]; rest: string } {
  const calls: { name: string; input: any }[] = [];
  const rest = text.replace(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g, (_m, body) => {
    try {
      const j = JSON.parse(body);
      if (j?.name) calls.push({ name: j.name, input: j.arguments ?? j.parameters ?? {} });
    } catch {
      /* leave malformed text in place */
      return _m;
    }
    return '';
  });
  return { calls, rest: rest.trim() };
}

function isToolsUnsupported(err: unknown) {
  if (!(err instanceof OpenAI.APIError)) return false;
  return err.status === 400 && /tool|function/i.test(err.message);
}

/** Google only sends Gemini's thinking when asked, and only these models take the request in this form. */
const canShowThinking = (model: string) => /^gemini-[3-9]/.test(model);
/** It was refused once, so it isn't asked again until Atlas restarts. */
let thinkingRefused = false;

function isThinkingRefused(err: unknown) {
  return err instanceof OpenAI.APIError && err.status === 400 && /thinking|include_thoughts|extra_body|reasoning_effort|unknown name/i.test(err.message) && !/signature/i.test(err.message);
}

/**
 * Takes Gemini's thinking out of its reply. Google marks a piece as a thought, wraps it in <thought> tags, or both,
 * and a tag can be split between two pieces.
 */
export function thoughtSplitter() {
  const [OPEN, CLOSE] = ['<thought>', '</thought>'];
  let inside = false;
  let answering = false;
  let held = '';
  return (content: string, marked: boolean, end = false): { thought: string; text: string } => {
    const out = { thought: '', text: '' };
    const put = (s: string) => {
      if (!s) return;
      if (inside || marked) out.thought += s;
      else {
        out.text += s;
        // Thinking comes first. After the answer has begun, the same letters are part of the answer.
        if (s.trim()) answering = true;
      }
    };
    let rest = held + content;
    held = '';
    while (rest) {
      if (answering && !inside && !marked) {
        put(rest);
        break;
      }
      const tag = inside ? CLOSE : marked && !rest.includes(OPEN) ? CLOSE : OPEN;
      const at = rest.indexOf(tag);
      if (at >= 0 && (inside || marked || !rest.slice(0, at).trim())) {
        put(rest.slice(0, at));
        inside = tag === OPEN;
        rest = rest.slice(at + tag.length);
        continue;
      }
      // Keep back what may be the start of a tag.
      let n = end ? 0 : Math.min(tag.length - 1, rest.length);
      while (n && !tag.startsWith(rest.slice(-n))) n--;
      put(rest.slice(0, rest.length - n));
      held = n ? rest.slice(-n) : '';
      break;
    }
    return out;
  };
}

async function* runOnce(req: ChatRequest, model: string, ctx: AdapterContext, inlineTools: boolean): AsyncGenerator<StreamEvent | Opened> {
  const params: any = {
    model,
    messages: toMessages(req, inlineTools),
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: req.maxTokens ?? 16000,
  };
  if (!inlineTools && req.tools?.length) {
    params.tools = req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } }));
  }
  if (ctx.providerId === 'xai' || ctx.providerId === 'google') {
    if (req.effort) params.reasoning_effort = req.effort === 'low' ? 'low' : 'high';
  }
  const split = ctx.providerId === 'google' && req.showThinking && !thinkingRefused && canShowThinking(model) ? thoughtSplitter() : null;
  if (split) {
    // Google doesn't take both ways of saying how hard to think.
    delete params.reasoning_effort;
    params.extra_body = { google: { thinking_config: { thinking_level: req.effort === 'low' ? 'low' : 'high', include_thoughts: true } } };
  }
  const stream: any = await client(ctx).chat.completions.create(params, { signal: req.signal });
  yield { type: 'open' };

  let text = '';
  let finish: string | null = null;
  let usage: any = null;
  const calls = new Map<number, { id: string; name: string; args: string; meta: any }>();
  let reasoning = '';
  for await (const chunk of stream) {
    if (chunk.usage) usage = chunk.usage;
    const ch = chunk.choices?.[0];
    if (!ch) continue;
    const d: any = ch.delta ?? {};
    if (typeof d.reasoning_content === 'string' && d.reasoning_content) {
      reasoning += d.reasoning_content;
      yield { type: 'reasoning', delta: d.reasoning_content };
    } else if (typeof d.reasoning === 'string' && d.reasoning) {
      reasoning += d.reasoning;
      yield { type: 'reasoning', delta: d.reasoning };
    }
    if (split && (d.content || ch.finish_reason)) {
      const piece = split(d.content ?? '', d.extra_content?.google?.thought === true, !!ch.finish_reason);
      if (piece.thought) {
        reasoning += piece.thought;
        yield { type: 'reasoning', delta: piece.thought };
      }
      d.content = piece.text;
    }
    if (d.content) {
      text += d.content;
      // Don't stream raw <tool_call> markup to the UI.
      if (!(inlineTools || text.includes('<tool_call>'))) yield { type: 'text', delta: d.content };
    }
    for (const tc of d.tool_calls ?? []) {
      const idx = tc.index ?? 0;
      let c = calls.get(idx);
      if (!c) {
        c = { id: tc.id ?? `call_${idx}_${Date.now().toString(36)}`, name: tc.function?.name ?? '', args: '', meta: {} };
        calls.set(idx, c);
        if (c.name) yield { type: 'tool_call_start', id: c.id, name: c.name };
      } else if (tc.function?.name && !c.name) {
        c.name = tc.function.name;
        yield { type: 'tool_call_start', id: c.id, name: c.name };
      }
      for (const [k, v] of Object.entries(tc)) if (!STD_TC_KEYS.has(k) && v != null) c.meta[k] = v;
      if (tc.function?.arguments) {
        c.args += tc.function.arguments;
        yield { type: 'tool_call_delta', id: c.id, delta: tc.function.arguments };
      }
    }
    if (ch.finish_reason) finish = ch.finish_reason;
  }

  const parts: Part[] = [];
  if (reasoning) parts.push({ type: 'reasoning', text: reasoning, provider: ctx.providerId, model });
  let outText = text;
  const toolParts: Part[] = [];
  for (const c of calls.values()) {
    let input: any = {};
    try {
      input = c.args ? JSON.parse(c.args) : {};
    } catch {
      input = { __invalid_json: c.args };
    }
    toolParts.push({ type: 'tool_call', id: c.id, name: c.name, input, meta: Object.keys(c.meta).length ? c.meta : undefined });
  }
  if (!toolParts.length && req.tools?.length && text.includes('<tool_call>')) {
    const parsed = parseTextToolCalls(text);
    outText = parsed.rest;
    parsed.calls.forEach((c, i) => toolParts.push({ type: 'tool_call', id: `call_${Date.now().toString(36)}_${i}`, name: c.name, input: c.input }));
    if (outText && (inlineTools || text.includes('<tool_call>'))) yield { type: 'text', delta: outText };
  } else if (inlineTools && text) {
    yield { type: 'text', delta: text };
  }
  if (outText) parts.push({ type: 'text', text: outText });
  parts.push(...toolParts);

  const stop: StopReason = toolParts.length ? 'tool_use' : finish === 'length' ? 'max_tokens' : finish === 'content_filter' ? 'refusal' : 'end';
  yield {
    type: 'done',
    message: { role: 'assistant', parts },
    stop,
    model,
    usage: {
      inputTokens: usage?.prompt_tokens ?? 0,
      // Grok and Gemini bill thinking as output but can leave it out of completion_tokens; the total always has it.
      outputTokens: Math.max(usage?.completion_tokens ?? 0, (usage?.total_tokens ?? 0) - (usage?.prompt_tokens ?? 0)),
      cacheReadTokens: usage?.prompt_tokens_details?.cached_tokens ?? 0,
      costUsd: typeof usage?.cost === 'number' ? usage.cost : null, // OpenRouter reports cost
      missing: !usage,
    },
  };
}

export const openaiChatAdapter: ProviderAdapter = {
  async *stream(req, model, ctx) {
    try {
      yield* runOnce(req, model, ctx, false);
    } catch (err) {
      if (req.showThinking && ctx.providerId === 'google' && isThinkingRefused(err)) {
        thinkingRefused = true;
        console.error(`[ai] Google wouldn't show Gemini's thinking, so it carries on without: ${(err as Error).message.slice(0, 200)}`);
        yield* openaiChatAdapter.stream({ ...req, showThinking: false }, model, ctx);
        return;
      }
      if (req.tools?.length && isToolsUnsupported(err)) {
        yield* runOnce(req, model, ctx, true);
        return;
      }
      if (err instanceof OpenAI.APIError) throw openaiError(err, ctx.providerId);
      if (req.signal?.aborted) throw err;
      const msg = (err as Error).message ?? String(err);
      const refused = /ECONNREFUSED|fetch failed/i.test(msg);
      throw new LlmError(
        refused && ctx.providerId === 'ollama'
          ? 'Ollama is not running on this machine. Install it from ollama.com and run `ollama pull hermes3`.'
          : `${ctx.providerId}: ${msg}`,
        ctx.providerId,
        0,
        !refused,
      );
    }
  },
  async listModels(ctx): Promise<ModelInfo[]> {
    const out: ModelInfo[] = [];
    for await (const m of client(ctx).models.list()) out.push({ id: m.id.replace(/^models\//, '') });
    return out;
  },
};

export type { Msg };
