// node engine/season.ts round [pairs=20]   play a full ranked round; writes data/<core>/...
// Entrants: coaches/<id>/bot.js (snapshotted as <id>.vN when changed), evolved/*.js, exploiters/<id>/bot.js, bots/public/*.js
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import * as C from './core.ts'; import { runAll, type Job } from './pool.ts'; import { rate, duel, circles, leadCall } from './rating.ts'; import { narrate } from './narrate.ts'; import { SandboxedBot } from './sandbox.ts'; import { play, replay } from './match.ts';
const root = path.resolve(import.meta.dirname, '..'), P = (...x: string[]) => path.join(root, ...x);
const pairs = +(process.argv[3] ?? 60), threads = +(process.env.THREADS ?? 3);
const dir = process.env.LEAGUE_DATA ?? P('data', C.CORE_VERSION); fs.mkdirSync(dir, { recursive: true });
const J = (f: string, d: any) => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : d;
const reg: { round: number; entrants: Record<string, { file: string; family: string; round: number; sha: string }>; rounds: any[]; totalGames: number } = J(path.join(dir, 'registry.json'), { round: 0, entrants: {}, rounds: [], totalGames: 0 });
const round = ++reg.round; const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);
const snap = process.env.LEAGUE_DATA ? path.join(dir, 'versions') : P('versions', C.CORE_VERSION); fs.mkdirSync(snap, { recursive: true });
const ls = (d: string) => fs.existsSync(d) ? fs.readdirSync(d).sort() : [];
const current: string[] = [];
function enter(family: string, src: string) {
  const mine = Object.entries(reg.entrants).filter(([, e]) => e.family === family).sort((a, b) => b[1].round - a[1].round); const h = sha(src);
  const same = mine.find(([, e]) => e.sha === h); if (same) { current.push(same[0]); return; }
  const id = `${family}.v${mine.length + 1}`; fs.writeFileSync(path.join(snap, id + '.js'), src); reg.entrants[id] = { file: path.relative(root, path.join(snap, id + '.js')), family, round, sha: h }; current.push(id);
}
for (const kind of ['coaches', 'exploiters']) for (const d of ls(P(kind))) { const f = P(kind, d, 'bot.js'); if (fs.existsSync(f)) enter(d, fs.readFileSync(f, 'utf8')); }
for (const d of ls(P('evolved'))) if (d.endsWith('.js')) enter(path.basename(d, '.js'), fs.readFileSync(P('evolved', d), 'utf8'));
for (const d of ls(P('bots/public'))) if (d.endsWith('.js')) enter(path.basename(d, '.js'), fs.readFileSync(P('bots/public', d), 'utf8'));
// Every current bot plays every other, and its own previous version, so ratings link through the night.
const field = new Set(current); const prev: string[] = []; for (const c of current) { const f = reg.entrants[c].family; const p = Object.entries(reg.entrants).filter(([i, e]) => e.family === f && i !== c).sort((a, b) => b[1].round - a[1].round)[0]; if (p) prev.push(p[0]); }
const src: Record<string, string> = {}; for (const i of [...field, ...prev]) src[i] = fs.readFileSync(P(reg.entrants[i].file), 'utf8');
const secret = crypto.randomBytes(4 * pairs); const seeds = Array.from({ length: pairs }, (_, i) => secret.readUInt32LE(i * 4)); // drawn after entries close
const jobs: Job[] = []; const pairUp = (a: string, b: string, n: number) => { for (let i = 0; i < n; i++) jobs.push(i & 1 ? { a: b, b: a, seed: seeds[i] } : { a, b, seed: seeds[i] }); };
for (let i = 0; i < current.length; i++) { for (let j = i + 1; j < current.length; j++) pairUp(current[i], current[j], pairs); }
for (const p of prev) for (const c of current) pairUp(p, c, Math.max(4, Math.floor(pairs / 3)));
const t0 = Date.now(); const res = await runAll(src, jobs, threads);
const gf = path.join(dir, 'games.ndjson'); fs.appendFileSync(gf, res.map((r) => JSON.stringify([round, r.a, r.b, r.seed, r.winner, Math.round(r.score[0]), Math.round(r.score[1]), r.reason, r.hash, r.flips, r.hole, r.days, r.lastFlip])).join('\n') + '\n');
const all = fs.readFileSync(gf, 'utf8').trim().split('\n').map((l) => { const g = JSON.parse(l); return { a: g[1], b: g[2], seed: g[3], winner: g[4] }; });
const table = rate(all, 200); const live = table.filter((r) => field.has(r.id));
const cross: Record<string, Record<string, number[]>> = {}; for (const a of current) { cross[a] = {}; for (const b of current) if (a !== b) { const d = duel(all, a, b); cross[a][b] = [+d.rate.toFixed(3), +d.lo.toFixed(3), +d.hi.toFixed(3), d.pairs]; } }
const style = J(path.join(dir, 'style.json'), {}) as Record<string, { n: number; sum: number[] }>; for (const r of res) if (r.stats) [r.a, r.b].forEach((id, k) => { const e = (style[id] ??= { n: 0, sum: new Array(42).fill(0) }); e.n++; r.stats![k].forEach((v, i) => { e.sum[i] += i >= 16 && i < 32 ? v / Math.max(1, r.days) : v; }); e.sum[40] += r.days; e.sum[41] += r.reason === 'districts' && r.winner === k ? 1 : 0; }); fs.writeFileSync(path.join(dir, 'style.json'), JSON.stringify(style));
const loops = circles(all, current), lead = live.length ? leadCall(all, live[0].id, current, Object.keys(reg.entrants)) : { real: false, open: [] }; // open: live bots the leader has not yet provably beaten
reg.totalGames += res.length; reg.rounds.push({ round, at: new Date().toISOString(), games: res.length, seeds, seconds: Math.round((Date.now() - t0) / 1000), table: live, cross, lead, circles: loops });
fs.writeFileSync(path.join(dir, 'registry.json'), JSON.stringify(reg)); fs.writeFileSync(path.join(dir, 'alltime.json'), JSON.stringify(table));
// Highlights: upsets, comebacks, lead changes, photo finishes.
const elo = new Map(table.map((t) => [t.id, t.elo])); const inter = (r: any) => r.winner < 0 || r.reason.startsWith('refused') || /dice|miser/.test(r.a + r.b) ? -1 : (r.flips ?? 0) * 0.5 + (r.hole ?? 0) * 12 + 2 * (1 - Math.min(1, Math.abs(r.score[0] - r.score[1]) / (0.1 * (Math.abs(r.score[0]) + Math.abs(r.score[1])) + 1))) + ((elo.get(r.a)! + elo.get(r.b)!) / 2 - 1500) / 250 + Math.max(0, (elo.get([r.b, r.a][r.winner])! - elo.get([r.a, r.b][r.winner])!) / 200);
const hl = J(path.join(dir, 'highlights.json'), []) as any[]; const top = res.map((r) => ({ r, v: inter(r) })).sort((x, y) => y.v - x.v).slice(0, 12);
for (const { r, v } of top) { const f = play(new SandboxedBot(r.a, src[r.a]), new SandboxedBot(r.b, src[r.b]), r.seed, { record: true }); if (f.hash !== r.hash || replay(r.seed, f.acts!).hash !== r.hash) { console.log('REPLAY MISMATCH', r.a, r.b, r.seed); continue; } hl.push({ round, v: +v.toFixed(2), ...f }); }
hl.sort((x, y) => y.v - x.v); fs.writeFileSync(path.join(dir, 'highlights.json'), JSON.stringify(hl.slice(0, 60)));
// Private reports: a coach sees the standings and its own games. Never anyone's code.
const board = live.map((r, i) => `${i + 1}. ${r.id}  ${r.elo} (95% ${r.lo}..${r.hi})  games ${r.games}`).join('\n');
for (const kind of ['coaches', 'exploiters']) for (const d of ls(P(kind))) { const me = current.find((c) => reg.entrants[c].family === d); if (!me) continue;
  const rows = Object.entries(cross[me]).sort((a, b) => a[1][0] - b[1][0]); let md = `# Round ${round} report for ${me}\n\n## Standings\n${board}\n\n## Your head to head (win rate, 95% interval, maps)\n${rows.map(([o, v]) => `- ${o}: ${(v[0] * 100).toFixed(0)}% [${(v[1] * 100).toFixed(0)}-${(v[2] * 100).toFixed(0)}] over ${v[3]}`).join('\n')}\n`;
  const bad = res.filter((r) => r.a === me || r.b === me); const er = bad.reduce((p, r) => p + r.errors[r.a === me ? 0 : 1], 0), slow = Math.max(...bad.map((r) => r.ms[r.a === me ? 0 : 1])); md += `\nErrors thrown: ${er}. Slowest match: ${slow.toFixed(0)} ms of CPU.\n`;
  for (const [o] of rows.slice(0, 3)) { const L = bad.filter((r) => (r.a === o || r.b === o) && r.winner >= 0 && [r.a, r.b][r.winner] === o); const g = L[Math.floor(L.length / 2)]; if (!g) continue; const f = play(new SandboxedBot(g.a, src[g.a]), new SandboxedBot(g.b, src[g.b]), g.seed, { record: true }); md += `\n## A loss to ${o}, seed ${g.seed}, you are side ${g.a === me ? 'A' : 'B'}\n\`\`\`\n${narrate(f)}\n\`\`\`\n`; }
  fs.writeFileSync(P(kind, d, 'REPORT.md'), md); }
console.log(`ROUND ${round} on ${C.CORE_VERSION}: ${res.length} games in ${((Date.now() - t0) / 1000).toFixed(0)}s, ${reg.totalGames} ranked games so far\n${board}`);
const [x, y] = live; if (y) { const d = duel(all, x.id, y.id); console.log(`Leader check: ${x.id} over ${y.id} ${(d.rate * 100).toFixed(1)}% [${(d.lo * 100).toFixed(1)}-${(d.hi * 100).toFixed(1)}], P(top) ${(x.pTop * 100).toFixed(0)}% -> ${lead.real ? 'LEAD IS REAL, it has provably beaten every live bot' : `NOT SEPARATED, call it a tie for now; not yet provably beaten: ${lead.open.join(', ')}`}. The title is decided by: node engine/final.ts ${x.id} ${y.id}`); }
if (loops.length) console.log(`Circles, each step 95% sure, so no single ranking tells the whole story: ${loops.slice(0, 5).map((c) => [...c, c[0]].join(' beats ')).join('; ')}${loops.length > 5 ? `; and ${loops.length - 5} more` : ''}`);
const rej = res.filter((r) => /refused|hang|crash|clock/.test(r.reason)); if (rej.length) console.log('Irregular:', JSON.stringify(rej.slice(0, 5).map((r) => [r.a, r.b, r.reason])), rej.length);
