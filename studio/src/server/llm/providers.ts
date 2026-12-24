import type { ModelInfo } from './types.js';
import { getSettings } from '../settings.js';
import { config } from '../config.js';

export type AdapterKind = 'anthropic' | 'openai-responses' | 'openai-chat' | 'mock';

export interface ProviderPreset {
  id: string;
  label: string;
  family: string; // brand shown in the UI
  kind: AdapterKind;
  baseURL?: string;
  /** Secret name holding the key; undefined = keyless (local). */
  keyName?: string;
  keyUrl?: string;
  blurb: string;
  models: ModelInfo[];
  /** Extra request headers (OpenRouter attribution etc.). */
  headers?: Record<string, string>;
}

/**
 * Model lists ship with sensible defaults and are refreshed live from each provider's
 * /models endpoint ("Refresh models" in Settings), so new releases show up without a deploy.
 */
export const PRESETS: ProviderPreset[] = [
  {
    id: 'anthropic',
    label: 'Anthropic',
    family: 'Claude',
    kind: 'anthropic',
    keyName: 'anthropic',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    blurb: 'Claude models. Also powers the Claude Code engine.',
    models: [
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', context: 1_000_000, tags: ['coding', 'reasoning', 'vision'] },
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', context: 1_000_000, tags: ['coding', 'fast', 'vision'] },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', context: 1_000_000, tags: ['fast', 'cheap'] },
      { id: 'claude-fable-5-2', label: 'Claude Fable 5.2', context: 1_000_000, tags: ['reasoning', 'frontier'] },
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    family: 'ChatGPT / Codex',
    kind: 'openai-responses',
    keyName: 'openai',
    keyUrl: 'https://platform.openai.com/api-keys',
    blurb: 'GPT and Codex models via the Responses API. Also powers the Codex engine.',
    models: [
      { id: 'gpt-5.3-codex', label: 'GPT-5.3 Codex', tags: ['coding'] },
      { id: 'gpt-5.2', label: 'GPT-5.2', tags: ['reasoning', 'vision'] },
      { id: 'gpt-5.1-codex', label: 'GPT-5.1 Codex', tags: ['coding'] },
      { id: 'gpt-5-mini', label: 'GPT-5 mini', tags: ['fast', 'cheap'] },
    ],
  },
  {
    id: 'xai',
    label: 'xAI',
    family: 'Grok',
    kind: 'openai-chat',
    baseURL: 'https://api.x.ai/v1',
    keyName: 'xai',
    keyUrl: 'https://console.x.ai',
    blurb: 'Grok models (OpenAI-compatible API).',
    models: [
      { id: 'grok-4.7', label: 'Grok 4.7', context: 500_000, tags: ['coding', 'reasoning'] },
      { id: 'grok-4.6', label: 'Grok 4.6', tags: ['reasoning'] },
    ],
  },
  {
    id: 'google',
    label: 'Google',
    family: 'Gemini',
    kind: 'openai-chat',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    keyName: 'google',
    keyUrl: 'https://aistudio.google.com/apikey',
    blurb: 'Gemini models through Google’s OpenAI-compatible endpoint.',
    models: [
      { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro (preview)', context: 1_000_000, tags: ['reasoning', 'vision'] },
      { id: 'gemini-flash-latest', label: 'Gemini Flash (latest)', tags: ['fast', 'cheap'] },
    ],
  },
  {
    id: 'nous',
    label: 'Nous Portal',
    family: 'Hermes',
    kind: 'openai-chat',
    baseURL: 'https://inference-api.nousresearch.com/v1',
    keyName: 'nous',
    keyUrl: 'https://portal.nousresearch.com',
    blurb: 'Hermes models from Nous Research, served by Nous.',
    models: [
      { id: 'Hermes-4-405B', label: 'Hermes 4 405B', tags: ['open-weights', 'reasoning'] },
      { id: 'Hermes-4-70B', label: 'Hermes 4 70B', tags: ['open-weights', 'fast'] },
    ],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    family: 'Hermes & 300+ models',
    kind: 'openai-chat',
    baseURL: 'https://openrouter.ai/api/v1',
    keyName: 'openrouter',
    keyUrl: 'https://openrouter.ai/keys',
    blurb: 'One key for Hermes and hundreds of other models.',
    headers: { 'X-Title': 'Atlas Studio' },
    models: [
      { id: 'nousresearch/hermes-4-405b', label: 'Hermes 4 405B (OpenRouter)', tags: ['open-weights'] },
      { id: 'nousresearch/hermes-4-70b', label: 'Hermes 4 70B (OpenRouter)', tags: ['open-weights', 'fast'] },
    ],
  },
  {
    id: 'ollama',
    label: 'Ollama (local)',
    family: 'Hermes on your Mac',
    kind: 'openai-chat',
    baseURL: process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434/v1',
    blurb: 'Run Hermes (and any open model) on the Mac mini itself — free and private. `ollama pull hermes3`.',
    models: [
      { id: 'hermes3', label: 'Hermes 3 8B (local)', tags: ['open-weights', 'local'] },
      { id: 'hermes3:70b', label: 'Hermes 3 70B (local)', tags: ['open-weights', 'local'] },
    ],
  },
];

/** Three pretend companies, so work that needs rivals can be tried offline. They share one script queue. */
const MOCKS: ProviderPreset[] = ['', '2', '3'].map((n) => ({
  id: `mock${n}`,
  label: `Mock${n && ` ${n}`}`,
  family: `Offline test model${n && ` ${n}`}`,
  kind: 'mock',
  blurb: 'Deterministic scripted model for tests and offline demos.',
  models: [{ id: 'mock-1', label: `Mock model${n && ` ${n}`}` }],
}));

export function allProviders(): ProviderPreset[] {
  const s = getSettings();
  const custom: ProviderPreset[] = s.customProviders.map((c) => ({
    id: c.id,
    label: c.label,
    family: c.label,
    kind: 'openai-chat',
    baseURL: c.baseURL,
    keyName: c.keyName,
    blurb: 'Custom OpenAI-compatible endpoint.',
    models: c.models.map((m) => ({ id: m })),
  }));
  const list = [...PRESETS, ...custom, ...(config.devMock ? MOCKS : [])];
  // Live model lists (from Refresh) override the defaults but keep curated labels.
  return list.map((p) => {
    const live = s.modelLists[p.id];
    if (!live?.length) return p;
    const known = new Map(p.models.map((m) => [m.id, m]));
    const merged = [...p.models, ...live.filter((id) => !known.has(id)).map((id) => ({ id }))];
    return { ...p, models: merged };
  });
}

export function getProvider(id: string): ProviderPreset | undefined {
  return allProviders().find((p) => p.id === id);
}

export function parseModelRef(ref: string): { provider: string; model: string } {
  const i = ref.indexOf(':');
  if (i <= 0) throw new Error(`Model must look like "provider:model", got "${ref}"`);
  return { provider: ref.slice(0, i), model: ref.slice(i + 1) };
}

const AI_NAMES: Record<string, string> = { anthropic: 'Claude', openai: 'ChatGPT', xai: 'Grok', google: 'Gemini', nous: 'Hermes' };

/** The name the owner knows an AI by. Takes a provider id or a "provider:model" ref. */
export function aiName(refOrProvider: string): string {
  const pid = refOrProvider.split(':')[0];
  return AI_NAMES[pid] ?? getProvider(pid)?.label ?? 'That AI';
}

/** Who made the model, so "different companies" holds even through a reseller such as OpenRouter. */
export function companyOf(ref: string): string {
  const { provider, model } = parseModelRef(ref);
  if (provider !== 'openrouter') return provider;
  const maker = model.split('/')[0];
  return ({ 'x-ai': 'xai', nousresearch: 'nous' } as Record<string, string>)[maker] ?? maker;
}

/** USD per 1M tokens [input, output]. Unknown models report tokens without cost. */
const PRICES: [RegExp, number, number][] = [
  [/^claude-fable-5-2|^claude-mythos-5-2/, 8, 40],
  [/^claude-fable-5|^claude-mythos-5/, 10, 50],
  [/^claude-opus-5-5/, 4, 20],
  [/^claude-opus-(5|4)/, 5, 25],
  [/^claude-sonnet-5/, 2, 10],
  [/^claude-sonnet-4/, 3, 15],
  [/^claude-haiku-5-5/, 0.1, 0.5],
  [/^claude-haiku-4/, 1, 5],
  [/^gpt-5(\.\d)?-codex/, 1.25, 10],
  [/^gpt-5(\.\d)?-mini/, 0.25, 2],
  [/^gpt-5/, 1.25, 10],
  [/^gemini-.*pro/, 2, 12],
  [/^gemini-.*flash/, 0.3, 2.5],
  [/^grok-4\.7/, 2, 6],
  [/hermes-4-405b/i, 1, 3],
  [/hermes-4-70b/i, 0.13, 0.4],
];

export function priceFor(provider: string, model: string): [number, number] | null {
  const override = getSettings().pricing?.[`${provider}:${model}`];
  if (Array.isArray(override)) return override;
  if (provider === 'ollama' || getProvider(provider)?.kind === 'mock') return [0, 0];
  for (const [re, i, o] of PRICES) if (re.test(model)) return [i, o];
  return null;
}
