import { getSettings, type Settings } from '../settings.js';
import { aiName, allProviders, companyOf, getProvider, parseModelRef, PRESETS } from './providers.js';
import { canUse, healthOf, isUnknownModel } from './health.js';

/**
 * Which AI does the work. The owner's saved choice always comes first; when that company's key
 * is refused, out of credit or missing, work moves to a company that does work. Only the call
 * changes, never the saved choice, so it moves back as soon as the key is fixed.
 */
export type Strength = 'coding' | 'strong' | 'fast';

const ORDER = ['openai', 'google', 'xai', 'anthropic'];
const SMALL = /mini|nano|flash|haiku|lite|fast/i;
const NOT_CHAT = /embed|image|imagen|veo|tts|audio|live|aqa|robotics|moderation|whisper|search|computer-use/i;

/** What Settings (or the caller) asked for, before any switching. */
export function chosenModel(roleOrRef: string | undefined, fallbackRole: keyof Settings['models'] = 'default'): string {
  const s = getSettings();
  if (roleOrRef && roleOrRef.includes(':')) return roleOrRef;
  if (roleOrRef && (s.models as any)[roleOrRef]) return (s.models as any)[roleOrRef];
  return s.models[fallbackRole];
}

/** Resolve a role ("build", "fast"…) or a literal "provider:model" to the model that should do the work now. */
export function resolveModel(roleOrRef: string | undefined, fallbackRole: keyof Settings['models'] = 'default'): string {
  const chosen = chosenModel(roleOrRef, fallbackRole);
  if (!getSettings().autoSwitch) return chosen;
  const pid = parseModelRef(chosen).provider;
  if (!getProvider(pid)) return chosen;
  const want = roleOrRef === 'build' ? 'coding' : roleOrRef === 'fast' ? 'fast' : strengthOf(chosen);
  if (!canUse(pid)) return otherCompany(chosen, { want }) ?? chosen;
  return isUnknownModel(chosen) ? (otherModel(chosen, want) ?? chosen) : chosen;
}

/** The checker for a writer, moved to a third company if switching would leave one company checking its own work. */
export function resolveVerifier(writerRef: string, verifierRef: string): string {
  const verifier = resolveModel(verifierRef);
  const writer = resolveModel(writerRef);
  if (companyOf(writer) !== companyOf(verifier) || companyOf(chosenModel(writerRef)) === companyOf(chosenModel(verifierRef))) return verifier;
  return otherCompany(verifier, { avoid: [companyOf(writer)] }) ?? verifier;
}

function strengthOf(ref: string): Strength {
  const { provider, model } = parseModelRef(ref);
  const tags = getProvider(provider)?.models.find((m) => m.id === model)?.tags;
  if (tags ? tags.includes('cheap') : SMALL.test(model)) return 'fast';
  return tags?.includes('coding') && !tags.includes('reasoning') ? 'coding' : 'strong';
}

/** Companies with a usable key, known-good ones first, one entry per company. */
export function usableProviders(): string[] {
  const rank = (id: string) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);
  return allProviders()
    .filter((p) => (p.kind === 'mock' || p.keyName) && canUse(p.id))
    // Endpoints the owner added could be anything, so they only count once they've answered.
    .filter((p) => p.kind === 'mock' || PRESETS.some((x) => x.id === p.id) || healthOf(p.id) === 'works')
    .sort((a, b) => Number(a.kind === 'mock') - Number(b.kind === 'mock') || Number(healthOf(b.id) === 'works') - Number(healthOf(a.id) === 'works') || rank(a.id) - rank(b.id))
    .map((p) => p.id);
}

/** The best listed model of one company for a job, preferring names its live list confirms. */
export function modelFor(providerId: string, want: Strength, exclude?: string): string | null {
  const p = getProvider(providerId);
  if (!p) return null;
  const live = getSettings().modelLists[providerId];
  const usable = p.models.filter((m) => `${providerId}:${m.id}` !== exclude && !isUnknownModel(`${providerId}:${m.id}`) && (m.tags || !NOT_CHAT.test(m.id)));
  const confirmed = live?.length ? usable.filter((m) => live.includes(m.id)) : usable;
  const pool = confirmed.length ? confirmed : usable;
  const tag = want === 'strong' ? 'reasoning' : want;
  const pick = pool.find((m) => m.tags?.includes(tag)) ?? pool.find((m) => SMALL.test(m.id) === (want === 'fast')) ?? pool[0];
  return pick ? `${providerId}:${pick.id}` : null;
}

/** Another listed model from the same company. */
export function otherModel(ref: string, want = strengthOf(ref)): string | null {
  return modelFor(parseModelRef(ref).provider, want, ref);
}

/** A comparable model from a different, working company, or null when there is none. */
export function otherCompany(ref: string, opts: { want?: Strength; avoid?: string[] } = {}): string | null {
  const skip = new Set([companyOf(ref), ...(opts.avoid ?? [])]);
  for (const pid of usableProviders()) {
    const m = modelFor(pid, opts.want ?? strengthOf(ref));
    if (m && pid !== parseModelRef(ref).provider && !skip.has(companyOf(m))) return m;
  }
  return null;
}

/** Tells the owner that another AI stepped in, or null when his choice did the work. */
export function switchNote(chosen: string, used: string): string | null {
  if (companyOf(chosen) === companyOf(used)) return null;
  return `${aiName(chosen)} isn't working right now, so ${aiName(used)} is doing this instead.`;
}
