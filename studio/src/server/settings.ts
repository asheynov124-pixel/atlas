import { all, run } from './db.js';

/**
 * Typed, defaulted settings. Model roles let each feature use the right model without the
 * user picking one every time: a strong model for building, a cheap one for titles, and —
 * the important one for trust — a *different* model family to verify research claims.
 */
export interface Settings {
  models: {
    default: string;
    build: string;
    plan: string;
    fast: string;
    research: string;
    verifier: string;
    docs: string;
  };
  /** Extra OpenAI-compatible endpoints (LM Studio, vLLM, Together, Groq, a second Ollama...). */
  customProviders: { id: string; label: string; baseURL: string; keyName?: string; models: string[] }[];
  /** Per-provider model list overrides, refreshed from each provider's /models endpoint. */
  modelLists: Record<string, string[]>;
  research: {
    searchProviders: string[]; // order of preference
    maxSources: number;
    verifyClaims: boolean;
    /** Base URL of a self-hosted SearXNG instance, e.g. http://127.0.0.1:8888 */
    searxngUrl?: string;
  };
  /** Per-model price overrides, USD per 1M tokens: { "xai:grok-4.7": [3, 15] }. */
  pricing?: Record<string, [number, number]>;
  builder: {
    engine: 'atlas' | 'claude-code' | 'codex';
    allowShell: boolean;
    autoCheckpoint: boolean;
  };
  agents: {
    allowShell: boolean;
    allowCodeExec: boolean;
    defaultBudgetUsd: number;
  };
  /** Pause all AI work once this month's estimated spend reaches `monthlyBudgetUsd`. */
  monthlyBudgetOn: boolean;
  monthlyBudgetUsd: number;
  /** When a company's key is refused or out of credit, let another working company do the work. */
  autoSwitch: boolean;
  /** App factory, Clone and beat, and Forecast duel. */
  workflows: { enabled: boolean };
  /** Nightly backups. `keep` is how many to keep; 0 keeps every one, so nothing is deleted unless the owner asks. */
  backups: { auto: boolean; keep: number };
  setupComplete: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  models: {
    default: 'anthropic:claude-opus-5-5',
    build: 'anthropic:claude-opus-5-5',
    plan: 'anthropic:claude-opus-5-5',
    fast: 'anthropic:claude-haiku-5-5',
    research: 'anthropic:claude-opus-5-5',
    verifier: 'openai:gpt-5.2',
    docs: 'anthropic:claude-sonnet-5-5',
  },
  customProviders: [],
  modelLists: {},
  research: {
    searchProviders: ['tavily', 'exa', 'brave', 'serper', 'searxng', 'duckduckgo'],
    maxSources: 24,
    verifyClaims: true,
  },
  builder: { engine: 'atlas', allowShell: true, autoCheckpoint: true },
  agents: { allowShell: false, allowCodeExec: true, defaultBudgetUsd: 2 },
  monthlyBudgetOn: true,
  monthlyBudgetUsd: 50,
  autoSwitch: true,
  workflows: { enabled: true },
  backups: { auto: true, keep: 0 },
  setupComplete: false,
};

function deepMerge<T>(base: T, over: any): T {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return (over ?? base) as T;
  const out: any = { ...base };
  for (const k of Object.keys(over ?? {})) {
    const b = (base as any)[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) ? deepMerge(b, over[k]) : over[k];
  }
  return out;
}

let cache: Settings | null = null;

export function getSettings(): Settings {
  if (cache) return cache;
  const rows = all<{ key: string; value: string }>('SELECT key, value FROM settings');
  const stored: any = {};
  for (const r of rows) {
    if (r.key.startsWith('_')) continue; // raw internal keys
    try {
      stored[r.key] = JSON.parse(r.value);
    } catch {
      /* ignore corrupt row */
    }
  }
  // Before the on/off switch existed, 0 was the default and meant "no limit". Give those installs the new default.
  if (stored.monthlyBudgetOn === undefined && !stored.monthlyBudgetUsd) delete stored.monthlyBudgetUsd;
  cache = deepMerge(DEFAULT_SETTINGS, stored);
  return cache;
}

/** Forget the in-memory copy so the next read comes from the database. */
export function reloadSettings() {
  cache = null;
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const merged = deepMerge(getSettings(), patch);
  for (const [k, v] of Object.entries(merged)) {
    run(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      k,
      JSON.stringify(v),
    );
  }
  cache = merged;
  return merged;
}

export function getRaw<T>(key: string, fallback: T): T {
  const rows = all<{ value: string }>('SELECT value FROM settings WHERE key = ?', `_${key}`);
  if (!rows.length) return fallback;
  try {
    return JSON.parse(rows[0].value);
  } catch {
    return fallback;
  }
}
export function setRaw(key: string, value: unknown) {
  run(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    `_${key}`,
    JSON.stringify(value),
  );
}
