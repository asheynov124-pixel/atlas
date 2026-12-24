import OpenAI from 'openai';
import type { AdapterContext, ChatRequest, ModelInfo, Msg, Opened, Part, ProviderAdapter, StreamEvent, StopReason } from './types.js';
import { LlmError } from './types.js';
import { openaiError, statusOf } from './openai-error.js';

/**
 * OpenAI via the Responses API — required for the Codex models and the right surface for
 * reasoning models. We run stateless (`store: false`) and ask for encrypted reasoning, then
 * replay the raw output items on the next turn so reasoning carries across tool calls
 * without OpenAI retaining the conversation.
 */
const clients = new Map<string, OpenAI>();
function client(ctx: AdapterContext) {
  const k = `${ctx.apiKey}|${ctx.baseURL ?? ''}`;
  let c = clients.get(k);
  if (!c) {
    c = new OpenAI({ apiKey: ctx.apiKey, baseURL: ctx.baseURL, maxRetries: 3, defaultHeaders: ctx.headers });
    clients.set(k, c);
  }
  return c;
}

function isReasoningModel(model: string) {
  return /^(gpt-5|o\d|codex)/.test(model);
}

function userContent(parts: Part[]) {
  const content: any[] = [];
  for (const p of parts) {
    if (p.type === 'text' && p.text) content.push({ type: 'input_text', text: p.text });
    if (p.type === 'image') content.push({ type: 'input_image', image_url: `data:${p.mediaType};base64,${p.data}`, detail: 'auto' });
  }
  return content;
}

function toInput(msgs: Msg[]): any[] {
  const items: any[] = [];
  for (const m of msgs) {
    if (m.role === 'assistant') {
      if (m.raw?.provider === 'openai' && Array.isArray(m.raw.content)) {
        items.push(...m.raw.content);
        continue;
      }
      const text = m.parts.filter((p) => p.type === 'text').map((p: any) => p.text).join('');
      if (text) items.push({ role: 'assistant', content: text });
      for (const p of m.parts) {
        if (p.type === 'tool_call')
          items.push({ type: 'function_call', call_id: p.id, name: p.name, arguments: JSON.stringify(p.input ?? {}) });
      }
    } else {
      for (const p of m.parts) {
        if (p.type === 'tool_result') items.push({ type: 'function_call_output', call_id: p.id, output: p.content || '(empty)' });
      }
      const c = userContent(m.parts);
      if (c.length) items.push({ role: 'user', content: c });
    }
  }
  return items;
}

function effortFor(e?: string) {
  if (!e) return undefined;
  if (e === 'xhigh' || e === 'max') return 'high';
  return e as 'low' | 'medium' | 'high';
}

export const openaiResponsesAdapter: ProviderAdapter = {
  async *stream(req: ChatRequest, model: string, ctx: AdapterContext): AsyncGenerator<StreamEvent | Opened> {
    if (!ctx.apiKey) throw new LlmError('Add an OpenAI API key in Settings.', ctx.providerId, 401, false, 'no_key');
    const reasoning = isReasoningModel(model);
    const params: any = {
      model,
      instructions: req.system ?? '',
      // JSON mode is refused unless the word JSON is in the messages themselves; the instructions don't count.
      input: req.json ? [...toInput(req.messages), { role: 'user', content: [{ type: 'input_text', text: 'Respond with a single JSON object only.' }] }] : toInput(req.messages),
      stream: true,
      store: false,
      max_output_tokens: req.maxTokens ?? 32000,
      tools: req.tools?.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.schema, strict: false })),
    };
    if (reasoning) {
      params.reasoning = { effort: effortFor(req.effort) ?? 'medium', summary: 'auto' };
      params.include = ['reasoning.encrypted_content'];
    }
    if (req.json) params.text = { format: { type: 'json_object' } };
    if (!params.tools?.length) delete params.tools;

    const itemToCall = new Map<string, string>();
    let final: any = null;
    const said = (error: any, otherwise: string) => {
      const status = statusOf(error);
      return new LlmError(`OpenAI: ${error?.message ?? otherwise}`, ctx.providerId, status, status === 429 || status >= 500, error?.code ?? undefined);
    };
    try {
      const stream: any = await client(ctx).responses.create(params, { signal: req.signal });
      yield { type: 'open' };
      for await (const ev of stream) {
        switch (ev.type) {
          case 'response.output_text.delta':
            yield { type: 'text', delta: ev.delta };
            break;
          case 'response.reasoning_summary_text.delta':
            yield { type: 'reasoning', delta: ev.delta };
            break;
          case 'response.reasoning_summary_part.done':
            yield { type: 'reasoning', delta: '\n\n' };
            break;
          case 'response.output_item.added':
            if (ev.item?.type === 'function_call') {
              itemToCall.set(ev.item.id, ev.item.call_id);
              yield { type: 'tool_call_start', id: ev.item.call_id, name: ev.item.name };
            }
            break;
          case 'response.function_call_arguments.delta':
            yield { type: 'tool_call_delta', id: itemToCall.get(ev.item_id) ?? ev.item_id, delta: ev.delta };
            break;
          case 'response.completed':
          case 'response.incomplete':
            final = ev.response;
            break;
          case 'response.failed':
            throw said(ev.response?.error, 'response failed');
          case 'error':
            throw said(ev.error ?? { code: ev.code, message: ev.message }, 'stream error');
        }
      }
    } catch (err) {
      if (err instanceof LlmError) throw err;
      if (err instanceof OpenAI.APIError) throw openaiError(err, ctx.providerId);
      if (req.signal?.aborted) throw err;
      throw new LlmError(`OpenAI stream error: ${(err as Error).message}`, ctx.providerId, 0, true);
    }
    if (!final) throw new LlmError('OpenAI stream ended without a response', ctx.providerId, 0, true);

    const parts: Part[] = [];
    let hasCall = false;
    for (const item of final.output ?? []) {
      if (item.type === 'message') {
        for (const c of item.content ?? []) {
          if (c.type === 'output_text') parts.push({ type: 'text', text: c.text });
          if (c.type === 'refusal') parts.push({ type: 'text', text: c.refusal });
        }
      } else if (item.type === 'function_call') {
        hasCall = true;
        let input: any = {};
        try {
          input = item.arguments ? JSON.parse(item.arguments) : {};
        } catch {
          input = { __invalid_json: item.arguments };
        }
        parts.push({ type: 'tool_call', id: item.call_id, name: item.name, input });
      } else if (item.type === 'reasoning') {
        const text = (item.summary ?? []).map((s: any) => s.text).join('\n\n');
        parts.push({ type: 'reasoning', text, provider: 'openai', model, raw: item });
      }
    }
    const incomplete = final.status === 'incomplete' && final.incomplete_details?.reason === 'max_output_tokens';
    const stop: StopReason = incomplete ? 'max_tokens' : hasCall ? 'tool_use' : 'end';
    const u = final.usage ?? {};
    yield {
      type: 'done',
      message: { role: 'assistant', parts, raw: { provider: 'openai', model, content: final.output } },
      stop,
      model: final.model ?? model,
      usage: {
        inputTokens: u.input_tokens ?? 0,
        outputTokens: u.output_tokens ?? 0,
        cacheReadTokens: u.input_tokens_details?.cached_tokens ?? 0,
        costUsd: null,
        missing: !final.usage,
      },
    };
  },

  async listModels(ctx): Promise<ModelInfo[]> {
    const out: ModelInfo[] = [];
    for await (const m of client(ctx).models.list()) {
      if (/^(gpt|o\d|codex|chatgpt)/.test(m.id) && !/(audio|realtime|tts|transcribe|image|search|embedding)/.test(m.id)) out.push({ id: m.id });
    }
    return out.sort((a, b) => b.id.localeCompare(a.id));
  },
};
