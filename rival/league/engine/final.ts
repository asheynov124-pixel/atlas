// The final. Ratings are looked at after every round and the leader is picked by its results, so they cannot crown anyone.
// This can: fresh secret maps nobody has seen, a number of maps fixed before the first one is played, one look at the end.
//   node engine/final.ts A B [C ...] [maps=600]      ids from the registry, e.g. meridian.v3; THREADS=1; writes data/<core>/final.json
// Every pairing gets an exact (Clopper-Pearson) interval on its decided maps, widened for the number of pairings. Verdict "real" if
// the interval excludes 50%, else "tie". Playing finals until one says "real" does not help: the k-th final started on a core gets
// error budget 0.05/(k(k+1)), so all finals together raise a false "real" at most 5% of the time. Unfinished finals count too.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import type { Job } from './pool.ts';
// P(X <= k) for X ~ Binomial(n, p)
function cdf(k: number, n: number, p: number): number { if (k < 0) return 0; if (k >= n) return 1; if (p <= 0) return 1; if (p >= 1) return 0; let c = 0, s = 0; const lp = Math.log(p), lq = Math.log1p(-p); for (let i = 0; i <= k; i++) { if (i) c += Math.log((n - i + 1) / i); s += Math.exp(c + i * lp + (n - i) * lq); } return Math.min(1, s); }
/** Exact two-sided interval for w wins in n decided maps, wrong at most alpha of the time. */
export function exact(w: number, n: number, alpha: number): [number, number] {
  if (!n) return [0, 1]; const solve = (f: (p: number) => boolean) => { let a = 0, b = 1; for (let i = 0; i < 50; i++) { const m = (a + b) / 2; if (f(m)) a = m; else b = m; } return (a + b) / 2; };
  return [w === 0 ? 0 : solve((p) => 1 - cdf(w - 1, n, p) < alpha / 2), w === n ? 1 : solve((p) => cdf(w, n, p) > alpha / 2)];
}
export interface Verdict { a: string; b: string; wins: number; losses: number; draws: number; rate: number; lo: number; hi: number; verdict: 'real' | 'tie'; winner: string | null }
export function judge(a: string, b: string, wins: number, losses: number, draws: number, alpha: number): Verdict {
  const n = wins + losses, [lo, hi] = exact(wins, n, alpha), real = lo > 0.5 || hi < 0.5; return { a, b, wins, losses, draws, rate: n ? wins / n : 0.5, lo, hi, verdict: real ? 'real' : 'tie', winner: real ? (lo > 0.5 ? a : b) : null };
}
/** The k-th final's error budget, shared by its pairings. */
export const budget = (k: number, pairings: number, alpha = 0.05) => alpha / (k * (k + 1)) / pairings;
export const champion = (ids: string[], v: Verdict[]) => ids.find((x) => v.every((d) => (d.a !== x && d.b !== x) || d.winner === x)) ?? null;
async function main() {
  const C = await import('./core.ts'), { runAll } = await import('./pool.ts');
  const args = process.argv.slice(2), ids = args.filter((x) => !x.startsWith('maps=')), maps = Number(args.find((x) => x.startsWith('maps='))?.slice(5) ?? 600);
  if (ids.length < 2 || new Set(ids).size !== ids.length || !Number.isInteger(maps) || maps < 1) { console.error('usage: node engine/final.ts A B [C ...] [maps=600]   (different entrant ids from the registry)'); process.exit(2); }
  const root = path.resolve(import.meta.dirname, '..'), dir = process.env.LEAGUE_DATA ?? path.join(root, 'data', C.CORE_VERSION), rf = path.join(dir, 'registry.json');
  if (!fs.existsSync(rf)) { console.error(`no registry at ${rf}: play a round first`); process.exit(2); }
  const reg = JSON.parse(fs.readFileSync(rf, 'utf8')), src: Record<string, string> = {};
  for (const i of ids) { const e = reg.entrants[i]; if (!e) { console.error(`unknown entrant ${i}; known: ${Object.keys(reg.entrants).join(' ')}`); process.exit(2); } src[i] = fs.readFileSync(path.resolve(root, e.file), 'utf8'); if (crypto.createHash('sha256').update(src[i]).digest('hex').slice(0, 12) !== e.sha) { console.error(`${i} is no longer the file that was registered`); process.exit(2); } }
  const file = path.join(dir, 'final.json'), book: { finals: any[] } = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { finals: [] };
  const save = () => { if (fs.existsSync(file)) { const now = JSON.parse(fs.readFileSync(file, 'utf8')).finals; for (const f of now) if (f.number !== me.number) book.finals[f.number - 1] = f; } const t = `${file}.${process.pid}.tmp`; fs.writeFileSync(t, JSON.stringify(book, null, 1)); fs.renameSync(t, file); };
  const me: any = {}; const pairs = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b])), number = book.finals.length + 1, alpha = budget(number, pairs.length);
  Object.assign(me, { number, core: C.CORE_VERSION, ids, sha: ids.map((i) => reg.entrants[i].sha), maps, alphaPerPairing: alpha, status: 'started', startedAt: new Date().toISOString() }); book.finals.push(me); save(); // the plan is on record before any map exists
  const secret = crypto.randomBytes(4 * maps), all = Array.from({ length: maps }, (_, i) => secret.readUInt32LE(i * 4)), seeds = [...new Set(all)]; while (seeds.length < maps) { const s = crypto.randomBytes(4).readUInt32LE(0); if (!seeds.includes(s)) seeds.push(s); }
  const jobs: Job[] = pairs.flatMap(([a, b]) => seeds.map((seed, i) => i & 1 ? { a: b, b: a, seed } : { a, b, seed }));
  console.log(`FINAL ${number} on ${C.CORE_VERSION}: ${ids.join(', ')}; ${maps} fresh maps for each of ${pairs.length} pairing(s), fixed now`);
  const res = await runAll(src, jobs, +(process.env.THREADS ?? 1));
  const verdicts = pairs.map(([a, b], k) => { const g = res.slice(k * maps, (k + 1) * maps), won = (x: string) => g.filter((r) => r.winner >= 0 && [r.a, r.b][r.winner] === x).length, w = won(a), l = won(b); return judge(a, b, w, l, maps - w - l, alpha); });
  const irregular: Record<string, number> = {}; for (const r of res) if (/refused|hang|crash|clock/.test(r.reason)) { const k = `${[r.a, r.b].sort().join(' v ')}: ${r.reason}`; irregular[k] = (irregular[k] ?? 0) + 1; }
  Object.assign(me, { status: 'done', finishedAt: new Date().toISOString(), verdicts, champion: champion(ids, verdicts), irregular, seeds, winners: Object.fromEntries(pairs.map(([a, b], k) => [`${a}|${b}`, res.slice(k * maps, (k + 1) * maps).map((r) => r.winner < 0 ? '-' : [r.a, r.b][r.winner] === a ? 'a' : 'b').join('')])) }); save();
  const pc = (x: number) => (100 * x).toFixed(1); for (const v of verdicts) console.log(`${v.a} v ${v.b}: ${pc(v.rate)}% [${pc(v.lo)}-${pc(v.hi)}] of ${v.wins + v.losses} decided maps${v.draws ? `, ${v.draws} drawn` : ''} -> ${v.verdict}${v.winner ? ', ' + v.winner + ' is better' : ''}`);
  console.log(`Intervals are exact at ${(100 * (1 - alpha)).toFixed(2)}%: corrected for ${pairs.length} pairing(s) and for this being final ${number} on this core.`);
  console.log(me.champion ? `CHAMPION: ${me.champion}, real against every other finalist` : 'NO CHAMPION: call it a tie at the top'); if (Object.keys(irregular).length) console.log('Irregular:', JSON.stringify(irregular));
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) await main();
