import * as C from './core.ts';
import { SandboxedBot } from './sandbox.ts'; import { makeCity } from '../fast/city.ts';
export interface Outcome { a: string; b: string; seed: number; winner: number; score: number[]; reason: string; days: number; hash: string; ms: number[]; errors: number[]; flips?: number; hole?: number; lastFlip?: number; stats?: number[][]; acts?: number[][][] }
// A chess clock instead of a stopwatch on every move: thinking hard once is allowed, stalling is not.
export const CLOCK_MS_PER_DECISION = 1, CLOCK_GRACE_MS = 100;
const cpu = (process as any).threadCpuUsage ? () => { const u = (process as any).threadCpuUsage(); return (u.user + u.system) / 1000; } : () => performance.now();
export const mix32 = (x: number) => { x = Math.imul(x ^ (x >>> 16), 0x7feb352d); x = Math.imul(x ^ (x >>> 15), 0x846ca68b); return (x ^ (x >>> 16)) >>> 0; };
const W = makeCity(); // the exact fast copy; every highlight is replayed on the real core as well
export function play(A: SandboxedBot, B: SandboxedBot, seed: number, opt: { record?: boolean; mark?: (side: number) => void } = {}): Outcome {
  W.start(seed); const bots = [A, B], out = [new Array(C.ACTION_LEN).fill(0), new Array(C.ACTION_LEN).fill(0)], ms = [0, 0];
  const acts: number[][][] = []; const budget = C.DECISIONS * CLOCK_MS_PER_DECISION + CLOCK_GRACE_MS; let over = false, forfeit = -1;
  for (let i = 0; i < 2; i++) { opt.mark?.(i); const t = cpu(); bots[i].start(mix32(seed ^ (0x51ed270b + i * 0x2545f491))); ms[i] += cpu() - t; }
  while (!over && forfeit < 0) {
    W.see(0); W.see(1);
    opt.mark?.(0); let t = cpu(); A.act(W.obs[0], out[0]); let u = cpu(); ms[0] += u - t; opt.mark?.(1); B.act(W.obs[1], out[1]); ms[1] += cpu() - u; opt.mark?.(-1);
    if (ms[0] > budget) forfeit = 0; else if (ms[1] > budget) forfeit = 1;
    if (opt.record) acts.push([out[0].slice(), out[1].slice()]);
    W.act[0].set(out[0]); W.act[1].set(out[1]); over = !!W.day();
  }
  const winner = forfeit >= 0 ? 1 - forfeit : W.winner(), S = W.stats;
  return { a: A.id, b: B.id, seed, winner, flips: S[0][33], lastFlip: S[0][32], hole: winner < 0 ? 0 : +S[winner][34].toFixed(3), score: [W.earn(0), W.earn(1)], reason: forfeit >= 0 ? 'clock' : W.byDistricts() ? 'districts' : winner < 0 ? 'draw' : 'money', days: W.days(), hash: W.hash(), ms, errors: [A.errors, B.errors], stats: [Array.from(S[0]), Array.from(S[1])], ...(opt.record ? { acts } : {}) };
}
/** Replays recorded orders on the studio's own core. */
export function replay(seed: number, acts: number[][][]): { hash: string; state: C.State } {
  const s = C.createMatch(seed); for (const x of acts) C.step(s, x); return { hash: C.hashState(s), state: s };
}
