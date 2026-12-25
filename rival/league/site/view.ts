// The only core-specific part of the broadcast: the studio's city core as a plain picture.
import * as C from '../../core/index.ts';
export const COLS = 12, ROWS = 10, DAYS = 60, TYPES = C.TYPES, DISTRICTS = C.DISTRICTS, BRIDGES = [1, 4, 7, 10]; // river between rows 4 and 5
/** tier = floor(level/10): output doubles every tier. rows 0-4 and 5-9 are the two banks. rate = money per second. */
export interface Plot { p: number; owner: number; type: number; level: number; tier: number; trouble: number; rate: number; walkers: number; district: number; unvisited: boolean; locked: boolean }
export interface News { day: number; kind: 'built' | 'grew' | 'takeover' | 'fire' | 'renovated' | 'bid' | 'contested' | 'district' | 'result'; side: number; plot: number; type: number; amount: number }
export interface CityView { day: number; over: boolean; plots: Plot[]; streets: number[][]; cash: number[]; earned: number[]; income: number[]; plotsHeld: number[]; districtsLed: number[]; districtLeader: number[]; hold: number[]; bids: ({ plot: number; cost: number } | null)[]; runners: { side: number; stops: number[] }[] }
const KINDS = ['built', 'grew', 'takeover', 'fire', 'renovated', 'bid', 'contested', 'district', 'result'] as const;
export const start = (seed: number) => C.createMatch(seed);
/** One day. Returns only that day's news. */
export function advance(s: C.State, a: ArrayLike<number>, b: ArrayLike<number>): News[] { s.log.length = 0; C.step(s, [a, b]); return s.log.map((e) => ({ day: e.day, kind: KINDS[e.kind], side: e.side, plot: e.p, type: e.type, amount: e.amount })); }
export function view(s: C.State): CityView {
  const lead = Array.from({ length: 8 }, () => [0, 0]); for (let p = 0; p < C.N; p++) if (s.own[p] >= 0) lead[s.map.dis[p]][s.own[p]] += s.rate[p];
  return { day: s.t / 240, over: s.over, plots: Array.from({ length: C.N }, (_, p) => ({ p, owner: s.own[p], type: s.ty[p], level: s.lv[p], tier: Math.floor(s.lv[p] / 10), trouble: s.trb[p], rate: s.rate[p], walkers: s.V[p], district: s.map.dis[p], unvisited: s.own[p] >= 0 && s.t - s.vis[p] >= 240, locked: s.lock[p] > s.t })), streets: s.map.edges, cash: [...s.cash], earned: [...s.earn], income: [C.income(s, 0), C.income(s, 1)], plotsHeld: [...s.cnt], districtsLed: C.districts(s), districtLeader: lead.map(([a, b]) => a > b ? 0 : b > a ? 1 : -1), hold: [...s.hold], bids: s.bid.map((b) => b ? { plot: b.p, cost: b.c } : null), runners: s.run.flatMap((r, side) => r.map((q) => ({ side, stops: [...q.stops] }))) };
}
export const hash = C.hashState, observe = (s: C.State, side: number) => Array.from(C.observe(s, side)), result = C.result;
