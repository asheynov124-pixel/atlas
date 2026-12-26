// Bradley-Terry strengths on the Elo scale. Seats are proven identical, so each map is played once per pairing.
// Uncertainty: 1) every map gets a random weight (Bayesian bootstrap), the same one in all pairings that used it, because a
// round plays every pairing on the same maps; 2) every bot has one imaginary game against an average bot, half won and half lost,
// whose weight is also random. The second part is why a 60-0 record gets a wide interval and not a zero-width one.
export interface G { a: string; b: string; winner: number; seed: number }
export interface Rating { id: string; elo: number; lo: number; hi: number; se: number; games: number; wins: number; draws: number; rankLo: number; rankHi: number; pTop: number }
const ELO = 400 / Math.LN10;
// Most likely strengths by Newton's method (natural-log scale, mean 0). gw, gl: weight of the imaginary win and loss. x: starting point.
function fit(n: number, W: Float64Array, gw: Float64Array, gl: Float64Array, x0?: Float64Array): Float64Array {
  let x = x0 ? x0.slice() : new Float64Array(n); const H = new Float64Array(n * n), s = new Float64Array(n), l1 = (d: number) => d > 0 ? Math.log1p(Math.exp(-d)) : Math.log1p(Math.exp(d)) - d; // -log P(win)
  const cost = (v: Float64Array) => { let c = 0; for (let i = 0; i < n; i++) { c += gw[i] * l1(v[i]) + gl[i] * l1(-v[i]); for (let j = 0; j < n; j++) { const w = W[i * n + j]; if (w) c += w * l1(v[i] - v[j]); } } return c; };
  let c = cost(x);
  for (let t = 0; t < 60; t++) {
    H.fill(0);
    for (let i = 0; i < n; i++) { const p = 1 / (1 + Math.exp(-x[i])); s[i] = gw[i] * (1 - p) - gl[i] * p; H[i * n + i] = (gw[i] + gl[i]) * p * (1 - p) + 1e-9; }
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) { const a = W[i * n + j], b = W[j * n + i]; if (!a && !b) continue; const p = 1 / (1 + Math.exp(x[j] - x[i])), g = a * (1 - p) - b * p, h = (a + b) * p * (1 - p); s[i] += g; s[j] -= g; H[i * n + i] += h; H[j * n + j] += h; H[i * n + j] -= h; }
    for (let j = 0; j < n; j++) for (let i = j; i < n; i++) { let v = H[i * n + j]; for (let k = 0; k < j; k++) v -= H[i * n + k] * H[j * n + k]; H[i * n + j] = i === j ? Math.sqrt(Math.max(v, 1e-12)) : v / H[j * n + j]; }
    for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) s[i] -= H[i * n + k] * s[k]; s[i] /= H[i * n + i]; }
    for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) s[i] -= H[k * n + i] * s[k]; s[i] /= H[i * n + i]; }
    let big = 0; for (let i = 0; i < n; i++) big = Math.max(big, Math.abs(s[i])); if (big < 1e-4) break;
    let k = Math.min(1, 3 / big), y = x, d = c; for (let h = 0; h < 30; h++, k /= 2) { y = x.map((v, i) => v + k * s[i]); d = cost(y); if (d <= c) break; }
    if (!(d <= c)) break; x = y; c = d;
  }
  let m = 0; for (const v of x) m += v / n; return x.map((v) => v - m);
}
export function rate(games: G[], boots = 300, seed = 7): Rating[] {
  const ids = [...new Set(games.flatMap((g) => [g.a, g.b]))].sort(), n = ids.length, ix = new Map(ids.map((d, i) => [d, i])), maps = new Map<number, number>();
  const N = games.length, I = new Int32Array(N), J = new Int32Array(N), M = new Int32Array(N), V = new Float64Array(N);
  games.forEach((g, k) => { I[k] = ix.get(g.a)!; J[k] = ix.get(g.b)!; if (!maps.has(g.seed)) maps.set(g.seed, maps.size); M[k] = maps.get(g.seed)!; V[k] = g.winner === 0 ? 1 : g.winner === 1 ? 0 : 0.5; });
  const table = (w: Float64Array) => { const W = new Float64Array(n * n); for (let k = 0; k < N; k++) { const q = w[M[k]]; W[I[k] * n + J[k]] += q * V[k]; W[J[k] * n + I[k]] += q * (1 - V[k]); } return W; };
  const half = new Float64Array(n).fill(0.5), base = fit(n, table(new Float64Array(maps.size).fill(1)), half, half);
  let r = seed; const rnd = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return (r + 0.5) / 4294967296; };
  const gamma = () => Math.max(1e-3, -Math.log(rnd()) * Math.cos(2 * Math.PI * rnd()) ** 2); // Gamma(1/2), mean 1/2
  const S = ids.map(() => [] as number[]), R = ids.map(() => [] as number[]);
  for (let b = 0; b < boots; b++) { const e = fit(n, table(new Float64Array(maps.size).map(() => -Math.log(rnd()))), half.map(gamma), half.map(gamma), base); const ord = [...e.keys()].sort((x, y) => e[y] - e[x]); ord.forEach((i, k) => R[i].push(k + 1)); e.forEach((v, i) => S[i].push(1500 + ELO * v)); }
  const q = (v: number[], p: number) => { const k = Math.max(1, Math.floor(Math.min(p, 1 - p) * (v.length + 1))); return v[p < 0.5 ? k - 1 : v.length - k]; };
  const K = maps.size, wide = Math.sqrt((K + 1) / Math.max(1, K - 1)); // random weights understate the spread a little when maps are few
  const played = new Int32Array(n), wins = new Int32Array(n), draws = new Int32Array(n); for (let k = 0; k < N; k++) { played[I[k]]++; played[J[k]]++; if (V[k] === 1) wins[I[k]]++; else if (V[k] === 0) wins[J[k]]++; else { draws[I[k]]++; draws[J[k]]++; } }
  return ids.map((id, i) => { const mid = q(S[i].slice().sort((a, b) => a - b), 0.5), s = S[i].map((v) => mid + wide * (v - mid)).sort((a, b) => a - b), k = R[i].slice().sort((a, b) => a - b), m = s.reduce((a, b) => a + b, 0) / s.length;
    return { id, elo: Math.round(1500 + ELO * base[i]), lo: Math.round(q(s, 0.025)), hi: Math.round(q(s, 0.975)), se: Math.round(Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0) / s.length)), games: played[i], wins: wins[i], draws: draws[i], rankLo: q(k, 0.025), rankHi: q(k, 0.975), pTop: R[i].filter((x) => x === 1).length / boots };
  }).sort((a, b) => b.elo - a.elo);
}
/** Wilson interval for a win rate p over n maps. Never zero-width, not even at 100%. */
export function wilson(p: number, n: number, z = 1.96): [number, number] { if (!n) return [0, 1]; const d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d; return [Math.max(0, c - h), Math.min(1, c + h)]; }
const units = (games: G[], x: string, y: string) => { const u = new Map<number, number[]>(); for (const g of games) if ((g.a === x && g.b === y) || (g.a === y && g.b === x)) (u.get(g.seed) ?? u.set(g.seed, []).get(g.seed)!).push(g.winner < 0 ? 0.5 : (g.winner === 0) === (g.a === x) ? 1 : 0); return [...u.values()].map((a) => a.reduce((p, q) => p + q, 0) / a.length); };
// Head to head with a 95% interval for one look at one pairing, each map one observation.
export function duel(games: G[], x: string, y: string) { const v = units(games, x, y), m = v.length ? v.reduce((p, q) => p + q, 0) / v.length : 0.5, [lo, hi] = wilson(m, v.length); return { rate: m, lo, hi, pairs: v.length }; }
/** Circles: A beats B beats C beats A, every step with its 95% interval above one half. One ladder of ratings cannot show these. */
export function circles(games: G[], ids: string[]): string[][] {
  const by = new Map<string, G[]>(); for (const g of games) { const k = g.a < g.b ? g.a + '|' + g.b : g.b + '|' + g.a; (by.get(k) ?? by.set(k, []).get(k)!).push(g); }
  const beats = new Map(ids.map((a) => [a, ids.filter((b) => a !== b && duel(by.get(a < b ? a + '|' + b : b + '|' + a) ?? [], a, b).lo > 0.5)])), out = new Map<string, string[]>();
  for (const a of ids) for (const b of beats.get(a)!) { // the shortest way back from b to a closes the circle
    const from = new Map<string, string>([[b, '']]), todo = [b]; while (todo.length && !from.has(a)) { const c = todo.shift()!; for (const d of beats.get(c)!) if (!from.has(d)) { from.set(d, c); todo.push(d); } }
    if (!from.has(a)) continue; const c: string[] = []; for (let k = from.get(a)!; k; k = from.get(k)!) c.unshift(k); c.unshift(a); const k = c.indexOf(c.slice().sort()[0]), t = [...c.slice(k), ...c.slice(0, k)]; out.set(t.join('|'), t); }
  return [...out.values()];
}
/** May we say the leader is really the best, though we look after every round and pick the leader by its results?
 * It must beat every other live bot head to head. Each pairing keeps a betting score against "these two are equal"; the chance that
 * such a score EVER passes 1/a is at most a, however often one looks. The shares a of all pairings add up to at most alpha: the t-th
 * entrant ever registered (order) brings t-1 pairings with alpha/(t(t-1)(t-1)) each. */
export function leadCall(games: G[], x: string, live: string[], order: string[], alpha = 0.05): { real: boolean; open: string[] } {
  const open = live.filter((y) => { if (y === x) return false; const v = units(games, x, y), w = v.filter((p) => p > 0.5).length, l = v.filter((p) => p < 0.5).length, A = 2, t = Math.max(2, order.indexOf(x) + 1, order.indexOf(y) + 1);
    let e = (w + l) * Math.LN2; for (let i = 0; i < w; i++) e += Math.log(A + i); for (let i = 0; i < l; i++) e += Math.log(A + i); for (let i = 0; i < w + l; i++) e -= Math.log(2 * A + i);
    return !(w > l && e >= Math.log(t * (t - 1) * (t - 1) / alpha)); });
  return { real: live.length > 1 && !open.length, open };
}
