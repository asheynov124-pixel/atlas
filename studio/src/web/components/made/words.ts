import type { Made, MadeKind } from '../../../server/library';

export type Filter = 'all' | 'app' | 'race' | 'research' | 'doc' | 'agent' | 'other';
export type Order = 'new' | 'cost';

export const FILTERS: { id: Filter; label: string; kinds: MadeKind[] | null }[] = [
  { id: 'all', label: 'Everything', kinds: null },
  { id: 'app', label: 'Apps', kinds: ['app'] },
  { id: 'race', label: 'Races', kinds: ['race'] },
  { id: 'research', label: 'Research', kinds: ['research'] },
  { id: 'doc', label: 'Documents', kinds: ['doc'] },
  { id: 'agent', label: 'Agents', kinds: ['agent'] },
  { id: 'other', label: 'Other', kinds: ['lab', 'house', 'trade', 'forecast', 'mail', 'test', 'gone'] },
];

export function pick(items: Made[], filter: Filter, order: Order, search: string): Made[] {
  const kinds = FILTERS.find((f) => f.id === filter)?.kinds ?? null;
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (m: Made) => `${m.name} ${m.detail ?? ''} ${m.what}`.toLowerCase();
  const list = items.filter((m) => (!kinds || kinds.includes(m.kind)) && words.every((w) => hay(m).includes(w)));
  return order === 'cost' ? list.sort((a, b) => b.spentUsd - a.spentUsd || b.at - a.at) : list.sort((a, b) => b.at - a.at);
}

/** Filters with nothing behind them are left out. */
export const filtersFor = (items: Made[]) => FILTERS.filter((f) => !f.kinds || items.some((m) => f.kinds!.includes(m.kind)));

export const STATES: Record<NonNullable<Made['state']>, string> = { working: 'working', paused: 'paused', failed: 'didn’t finish' };

/** What this month's money went on, biggest first, with the small ones added together. */
export function monthTop(items: Made[], most = 6): { items: Made[]; rest: { count: number; usd: number } | null } {
  const paid = items.filter((m) => m.monthUsd >= 0.005).sort((a, b) => b.monthUsd - a.monthUsd);
  const rest = paid.slice(most);
  return { items: paid.slice(0, most), rest: rest.length ? { count: rest.length, usd: rest.reduce((t, m) => t + m.monthUsd, 0) } : null };
}
