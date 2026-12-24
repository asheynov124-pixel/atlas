import type { ChatRequest, Opened, Part, ProviderAdapter, StreamEvent } from './types.js';
import { LlmError, textOf } from './types.js';

/**
 * Deterministic model for tests. Push scripted replies; each reply can be a function of the
 * request so tests can assert on what the platform sent.
 */
export interface MockReply {
  text?: string;
  reasoning?: string;
  toolCalls?: { name: string; input: any }[];
  stop?: 'end' | 'max_tokens' | 'refusal';
  /** What the call "cost", in dollars. Free by default. */
  costUsd?: number;
  /** Fail instead of replying, the way a real company would. */
  error?: { status: number; message?: string; code?: string };
  /** Reply only once this settles. */
  wait?: Promise<void>;
}
type Script = MockReply | ((req: ChatRequest) => MockReply);

const queue: Script[] = [];
export const mockCalls: ChatRequest[] = [];

export const mock = {
  push(...replies: Script[]) {
    queue.push(...replies);
  },
  reset() {
    queue.length = 0;
    mockCalls.length = 0;
  },
  /** Fallback when the queue is empty. */
  fallback: ((req: ChatRequest): MockReply => {
    const last = req.messages[req.messages.length - 1];
    const lastText = last ? textOf(last) : '';
    if (req.json) return { text: '{}' };
    return { text: `Mock reply: ${lastText.slice(0, 200)}` };
  }) as (req: ChatRequest) => MockReply,
};

let n = 0;
export const mockAdapter: ProviderAdapter = {
  async *stream(req: ChatRequest, _model, ctx): AsyncGenerator<StreamEvent | Opened> {
    mockCalls.push(req);
    const s = queue.shift();
    const r = typeof s === 'function' ? s(req) : (s ?? mock.fallback(req));
    await r.wait;
    if (r.error) throw new LlmError(r.error.message ?? 'mock failure', ctx.providerId, r.error.status, false, r.error.code);
    yield { type: 'open' };
    const parts: Part[] = [];
    if (r.reasoning) {
      yield { type: 'reasoning', delta: r.reasoning };
      parts.push({ type: 'reasoning', text: r.reasoning, provider: 'mock' });
    }
    if (r.text) {
      for (const chunk of r.text.match(/.{1,24}/gs) ?? []) yield { type: 'text', delta: chunk };
      parts.push({ type: 'text', text: r.text });
    }
    for (const tc of r.toolCalls ?? []) {
      const id = `mock_${++n}`;
      yield { type: 'tool_call_start', id, name: tc.name };
      yield { type: 'tool_call_delta', id, delta: JSON.stringify(tc.input) };
      parts.push({ type: 'tool_call', id, name: tc.name, input: tc.input });
    }
    const inputTokens = JSON.stringify(req.messages).length / 4;
    yield {
      type: 'done',
      message: { role: 'assistant', parts },
      stop: r.toolCalls?.length ? 'tool_use' : (r.stop ?? 'end'),
      model: 'mock-1',
      usage: { inputTokens: Math.round(inputTokens), outputTokens: Math.round((r.text?.length ?? 0) / 4), costUsd: r.costUsd ?? 0 },
    };
  },
  async listModels() {
    return [{ id: 'mock-1' }];
  },
};
