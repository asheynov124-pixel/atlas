import { getSecret } from '../secrets.js';
import { getRaw, setRaw } from '../settings.js';
import { hash } from '../util.js';
import { getProvider, PRESETS, type ProviderPreset } from './providers.js';
import { troubleOf } from './errors.js';

/**
 * Remembers whether each company's key really works, learned from real calls and the Test
 * button. Each note is tied to a short hash of the key, so a replaced key starts fresh.
 */
export type KeyHealth = 'works' | 'refused' | 'no_credit' | 'untested' | 'missing';
interface Note {
  state: 'works' | 'refused' | 'no_credit';
  key: string;
  at: number;
}

/** Credit gets topped up without anything changing here, so look again after a while. */
const RECHECK_CREDIT_MS = 6 * 3600_000;

const fingerprint = (key = '') => hash(`atlas-key:${key}`).slice(0, 12);
const notes = () => getRaw<Record<string, Note>>('keyHealth', {});
const keyFor = (p: ProviderPreset) => (p.keyName ? getSecret(p.keyName) : undefined);

function noteFor(p: ProviderPreset): Note | undefined {
  const n = notes()[p.id];
  return n?.key === fingerprint(keyFor(p)) ? n : undefined;
}

export function healthOf(providerId: string): KeyHealth {
  const p = getProvider(providerId);
  if (!p) return 'missing';
  // Endpoints the owner added may not need a key, so only the built-in companies count as missing one.
  if (p.keyName && !keyFor(p) && PRESETS.some((x) => x.id === p.id)) return 'missing';
  return noteFor(p)?.state ?? (p.kind === 'mock' ? 'works' : 'untested');
}

/** Worth sending work to: the key works, hasn't been tried, or ran out of credit a while ago. */
export function canUse(providerId: string): boolean {
  const h = healthOf(providerId);
  if (h !== 'no_credit') return h === 'works' || h === 'untested';
  return Date.now() - (noteFor(getProvider(providerId)!)?.at ?? 0) > RECHECK_CREDIT_MS;
}

/** `key` is the key the call used, which may have been replaced while it was under way. */
export function noteWorks(providerId: string, key?: string) {
  save(providerId, 'works', key);
}

export function noteFailure(providerId: string, err: unknown, key?: string) {
  const t = troubleOf(err);
  if (t === 'refused' || t === 'no_credit') save(providerId, t, key);
}

function save(providerId: string, state: Note['state'], key?: string) {
  const p = getProvider(providerId);
  if (!p || fingerprint(key) !== fingerprint(keyFor(p))) return;
  if (state !== 'no_credit' && healthOf(providerId) === state) return;
  setRaw('keyHealth', { ...notes(), [providerId]: { state, key: fingerprint(key), at: Date.now() } });
}

// Model names a company said it doesn't have. Kept in memory only: a restart asks again.
const unknown = new Set<string>();
export const noteUnknownModel = (ref: string) => void unknown.add(ref);
export const isUnknownModel = (ref: string) => unknown.has(ref);
export function forgetUnknownModels(providerId: string) {
  for (const r of unknown) if (r.startsWith(`${providerId}:`)) unknown.delete(r);
}
