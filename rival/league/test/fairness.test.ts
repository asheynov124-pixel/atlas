// Is a match fair and repeatable?   node --test test/fairness.test.ts
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import * as C from '../engine/core.ts'; import { makeCity } from '../fast/city.ts'; import { play, replay } from '../engine/match.ts'; import { SandboxedBot } from '../engine/sandbox.ts';
const W = makeCity(), root = path.resolve(import.meta.dirname, '..');
const rng = (r: number) => () => { r = (r + 0x6D2B79F5) | 0; let t = Math.imul(r ^ (r >>> 15), 1 | r); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// Five kinds of manager. Each knows its own view only, never its seat.
type Mind = (obs: Float64Array) => number[];
function mind(kind: number, key: number): Mind { const R = rng(key), base = Array.from({ length: 16 }, () => R() * 2 - 1), w = Array.from({ length: 16 }, () => Array.from({ length: 6 }, () => [Math.floor(R() * 184), R() * 3 - 1.5]));
  return kind === 0 ? () => base : kind === 1 ? () => base.map(() => R() * 2.4 - 1.2) : kind === 2 ? (o) => w.map((q, i) => Math.max(-1, Math.min(1, q.reduce((s, [k, v]) => s + v * o[k], base[i])))) : kind === 3 ? () => base.map((v) => (v > 0 ? 1 : -1)) : () => base.map((v, i) => (i === 15 || i === 13 ? 1 : i === 14 ? -1 : v * 0.5)); }
test('swapping seats swaps the result exactly, on thousands of maps', () => {
  const R = rng(4242), log = [0, 1].map(() => new Float64Array(60 * 368)); let districts = 0, draws = 0, first = 0, days = 0; const N = +(process.env.MAPS ?? 2000);
  for (let m = 0; m < N; m++) {
    const seed = Math.floor(R() * 4294967296), k = [m % 5, Math.floor(R() * 5)], key = [R() * 1e9 | 0, R() * 1e9 | 0], end: any[] = [];
    for (const swap of [0, 1]) { const minds = [mind(k[0], key[0]), mind(k[1], key[1])]; W.start(seed); let d = 0, over = 0;
      while (!over) { W.see(0); W.see(1); for (const i of [0, 1]) { const seat = i ^ swap; log[swap].set(W.obs[seat], (d * 2 + i) * 184); W.act[seat].set(minds[i](W.obs[seat])); } over = W.day(); d++; }
      const w = W.winner(); end.push([w < 0 ? w : w ^ swap, W.earn(swap), W.earn(1 ^ swap), W.days(), W.byDistricts(), ...W.stats[swap], ...W.stats[1 ^ swap]]);
      if (!swap) { days += d; draws += +(w < 0); first += +(w === 0); districts += +W.byDistricts(); } else { const n = d * 368; for (let i = 0; i < n; i++) if (log[0][i] !== log[1][i]) assert.fail(`map ${seed}: day ${Math.floor(i / 368)}, number ${i % 184} of the view differs by seat`); } }
    assert.deepEqual(end[1], end[0], `map ${seed}`);
  }
  console.log(`${N} maps, ${days} days: result, money, statistics and every view equal after the swap; ${districts} early district wins, ${draws} draws, first manager won ${first}`); assert.ok(districts > 20);
});
test('same map and orders give the same hash; one changed order does not', () => {
  const R = rng(7), V = makeCity(); let moved = 0; const N = 100;
  for (let m = 0; m < N; m++) { const seed = Math.floor(R() * 4294967296), orders = Array.from({ length: 60 }, () => [0, 1].map(() => Array.from({ length: 16 }, () => R() * 2 - 1)));
    const go = (X: typeof W, o: number[][][]) => { X.start(seed); for (const d of o) { X.act[0].set(d[0]); X.act[1].set(d[1]); if (X.day()) break; } return X.hash(); };
    const h = go(W, orders); assert.equal(go(W, orders), h); assert.equal(go(V, orders), h); const o = structuredClone(orders); o[5][m & 1] = o[5][m & 1].map((v) => -v); if (go(W, o) !== h) moved++; }
  console.log(`${N} maps repeat exactly, also on a second engine; reversing one day's orders changed ${moved} hashes`); assert.ok(moved > N * 0.95);
});
test('100 recorded sandboxed matches of varied bots replay exactly on the real core', () => {
  // Three public bots, whatever evolution has bred, and twelve written here: fixed styles, noisy ones, and ones that react to what they see.
  const R = rng(99), kinds: Record<string, number> = {}, bots: [string, string][] = ['bots/public', 'evolved'].flatMap((d) => { const p = path.join(root, d); return fs.existsSync(p) ? fs.readdirSync(p).filter((f) => f.endsWith('.js')).sort().map((f): [string, string] => [f, fs.readFileSync(path.join(p, f), 'utf8')]) : []; });
  for (let k = 0; k < 12; k++) { const v = JSON.stringify(Array.from({ length: 16 }, () => +(R() * 2 - 1).toFixed(3))), w = JSON.stringify(Array.from({ length: 48 }, (_, i) => i % 3 < 2 ? Math.floor(R() * 184) : +(R() * 4 - 2).toFixed(3)));
    bots.push([`made${k}`, `function createBot(info) { const v = ${v}, w = ${w}; let s = info.seed >>> 0, day = 0; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
      return { act(o) { day++; return v.map((x, i) => ${['x', 'x + rnd() - 0.5', 'x + w[3 * i + 2] * (o[w[3 * i]] - o[w[3 * i + 1]])', 'day < 30 ? x : -DMath.tanh(x + rnd() * o[w[3 * i]])'][k % 4]}); } }; }`]); }
  let errors = 0, changing = 0, decided = 0; const mk = () => bots.map(([id, src]) => new SandboxedBot(id, src)), A = mk(), B = mk(), n = bots.length;
  const pairs = bots.flatMap((_, i) => bots.map((_, j) => [i, j])).filter(([i, j]) => i !== j).map((p) => ({ p, k: R() })).sort((x, y) => x.k - y.k).map((x) => x.p);
  for (let m = 0; m < 100; m++) { const [i, j] = pairs[m % pairs.length], seed = Math.floor(R() * 4294967296), o = play(A[i], B[j], seed, { record: true }); errors += o.errors[0] + o.errors[1]; kinds[o.reason] = (kinds[o.reason] ?? 0) + 1; decided += +(o.winner >= 0); changing += +(new Set(o.acts!.map((d) => JSON.stringify(d))).size > 1);
    const { hash, state } = replay(seed, JSON.parse(JSON.stringify(o.acts))); assert.equal(hash, o.hash, `${o.a} v ${o.b} on ${seed}`); assert.deepEqual([...state.earn], o.score); if (o.reason !== 'clock') { assert.equal(state.winner, o.winner); assert.ok(state.over); assert.equal(!!C.result(state).byDistricts, o.reason === 'districts'); } }
  console.log(`100 matches of ${n} bots equal by hash, money and winner; endings ${JSON.stringify(kinds)}; orders changed during the match in ${changing}; bot errors ${errors}`); assert.equal(errors, 0); assert.ok(decided >= 95 && changing >= 75);
});
test('seats are equal for sandboxed bots; only the private dice (info.seed) depend on the seat', () => {
  const src = (n: string) => fs.readFileSync(path.join(root, 'bots/public', n + '.js'), 'utf8'), R = rng(5), make = (n: string) => [new SandboxedBot(n, src(n)), new SandboxedBot(n, src(n))], S = make('steady'), Q = make('reader');
  for (let m = 0; m < 60; m++) { const seed = Math.floor(R() * 4294967296), x = play(S[0], Q[1], seed), y = play(Q[0], S[1], seed); if (/clock/.test(x.reason + y.reason)) continue; assert.deepEqual([...y.score].reverse(), x.score); assert.equal(y.winner < 0 ? y.winner : 1 - y.winner, x.winner); }
});
