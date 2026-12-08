// Writing models. Two wire formats cover every service: OpenAI-style chat
// completions (the Gateway, OpenAI, Gemini, Groq, xAI, Mistral, DeepSeek,
// OpenRouter, any compatible server) and Anthropic's messages API.
import { providerById } from '../shared/providers.js';
import { call, ProviderError } from './errors.js';
import type { Engine } from './settings.js';

export interface Msg {
  role: 'user' | 'assistant';
  content: string;
}

interface Opts {
  maxTokens?: number;
  signal?: AbortSignal;
}

const name = (e: Engine) => providerById(e.provider)?.name ?? e.provider;

/** Streams text. Yields small pieces as they arrive. */
export async function* stream(e: Engine, system: string, messages: Msg[], opts: Opts = {}): AsyncGenerator<string> {
  if (process.env.EARSHOT_MOCK === '1') {
    yield* mockStream(system, messages);
    return;
  }
  if (e.provider === 'anthropic') yield* anthropic(e, system, messages, opts);
  else yield* openaiLike(e, system, messages, opts);
}

export async function complete(e: Engine, system: string, messages: Msg[], opts: Opts = {}): Promise<string> {
  let out = '';
  for await (const piece of stream(e, system, messages, opts)) out += piece;
  return out.trim();
}

async function* sseLines(res: Response): AsyncGenerator<string> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      if (line.startsWith('data:')) yield line.slice(5).trim();
    }
  }
  if (buf.startsWith('data:')) yield buf.slice(5).trim();
}

async function* openaiLike(e: Engine, system: string, messages: Msg[], opts: Opts): AsyncGenerator<string> {
  const base = e.baseUrl ?? providerById(e.provider)?.baseUrl;
  if (!base) throw new ProviderError(`${name(e)} has no server address.`);
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (e.key) headers.authorization = `Bearer ${e.key}`;
  if (e.provider === 'openrouter') {
    headers['http-referer'] = 'https://earshot-rust.vercel.app';
    headers['x-title'] = 'Earshot';
  }
  const body: Record<string, unknown> = {
    model: e.model,
    stream: true,
    messages: [{ role: 'system', content: system }, ...messages],
  };
  // OpenAI's reasoning models reject sampling and max_tokens; leave both to the defaults.
  if (opts.maxTokens && e.provider !== 'openai' && e.provider !== 'gateway') body.max_tokens = opts.maxTokens;
  const res = await call(name(e), `${base}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body), model: e.model, signal: opts.signal });
  let any = false;
  for await (const data of sseLines(res)) {
    if (!data || data === '[DONE]') continue;
    let j: any;
    try {
      j = JSON.parse(data);
    } catch {
      continue;
    }
    if (j.error) throw new ProviderError(`${name(e)}: ${j.error.message ?? 'the model stopped with an error'}`);
    const piece = j.choices?.[0]?.delta?.content;
    if (typeof piece === 'string' && piece) {
      any = true;
      yield piece;
    }
  }
  if (!any) throw new ProviderError(`${name(e)} returned an empty answer. Try again, or pick another model.`);
}

async function* anthropic(e: Engine, system: string, messages: Msg[], opts: Opts): AsyncGenerator<string> {
  const res = await call(name(e), 'https://api.anthropic.com/v1/messages', {
    method: 'POST',
    model: e.model,
    signal: opts.signal,
    headers: { 'x-api-key': e.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: e.model, max_tokens: opts.maxTokens ?? 16000, system, messages, stream: true }),
  });
  let any = false;
  for await (const data of sseLines(res)) {
    let j: any;
    try {
      j = JSON.parse(data);
    } catch {
      continue;
    }
    if (j.type === 'error') throw new ProviderError(`Anthropic: ${j.error?.message ?? 'the model stopped with an error'}`);
    if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta') {
      any = true;
      yield j.delta.text as string;
    }
  }
  if (!any) throw new ProviderError('Anthropic returned an empty answer. Try again, or pick another model.');
}

/** Model ids a service offers, for the Settings picker. */
export async function listModels(e: Engine, kind: 'llm' | 'stt'): Promise<string[]> {
  const p = providerById(e.provider);
  if (kind === 'stt') {
    if (e.provider === 'gateway') return gatewayModels('transcription');
    if (e.provider === 'groq' || e.provider === 'openai' || e.provider === 'mistral') {
      const all = await openaiModels(e).catch(() => []);
      const speech = all.filter((m) => /whisper|transcribe|voxtral/.test(m));
      return speech.length ? speech : (p?.sttModels ?? []);
    }
    if (e.provider === 'google') return (await googleModels(e)).filter((m) => /gemini/.test(m) && !/embedding|image|tts|live/.test(m));
    return p?.sttModels ?? [];
  }
  if (e.provider === 'gateway') return gatewayModels('language');
  if (e.provider === 'anthropic') {
    const res = await call('Anthropic', 'https://api.anthropic.com/v1/models?limit=100', {
      headers: { 'x-api-key': e.key, 'anthropic-version': '2023-06-01' },
      timeoutMs: 20_000,
    });
    const j = (await res.json()) as { data?: { id: string }[] };
    return (j.data ?? []).map((m) => m.id);
  }
  if (e.provider === 'google') return (await googleModels(e)).filter((m) => /gemini|gemma/.test(m) && !/embedding|image|tts|live|transcribe/.test(m));
  const all = await openaiModels(e);
  return all.filter((m) => !/whisper|transcribe|tts|embedding|dall-e|image|moderation|realtime|audio|search|voxtral/.test(m));
}

async function openaiModels(e: Engine): Promise<string[]> {
  const base = e.baseUrl ?? providerById(e.provider)?.baseUrl;
  const res = await call(name(e), `${base}/models`, { headers: e.key ? { authorization: `Bearer ${e.key}` } : {}, timeoutMs: 20_000 });
  const j = (await res.json()) as { data?: { id: string }[] };
  return (j.data ?? []).map((m) => m.id).sort();
}

async function googleModels(e: Engine): Promise<string[]> {
  const res = await call('Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
    headers: { 'x-goog-api-key': e.key },
    timeoutMs: 20_000,
  });
  const j = (await res.json()) as { models?: { name: string }[] };
  return (j.models ?? []).map((m) => m.name.replace(/^models\//, '')).sort();
}

let gatewayCache: { at: number; rows: { id: string; type?: string }[] } | null = null;
async function gatewayModels(type: 'language' | 'transcription'): Promise<string[]> {
  if (!gatewayCache || Date.now() - gatewayCache.at > 3600_000) {
    const res = await call('Vercel AI Gateway', 'https://ai-gateway.vercel.sh/v1/models', { timeoutMs: 20_000 });
    const j = (await res.json()) as { data?: { id: string; type?: string }[] };
    gatewayCache = { at: Date.now(), rows: j.data ?? [] };
  }
  return gatewayCache.rows.filter((m) => (m.type ?? 'language') === type).map((m) => m.id);
}

// ---- local testing without any service --------------------------------------

async function* mockStream(system: string, messages: Msg[]): AsyncGenerator<string> {
  const last = messages.at(-1)?.content ?? '';
  let text: string;
  if (/^Write a title/m.test(system) || /title for this/i.test(last)) text = 'Intake: Route 22 rear-end collision';
  else if (/"recommendations"/.test(system)) text = '{"recommendations":[{"id":"legal-consult","why":"A first meeting with a new client about an accident."},{"id":"key-facts","why":"Pulls out the dates, names and numbers."},{"id":"action-items","why":"Lists what each side promised to do."}]}';
  else if (/Answer questions about one recording/.test(system)) text = 'The client says the other driver was probably on his phone [0:20], and a witness, Dana Ruiz, gave her number [0:30].';
  else
    text = [
      '## Summary',
      'A new client describes a rear-end collision on Route 22 in Union on March 3 [0:06]. The client was stopped at a light; the other driver did not slow down [0:16].',
      '',
      '## Key facts',
      '- **Date and place:** March 3, about 5:30 p.m., Route 22, Union [0:06]',
      '- **Witness:** Dana Ruiz, who gave the client her number [0:30]',
      '- **Treatment:** urgent care the same night; physical therapy twice a week [0:42]',
      '',
      '## Next steps',
      '1. Send a letter of representation to the other insurer [1:00]',
      '2. Collect the police report, medical records and witness statement [1:12]',
    ].join('\n');
  for (const word of text.split(/(?<=\s)/)) {
    await new Promise((r) => setTimeout(r, 8));
    yield word;
  }
}
