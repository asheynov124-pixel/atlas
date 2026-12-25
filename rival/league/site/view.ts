// The only core-specific part of the broadcast: turns a match state into a plain picture of the city.
import * as C from '../engine/core.ts';
export interface LotView { owner: number; type: number; level: number; ground: number; people: number; income: number }
export interface CityView { cols: number; rows: number; lots: LotView[]; day: number; days: number; cash: number[]; debt: number[]; net: number[]; earn: number[]; price: number[]; hype: number[]; event: null | { good: boolean; lot: number; startsIn: number; endsIn: number }; news: { day: number; side: number; kind: string; lot: number; value: number }[] }
export const TYPES = ['empty', 'shop', 'housing', 'factory', 'tower']; // names of lot types; level runs 1..5
export const GROUND = ['land', 'water', 'park'];
export function view(s: C.State): CityView {
  return { cols: 8, rows: 8, lots: Array.from({ length: 64 }, (_, l) => ({ owner: s.owner[l], type: s.type[l], level: s.level[l], ground: s.terrain[l], people: s.pop[l], income: s.income[l] })), day: s.day, days: C.DAYS, cash: [...s.cash], debt: [...s.debt], net: [...s.net], earn: [...s.earn], price: [...s.price], hype: [...s.hype],
    event: s.evEnd > s.day && s.evType ? { good: s.evType === 1, lot: s.evLot, startsIn: Math.max(0, s.evStart - s.day), endsIn: s.evEnd - s.day } : null, news: s.log.map((e) => ({ day: e.d, side: e.s, kind: e.k, lot: e.lot, value: e.v })) };
}
export const start = (seed: number) => C.createMatch(seed);
export const advance = (s: C.State, a: number[], b: number[]) => C.step(s, [C.decodeAction(a), C.decodeAction(b)]) ?? s;
export const hash = C.hashState; export const observe = C.observe; export const result = C.result;
