// Fast exact duel engine (WebAssembly). One instance plays one match at a time.
import fs from 'node:fs';
const bytes = fs.readFileSync(new URL('./city.wasm', import.meta.url)); const mod = new WebAssembly.Module(bytes);
export const MAXP = 12000;
export const paramCount = (nIn: number, nHid: number) => 16 + nIn * 16 + nHid + nIn * nHid + nHid * 16;
export function makeCity() {
  const x = new WebAssembly.Instance(mod, {}).exports as any, buf = x.memory.buffer;
  const f = (p: number, n: number) => new Float64Array(buf, p, n);
  const obs = [f(x.pObs(), 184), f(x.pObs() + 184 * 8, 184)], act = [f(x.pAct(), 16), f(x.pAct() + 128, 16)], stats = [f(x.pStats(), 40), f(x.pStats() + 320, 40)];
  const h = new Uint32Array(buf, x.pHash(), 2), shape = [0, 1, 2, 3, 4, 5, 6, 7], gen = shape.map((s) => f(x.pGen(s), MAXP)); const nin = new Int32Array(buf, x.pShape(), 8);
  // NIN and NHID are separate arrays; find NHID through a probe-free export of the pair.
  const nhid = new Int32Array(buf, x.pHid(), 8);
  return { obs, act, stats, start: (seed: number) => x.start(seed | 0), see: (s: number) => x.see(s), day: () => x.day() as number, over: () => x.winner() !== -2, winner: () => x.winner() as number, earn: (s: number) => x.earn(s) as number, days: () => x.days() as number, byDistricts: () => !!x.bydist(),
    hash: () => { x.hash(); return h[0].toString(16).padStart(8, '0') + h[1].toString(16).padStart(8, '0'); },
    /** Put a policy network (nIn 34 or 194 inputs, nHid hidden) in one of eight slots. */
    load: (slot: number, g: ArrayLike<number>, nIn: number, nHid: number) => { gen[slot].set(g as any); nin[slot] = nIn; nhid[slot] = nHid; },
    think: (side: number, slot: number) => x.think(side, slot), duel: (seed: number, a: number, b: number) => x.duel(seed | 0, a, b) as number };
}
export type City = ReturnType<typeof makeCity>;
