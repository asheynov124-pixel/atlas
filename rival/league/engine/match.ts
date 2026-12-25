import * as C from './core.ts';
import { SandboxedBot } from './sandbox.ts';
export interface Outcome { a: string; b: string; seed: number; winner: number; score: number[]; reason: string; days: number; hash: string; ms: number[]; errors: number[]; flips?: number; hole?: number; lastFlip?: number; acts?: number[][][] }
// A chess clock instead of a stopwatch on every move: thinking hard once is allowed, stalling is not.
export const CLOCK_MS_PER_DECISION = 2, CLOCK_GRACE_MS = 150;
const cpu = (process as any).threadCpuUsage ? () => { const u = (process as any).threadCpuUsage(); return (u.user + u.system) / 1000; } : () => performance.now();
export const mix32 = (x: number) => { x = Math.imul(x ^ (x >>> 16), 0x7feb352d); x = Math.imul(x ^ (x >>> 15), 0x846ca68b); return (x ^ (x >>> 16)) >>> 0; };
export function play(A: SandboxedBot, B: SandboxedBot, seed: number, opt: { record?: boolean; mark?: (side: number) => void; onState?: (s: any) => void } = {}): Outcome {
  let s = C.createMatch(seed); const bots = [A, B], out = [new Array(C.ACTION_LEN).fill(0), new Array(C.ACTION_LEN).fill(0)], ms = [0, 0];
  const acts: number[][][] = []; const budget = C.DECISIONS * CLOCK_MS_PER_DECISION + CLOCK_GRACE_MS; let days = 0, forfeit = -1; let lead = 0, flips = 0, lastFlip = 0; const hole = [0, 0];
  for (let i = 0; i < 2; i++) { opt.mark?.(i); bots[i].start(mix32(seed ^ (0x51ed270b + i * 0x2545f491))); }
  opt.onState?.(s);
  while (!C.result(s).done && forfeit < 0) {
    const o0 = C.observe(s, 0), o1 = C.observe(s, 1);
    opt.mark?.(0); let t = cpu(); A.act(o0, out[0]); let u = cpu(); ms[0] += u - t; opt.mark?.(1); B.act(o1, out[1]); ms[1] += cpu() - u; opt.mark?.(-1);
    if (ms[0] > budget) forfeit = 0; else if (ms[1] > budget) forfeit = 1;
    if (opt.record) acts.push([out[0].slice(), out[1].slice()]);
    s = C.step(s, [C.decodeAction(out[0]), C.decodeAction(out[1])]) ?? s; days++;
    { const q = C.result(s).score, t = Math.abs(q[0]) + Math.abs(q[1]) || 1, d = (q[0] - q[1]) / t; if (-d > hole[0]) hole[0] = -d; if (d > hole[1]) hole[1] = d; const n = d > 0.01 ? 1 : d < -0.01 ? -1 : lead; if (n !== lead) { if (lead) { flips++; lastFlip = days; } lead = n; } }
    opt.onState?.(s);
  }
  const r = C.result(s);
  const winner = forfeit >= 0 ? 1 - forfeit : r.winner;
  return { a: A.id, b: B.id, seed, winner, flips, lastFlip, hole: winner < 0 ? 0 : +hole[winner].toFixed(3), score: [r.score[0], r.score[1]], reason: forfeit >= 0 ? 'clock' : r.reason, days, hash: C.hashState(s), ms, errors: [A.errors, B.errors], ...(opt.record ? { acts } : {}) };
}
export function replay(seed: number, acts: number[][][]): { hash: string; state: any } {
  let s = C.createMatch(seed); for (const [x, y] of acts) s = C.step(s, [C.decodeAction(x), C.decodeAction(y)]) ?? s; return { hash: C.hashState(s), state: s };
}
