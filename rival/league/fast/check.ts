// Proof that the fast copy is the same game: replays matches in rival/core and here, comparing the full hash,
// both observations and the result on every single day.   node fast/check.ts [matches=300]
import * as C from '../../core/index.ts'; import { makeCity } from './city.ts';
const n = +(process.argv[2] ?? 300), W = makeCity(); let r = 12345; const R = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
const cpu = () => { const u = (process as any).threadCpuUsage(); return (u.user + u.system) / 1000; };
let days = 0, kinds: Record<number, number> = {}, tc = 0, tw = 0, dist = 0;
for (let m = 0; m < n; m++) {
  const seed = (R() * 4294967296) | 0, s = C.createMatch(seed); W.start(seed); const mode = m % 5; const A = [0, 1].map(() => Array.from({ length: 16 }, () => R() * 2 - 1));
  while (!s.over) {
    const acts = [0, 1].map((k) => mode === 0 ? A[k] : mode === 1 ? A[k].map(() => R() * 2.4 - 1.2) : mode === 2 ? Array.from((k ? C.reader : C.steady)(s, k)) : mode === 3 ? (k ? Array.from(C.showman(s, k)) : A[0]) : A[k].map((v, i) => i === 15 ? 1 : i === 14 ? -1 : i === 13 ? 1 : v * 0.5));
    for (const k of [0, 1]) { W.see(k); const o = C.observe(s, k); for (let i = 0; i < 184; i++) if (o[i] !== W.obs[k][i]) throw new Error(`observation differs: match ${m} day ${s.t / 240} side ${k} number ${i}: ${o[i]} ${W.obs[k][i]}`); W.act[k].set(acts[k]); }
    let t = cpu(); C.step(s, acts); let u = cpu(); tc += u - t; const over = W.day(); tw += cpu() - u; days++;
    if (W.hash() !== C.hashState(s) || !!over !== s.over) throw new Error(`state differs: match ${m} seed ${seed} mode ${mode} day ${s.t / 240}`);
  }
  if (W.winner() !== s.winner || W.earn(0) !== s.earn[0]) throw new Error('result differs'); if (C.result(s).byDistricts) dist++;
  for (const e of s.log) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
}
console.log(`identical: ${n} matches, ${days} days, every day's hash and observations equal; ${dist} early district wins; event kinds seen ${JSON.stringify(kinds)}; core ${(tc / n).toFixed(1)} ms of CPU, fast ${(tw / n).toFixed(2)} ms a match`);
