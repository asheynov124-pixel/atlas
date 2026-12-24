import Anthropic from '@anthropic-ai/sdk';
import type { AdapterContext, ChatRequest, ModelInfo, Msg, Opened, Part, ProviderAdapter, StreamEvent, StopReason } from './types.js';
import { LlmError } from './types.js';

type BMsgParam = Anthropic.Beta.BetaMessageParam;
type BContent = Anthropic.Beta.BetaContentBlockParam;

const clients = new Map<string, Anthropic>();
function client(ctx: AdapterContext) {
  const k = `${ctx.apiKey}|${ctx.baseURL ?? ''}`;
  let c = clients.get(k);
  if (!c) {
    c = new Anthropic({ apiKey: ctx.apiKey, baseURL: ctx.baseURL, maxRetries: 3 });
    clients.set(k, c);
  }
  return c;
}

/** Models that take adaptive thinking + effort (4.6 and later, the 5 family). */
function isModern(model: string) {
  return /claude-(opus|sonnet|haiku|fable|mythos)-(5|4-[6-9])/.test(model);
}
/** Models that accept server-side refusal fallbacks (`fallbacks: "default"`). */
function supportsFallback(model: string) {
  return /claude-(fable-5-[12]|opus-5|sonnet-5-5)/.test(model);
}

function toParts(parts: Part[], role: 'user' | 'assistant'): BContent[] {
  const out: BContent[] = [];
  for (const p of parts) {
    switch (p.type) {
      case 'text':
        if (p.text) out.push({ type: 'text', text: p.text });
        break;
      case 'image':
        out.push({
          type: 'image',
          source: { type: 'base64', media_type: p.mediaType as any, data: p.data },
        });
        break;
      case 'tool_call':
        if (role === 'assistant') out.push({ type: 'tool_use', id: p.id, name: p.name, input: p.input ?? {} });
        break;
      case 'tool_result':
        out.push({ type: 'tool_result', tool_use_id: p.id, content: p.content || '(empty)', is_error: p.isError || undefined });
        break;
      case 'reasoning':
        if (p.provider === 'anthropic' && p.raw) out.push(p.raw);
        break;
    }
  }
  return out;
}

function toMessages(msgs: Msg[]): BMsgParam[] {
  const out: BMsgParam[] = [];
  for (const m of msgs) {
    let content: BContent[];
    if (m.role === 'assistant' && m.raw?.provider === 'anthropic' && Array.isArray(m.raw.content)) {
      // Replay exactly what the API returned: thinking signatures and fallback blocks intact.
      content = m.raw.content;
    } else {
      content = toParts(m.parts, m.role);
    }
    if (!content.length) content = [{ type: 'text', text: '(empty)' }];
    out.push({ role: m.role, content });
  }
  return out;
}

function mapStop(s: string | null | undefined): StopReason {
  switch (s) {
    case 'tool_use':
      return 'tool_use';
    case 'max_tokens':
      return 'max_tokens';
    case 'refusal':
      return 'refusal';
    default:
      return 'end';
  }
}

export const anthropicAdapter: ProviderAdapter = {
  async *stream(req: ChatRequest, model: string, ctx: AdapterContext): AsyncGenerator<StreamEvent | Opened> {
    if (!ctx.apiKey) throw new LlmError('Add an Anthropic API key in Settings.', 'anthropic', 401, false, 'no_key');
    const modern = isModern(model);
    const fallback = supportsFallback(model);
    const tools: Anthropic.Beta.BetaToolUnion[] | undefined = req.tools?.length
      ? req.tools.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: t.schema as any,
          // Stream large tool inputs (file bodies) as they're generated. The agent loop
          // validates every parsed input before running a tool, as this requires.
          eager_input_streaming: true,
        }))
      : undefined;

    let system = req.system ?? '';
    if (req.json) system += '\n\nRespond with a single JSON value only — no prose, no code fences.';

    const params: Anthropic.Beta.MessageCreateParamsStreaming = {
      model,
      max_tokens: req.maxTokens ?? 32000,
      system: system ? [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] : undefined,
      messages: toMessages(req.messages),
      tools,
      stream: true,
      ...(modern ? { thinking: { type: 'adaptive', display: 'summarized' } } : {}),
      ...(modern && req.effort ? { output_config: { effort: req.effort } } : {}),
      ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as any } : {}),
    } as any;
    // Cache the growing conversation prefix too (big win for long agent loops).
    (params as any).cache_control = { type: 'ephemeral' };

    const stream = client(ctx).beta.messages.stream(params as any, { signal: req.signal });
    const idxToId = new Map<number, string>();
    try {
      for await (const ev of stream) {
        if (ev.type === 'message_start') yield { type: 'open' };
        else if (ev.type === 'content_block_start') {
          if (ev.content_block.type === 'tool_use') {
            idxToId.set(ev.index, ev.content_block.id);
            yield { type: 'tool_call_start', id: ev.content_block.id, name: ev.content_block.name };
          }
        } else if (ev.type === 'content_block_delta') {
          const d: any = ev.delta;
          if (d.type === 'text_delta') yield { type: 'text', delta: d.text };
          else if (d.type === 'thinking_delta') yield { type: 'reasoning', delta: d.thinking };
          else if (d.type === 'input_json_delta') {
            yield { type: 'tool_call_delta', id: idxToId.get(ev.index) ?? String(ev.index), delta: d.partial_json };
          }
        }
      }
      const final = await stream.finalMessage();
      const parts: Part[] = [];
      for (const b of final.content as any[]) {
        if (b.type === 'text') parts.push({ type: 'text', text: b.text });
        else if (b.type === 'tool_use') parts.push({ type: 'tool_call', id: b.id, name: b.name, input: b.input });
        else if (b.type === 'thinking' || b.type === 'redacted_thinking')
          parts.push({ type: 'reasoning', text: b.thinking ?? '', provider: 'anthropic', model, raw: b });
      }
      const u: any = final.usage ?? {};
      const refusal =
        final.stop_reason === 'refusal'
          ? ((final as any).stop_details?.explanation ?? 'The model declined this request.')
          : undefined;
      yield {
        type: 'done',
        message: { role: 'assistant', parts, raw: { provider: 'anthropic', model, content: final.content } },
        stop: mapStop(final.stop_reason),
        model: final.model ?? model,
        refusal,
        usage: {
          inputTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
          outputTokens: u.output_tokens ?? 0,
          cacheReadTokens: u.cache_read_input_tokens ?? 0,
          cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
          costUsd: null,
        },
      };
    } catch (err) {
      if (err instanceof Anthropic.APIError) {
        const status = err.status ?? 0;
        const retryable = status === 429 || status >= 500 || status === 0;
        throw new LlmError(`Anthropic: ${err.message}`, 'anthropic', status, retryable, err.type ?? undefined);
      }
      if (req.signal?.aborted) throw err;
      // Unparseable eager tool input or a dropped connection: safe to re-issue the turn.
      throw new LlmError(`Anthropic stream error: ${(err as Error).message}`, 'anthropic', 0, true);
    }
  },

  async listModels(ctx): Promise<ModelInfo[]> {
    const out: ModelInfo[] = [];
    for await (const m of client(ctx).models.list({ limit: 100 })) {
      out.push({ id: m.id, label: m.display_name, context: (m as any).max_input_tokens });
    }
    return out;
  },
};
