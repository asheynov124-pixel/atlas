/**
 * Provider-neutral message model. Every feature (builder, research, agents, docs, lab)
 * speaks this; adapters translate to each vendor's wire format.
 */
export type Part =
  | { type: 'text'; text: string }
  | { type: 'image'; mediaType: string; data: string /* base64 */ }
  | {
      type: 'tool_call';
      id: string;
      name: string;
      input: any;
      /** Opaque provider data that must be echoed back (e.g. Gemini thought signatures). */
      meta?: any;
    }
  | { type: 'tool_result'; id: string; name?: string; content: string; isError?: boolean }
  | {
      type: 'reasoning';
      text: string;
      /** Which provider produced it. Reasoning is only replayed to the provider that made it. */
      provider: string;
      model?: string;
      /** Raw provider block (Anthropic thinking block with signature, OpenAI reasoning item…). */
      raw?: any;
    };

export interface Msg {
  role: 'user' | 'assistant';
  parts: Part[];
  /**
   * The provider's own content for an assistant turn (Anthropic content blocks incl. thinking
   * signatures and fallback blocks; OpenAI Responses output items incl. encrypted reasoning).
   * Replayed verbatim when the same provider sees this history again, so nothing is lost.
   */
  raw?: { provider: string; model: string; content: any };
}

export interface JsonSchema {
  type: 'object';
  properties: Record<string, any>;
  required?: string[];
  additionalProperties?: boolean;
  [k: string]: any;
}

export interface ToolDef {
  name: string;
  description: string;
  schema: JsonSchema;
}

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface ChatRequest {
  /** "provider:model", e.g. "anthropic:claude-opus-5-5", "ollama:hermes3:8b". */
  model: string;
  system?: string;
  messages: Msg[];
  tools?: ToolDef[];
  maxTokens?: number;
  effort?: Effort;
  /** Ask for a single JSON object back. Adapters use native JSON modes where safe. */
  json?: boolean;
  signal?: AbortSignal;
  /** Free-form label recorded in the usage log (builder, research, agent:<id>, …). */
  source?: string;
  /**
   * Limits what may step in when the chosen AI can't answer. 'company': only another model from
   * the same company (rivals, forecasts, key tests). 'model': nothing at all (side-by-side comparisons).
   */
  exact?: 'company' | 'model';
  /** Somebody is watching, so ask for the thinking to be shown by companies that leave it out otherwise. */
  showThinking?: boolean;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  costUsd: number | null;
  /** The company sent no figures, so stream() works out a cautious estimate instead. */
  missing?: boolean;
}

export type StopReason = 'end' | 'tool_use' | 'max_tokens' | 'refusal' | 'error';

export type StreamEvent =
  | { type: 'text'; delta: string }
  | { type: 'reasoning'; delta: string }
  | { type: 'tool_call_start'; id: string; name: string }
  | { type: 'tool_call_delta'; id: string; delta: string }
  | { type: 'done'; message: Msg; stop: StopReason; usage: Usage; model: string; refusal?: string; /** "provider:model" that really answered. */ ref?: string };

export interface ModelInfo {
  id: string; // bare model id
  label?: string;
  context?: number;
  tags?: string[]; // 'coding', 'reasoning', 'fast', 'vision', 'open-weights', 'uncensored'…
}

/** The company has taken the request, so it bills from here on whatever happens next. Never leaves llm/index.ts. */
export interface Opened {
  type: 'open';
}

export interface ProviderAdapter {
  stream(req: ChatRequest, model: string, ctx: AdapterContext): AsyncGenerator<StreamEvent | Opened>;
  listModels?(ctx: AdapterContext): Promise<ModelInfo[]>;
}

export interface AdapterContext {
  providerId: string;
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
}

export class LlmError extends Error {
  constructor(
    message: string,
    public provider: string,
    public status?: number,
    public retryable = false,
    /** The provider's own error code, or one of Atlas's: no_key, month_limit, job_limit. */
    public code?: string,
  ) {
    super(message);
  }
}

export function textOf(msg: Msg): string {
  return msg.parts
    .filter((p): p is Extract<Part, { type: 'text' }> => p.type === 'text')
    .map((p) => p.text)
    .join('');
}

export function userText(text: string): Msg {
  return { role: 'user', parts: [{ type: 'text', text }] };
}
