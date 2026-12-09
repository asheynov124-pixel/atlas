// Preferences and API keys. A key can come from three places, checked in
// order: one saved in Settings (encrypted), an environment variable, or, for
// the Vercel AI Gateway only, the platform's own token when running on Vercel.
import { AUTO_LLM, AUTO_STT, PROVIDERS, providerById, type ProviderId } from '../shared/providers.js';
import type { KeyState, Settings } from '../shared/types.js';
import { open, seal } from './crypto.js';
import { CLOUD, deleteSetting, getSetting, putSetting } from './db.js';
import { HttpError } from './http.js';

export const DEFAULTS: Settings = {
  stt: { provider: 'auto', model: '', language: '' },
  llm: { provider: 'auto', model: '' },
  autoTemplate: 'auto',
  autoTitle: true,
  citations: true,
  length: 'standard',
  docLanguage: '',
  aboutMe: '',
  customBaseUrl: '',
  audioRetentionDays: 0,
};

export async function getSettings(): Promise<Settings> {
  const saved = (await getSetting<Partial<Settings>>('prefs')) ?? {};
  return {
    ...DEFAULTS,
    ...saved,
    stt: { ...DEFAULTS.stt, ...(saved.stt ?? {}) },
    llm: { ...DEFAULTS.llm, ...(saved.llm ?? {}) },
  };
}

const LENGTHS = new Set(['brief', 'standard', 'detailed']);
/** How long audio may be kept; 0 means forever. */
const RETENTION_DAYS = new Set([0, 30, 90, 180, 365]);

export async function patchSettings(patch: Partial<Settings>): Promise<Settings> {
  const cur = await getSettings();
  const next: Settings = {
    ...cur,
    ...patch,
    stt: { ...cur.stt, ...(patch.stt ?? {}) },
    llm: { ...cur.llm, ...(patch.llm ?? {}) },
  };
  if (!LENGTHS.has(next.length)) next.length = 'standard';
  next.audioRetentionDays = Number(next.audioRetentionDays ?? 0);
  if (!RETENTION_DAYS.has(next.audioRetentionDays)) throw new HttpError(400, 'Choose how long to keep audio: never delete, 30 or 90 days, 6 months, or 1 year.');
  next.aboutMe = String(next.aboutMe ?? '').slice(0, 4000);
  next.customBaseUrl = String(next.customBaseUrl ?? '').trim().replace(/\/+$/, '');
  if (next.customBaseUrl && !/^https?:\/\//i.test(next.customBaseUrl)) {
    throw new HttpError(400, 'The custom server address must start with https://');
  }
  await putSetting('prefs', next);
  return next;
}

// ---- keys -----------------------------------------------------------------

/** The newest platform token seen on this instance (Vercel sends it per request). */
let platformToken: string | null = null;
export function notePlatformToken(req: Request) {
  const t = req.headers.get('x-vercel-oidc-token');
  if (t) platformToken = t;
}

function platform(): string | null {
  if (!CLOUD) return null;
  return platformToken ?? process.env.VERCEL_OIDC_TOKEN ?? null;
}

export interface Resolved {
  key: string;
  source: 'saved' | 'env' | 'platform';
}

export async function keyFor(id: ProviderId): Promise<Resolved | null> {
  const sealed = await getSetting<string>(`secret:${id}`);
  if (sealed) {
    const key = await open(sealed);
    if (key) return { key, source: 'saved' };
  }
  const p = providerById(id);
  for (const name of p?.env ?? []) {
    const v = process.env[name];
    if (v) return { key: v, source: 'env' };
  }
  if (id === 'gateway') {
    const t = platform();
    if (t) return { key: t, source: 'platform' };
  }
  return null;
}

export async function saveKey(id: string, key: string | null) {
  if (!providerById(id)) throw new HttpError(400, 'Unknown service.');
  if (key === null || key.trim() === '') {
    await deleteSetting(`secret:${id}`);
    return;
  }
  const clean = key.trim();
  if (clean.length < 8 || clean.length > 400 || /\s/.test(clean)) throw new HttpError(400, 'That does not look like an API key.');
  await putSetting(`secret:${id}`, await seal(clean));
}

export async function keyStates(): Promise<Record<string, KeyState>> {
  const out: Record<string, KeyState> = {};
  await Promise.all(
    PROVIDERS.map(async (p) => {
      const r = await keyFor(p.id);
      out[p.id] = {
        set: Boolean(r),
        source: r?.source ?? null,
        hint: r && r.source !== 'platform' ? `…${r.key.slice(-4)}` : '',
      };
    }),
  );
  return out;
}

// ---- engine choice ---------------------------------------------------------

export interface Engine {
  provider: ProviderId;
  model: string;
  key: string;
  source: Resolved['source'];
  baseUrl?: string;
}

function noEngine(kind: 'stt' | 'llm'): HttpError {
  return new HttpError(
    424,
    kind === 'stt'
      ? 'No transcription service is set up. Add a key in Settings (Deepgram, ElevenLabs, AssemblyAI, OpenAI, Groq, Gemini or Mistral).'
      : 'No writing service is set up. Add a key in Settings (Anthropic, OpenAI, Gemini or another).',
  );
}

export async function sttEngine(override?: string | null): Promise<Engine> {
  const s = await getSettings();
  const wanted = (override || s.stt.provider) as ProviderId | 'auto';
  const order = wanted === 'auto' ? AUTO_STT : [wanted];
  for (const id of order) {
    const p = providerById(id);
    if (!p?.transcribes) continue;
    const k = await keyFor(id);
    if (!k) continue;
    const model = (wanted === id && s.stt.model) || p.defaultSttModel || '';
    return { provider: id, model, key: k.key, source: k.source };
  }
  if (wanted !== 'auto') {
    throw new HttpError(424, `${providerById(wanted)?.name ?? wanted} has no key. Add one in Settings, or set transcription to Automatic.`);
  }
  throw noEngine('stt');
}

export async function llmEngine(): Promise<Engine> {
  const s = await getSettings();
  const wanted = s.llm.provider as ProviderId | 'auto';
  const order = wanted === 'auto' ? AUTO_LLM : [wanted];
  for (const id of order) {
    const p = providerById(id);
    if (!p?.writes) continue;
    if (id === 'custom' && !s.customBaseUrl) continue;
    const k = await keyFor(id);
    // A local custom server (Ollama, LM Studio) may need no key.
    if (!k && !(id === 'custom' && s.customBaseUrl)) continue;
    const model = (wanted === id && s.llm.model) || p.defaultModel || '';
    if (!model) continue;
    return { provider: id, model, key: k?.key ?? '', source: k?.source ?? 'env', baseUrl: id === 'custom' ? s.customBaseUrl : p.baseUrl };
  }
  if (wanted !== 'auto') {
    const name = providerById(wanted)?.name ?? wanted;
    if (!s.llm.model && !providerById(wanted)?.defaultModel) throw new HttpError(424, `Choose a model for ${name} in Settings.`);
    throw new HttpError(424, `${name} has no key. Add one in Settings, or set writing to Automatic.`);
  }
  throw noEngine('llm');
}

/** What Automatic would pick right now, for the Settings page. */
export async function resolvedEngines() {
  const pick = async (f: () => Promise<Engine>) => {
    try {
      const e = await f();
      return { provider: e.provider, model: e.model };
    } catch (err) {
      return { provider: null, model: null, error: (err as Error).message };
    }
  };
  return { stt: await pick(() => sttEngine()), llm: await pick(llmEngine) };
}
