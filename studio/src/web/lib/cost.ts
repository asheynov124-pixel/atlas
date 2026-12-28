import type { Estimate, EstimateKind } from '../../server/estimate';
import { dollars, money } from './api';

/** Nobody needs an estimate to the cent: to the nearest 5 cents, then 50 cents, then a dollar. */
export function roughly(usd: number): number {
  const step = usd < 1 ? 0.05 : usd < 10 ? 0.5 : 1;
  return Math.round(Math.round(usd / step) * step * 100) / 100;
}

export function costWords(e: Pick<Estimate, 'low' | 'high'>): string {
  if (e.high <= 0) return 'Free: it runs on your own computer';
  const low = roughly(e.low), high = roughly(e.high);
  if (high <= 0.05) return 'Probably costs less than 5 cents';
  if (low <= 0) return `Probably costs up to ${dollars(high)}`;
  return low === high ? `Probably costs about ${dollars(low)}` : `Probably costs ${dollars(low)} to ${dollars(high)}`;
}

const JOBS: Record<EstimateKind, string> = { build: 'new apps', plan: 'plans', research: 'searches of this kind', doc: 'documents of this kind', draft: 'agents', agent: 'runs', race: 'races' };

export function basisWords(what: EstimateKind, e: Pick<Estimate, 'from' | 'high' | 'changing'>): string {
  if (e.high <= 0) return '';
  return e.from ? `based on your last ${e.from} ${e.changing ? 'changes to your apps' : JOBS[what]}` : 'a typical figure, not from your own work yet';
}

/** What to know before starting, or null when there is enough for it. `raise` is about the month's limit. */
export function costWarning(what: EstimateKind, e: Estimate, limit?: number): { text: string; raise: boolean } | null {
  if (e.high <= 0) return null;
  if (e.left !== null && e.left <= 0) return { text: `This month’s limit is used up, so this can’t start until ${e.resetsOn}.`, raise: true };
  if (e.fits === 'no') return { text: `You have ${money(e.left)} left this month, so this would probably stop partway.`, raise: true };
  if (e.cutShort) return { text: what === 'race' ? `A race usually costs more than ${limit ? dollars(limit) : 'this limit'}, so it would probably stop partway.` : 'That is this agent’s own limit. It usually needs more, so it would probably stop partway.', raise: false };
  if (e.fits === 'maybe') return { text: `You have ${money(e.left)} left this month, which might not be enough.`, raise: true };
  return null;
}
