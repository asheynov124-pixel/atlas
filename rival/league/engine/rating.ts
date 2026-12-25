// Bradley-Terry strengths on the Elo scale, with bootstrap uncertainty. A pair of games on one seed with
// sides swapped would be resampled as one unit. On the city core the seats are proven identical, so each map is played once.
export interface G { a: string; b: string; winner: number; seed: number }
export interface Rating { id: string; elo: number; lo: number; hi: number; se: number; games: number; wins: number; draws: number; rankLo: number; rankHi: number; pTop: number }
function fit(ids: string[], W: Float64Array, iters = 400): Float64Array {
  const n = ids.length, p = new Float64Array(n).fill(1), tot = new Float64Array(n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) tot[i] += W[i * n + j];
  for (let t = 0; t < iters; t++) { let ch = 0;
    for (let i = 0; i < n; i++) { let d = 1 / (p[i] + 1), num = tot[i] + 0.5; for (let j = 0; j < n; j++) if (j !== i) { const g = W[i * n + j] + W[j * n + i]; if (g) d += g / (p[i] + p[j]); } const q = num / d; ch = Math.max(ch, Math.abs(Math.log(q / p[i]))); p[i] = q; }
    let m = 0; for (let i = 0; i < n; i++) m += Math.log(p[i]); m = Math.exp(m / n); for (let i = 0; i < n; i++) p[i] /= m; if (ch < 1e-5) break; }
  const e = new Float64Array(n); for (let i = 0; i < n; i++) e[i] = 1500 + 400 * Math.log10(p[i]); return e;
}
export function rate(games: G[], boots = 300, seed = 7): Rating[] {
  const ids = [...new Set(games.flatMap((g) => [g.a, g.b]))].sort(), n = ids.length, ix = new Map(ids.map((d, i) => [d, i]));
  const units = new Map<string, G[]>(); for (const g of games) { const k = [g.a, g.b].sort().join('|') + '|' + g.seed; (units.get(k) ?? units.set(k, []).get(k)!).push(g); }
  const byPair = new Map<string, G[][]>(); for (const [k, u] of units) { const p = k.split('|').slice(0, 2).join('|'); (byPair.get(p) ?? byPair.set(p, []).get(p)!).push(u); }
  const add = (W: Float64Array, g: G) => { const i = ix.get(g.a)!, j = ix.get(g.b)!; if (g.winner === 0) W[i * n + j]++; else if (g.winner === 1) W[j * n + i]++; else { W[i * n + j] += 0.5; W[j * n + i] += 0.5; } };
  const W = new Float64Array(n * n); games.forEach((g) => add(W, g)); const base = fit(ids, W);
  let r = seed; const rnd = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
  const S = ids.map(() => [] as number[]), R = ids.map(() => [] as number[]);
  for (let b = 0; b < boots; b++) { const X = new Float64Array(n * n); for (const us of byPair.values()) for (let k = 0; k < us.length; k++) us[Math.floor(rnd() * us.length)].forEach((g) => add(X, g)); const e = fit(ids, X, 120); const ord = [...e.keys()].sort((x, y) => e[y] - e[x]); ord.forEach((i, k) => R[i].push(k + 1)); e.forEach((v, i) => S[i].push(v)); }
  const q = (v: number[], p: number) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
  return ids.map((id, i) => { const s = S[i].slice().sort((a, b) => a - b), k = R[i].slice().sort((a, b) => a - b), m = s.reduce((a, b) => a + b, 0) / s.length, mine = games.filter((g) => g.a === id || g.b === id);
    return { id, elo: Math.round(base[i]), lo: Math.round(q(s, 0.025)), hi: Math.round(q(s, 0.975)), se: Math.round(Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0) / s.length)), games: mine.length, wins: mine.filter((g) => (g.a === id ? 0 : 1) === g.winner).length, draws: mine.filter((g) => g.winner < 0).length, rankLo: q(k, 0.025), rankHi: q(k, 0.975), pTop: R[i].filter((x) => x === 1).length / boots };
  }).sort((a, b) => b.elo - a.elo);
}
// Head to head with a 95% interval, treating each swapped pair as one observation.
export function duel(games: G[], x: string, y: string) {
  const u = new Map<number, number[]>(); for (const g of games) if ((g.a === x && g.b === y) || (g.a === y && g.b === x)) (u.get(g.seed) ?? u.set(g.seed, []).get(g.seed)!).push(g.winner < 0 ? 0.5 : (g.winner === 0) === (g.a === x) ? 1 : 0);
  const v = [...u.values()].map((a) => a.reduce((p, q) => p + q, 0) / a.length), m = v.reduce((p, q) => p + q, 0) / v.length, sd = Math.sqrt(v.reduce((p, q) => p + (q - m) ** 2, 0) / Math.max(1, v.length - 1) / v.length);
  return { rate: m, lo: Math.max(0, m - 1.96 * sd), hi: Math.min(1, m + 1.96 * sd), pairs: v.length };
}
