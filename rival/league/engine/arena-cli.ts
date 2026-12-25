// Coaches' test bench.  node engine/arena-cli.ts A.js B.js [pairs=50]            win rate, both sides
//                       node engine/arena-cli.ts gauntlet A.js [pairs=30]         A against every bot in bots/public
//                       node engine/arena-cli.ts watch A.js B.js seed             day-by-day account of one match
import fs from 'node:fs'; import path from 'node:path';
import { runAll, type Job } from './pool.ts'; import { duel } from './rating.ts'; import { SandboxedBot } from './sandbox.ts'; import { play } from './match.ts'; import { narrate } from './narrate.ts';
const root = path.resolve(import.meta.dirname, '..'); const threads = +(process.env.THREADS ?? 1);
const [cmd, ...rest] = process.argv.slice(2); const id = (f: string) => path.basename(f, '.js');
const load = (f: string) => fs.readFileSync(f, 'utf8');
const base = (Date.now() * 2654435761) >>> 0; const seeds = (n: number) => Array.from({ length: n }, (_, i) => Math.imul(base + i, 2246822519) >>> 0);
async function vs(a: string, bs: string[], pairs: number) {
  const src: Record<string, string> = { ['*' + id(a)]: load(a) }; for (const b of bs) src[id(b)] = load(b);
  const jobs: Job[] = []; for (const b of bs) for (const s of seeds(pairs)) { jobs.push(jobs.length & 1 ? { a: '*' + id(a), b: id(b), seed: s } : { a: id(b), b: '*' + id(a), seed: s }); }
  const r = await runAll(src, jobs, threads);
  for (const b of bs) { const g = r.filter((x) => x.a === id(b) || x.b === id(b)), d = duel(g, '*' + id(a), id(b)), me = (x: any) => (x.a.startsWith('*') ? 0 : 1);
    const av = (f: (x: any) => number) => g.reduce((p, x) => p + f(x), 0) / g.length; const why: Record<string, number> = {}; g.forEach((x) => { const k = (x.winner < 0 ? 'draw' : x.winner === me(x) ? 'won' : 'lost') + ':' + x.reason; why[k] = (why[k] ?? 0) + 1; });
    console.log(`${id(a)} vs ${id(b)}: ${(d.rate * 100).toFixed(1)}%  [${(d.lo * 100).toFixed(0)}-${(d.hi * 100).toFixed(0)}]  my share of the money ${(100 * av((x) => x.score[me(x)] / (x.score[0] + x.score[1] || 1))).toFixed(1)}%  cpu ms ${av((x) => x.ms[me(x)]).toFixed(0)}  my errors ${av((x) => x.errors[me(x)]).toFixed(1)}  ${JSON.stringify(why)}`);
    const lost = g.filter((x) => x.winner === 1 - me(x)).slice(0, 4).map((x) => `${x.seed}${me(x) ? '(as B)' : '(as A)'}`); if (lost.length) console.log('   lost seeds: ' + lost.join(' ')); }
}
if (cmd === 'gauntlet') { const dir = path.join(root, 'bots/public'); await vs(rest[0], fs.readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => path.join(dir, f)), +(rest[1] ?? 30)); }
else if (cmd === 'watch') { const A = new SandboxedBot(id(rest[0]), load(rest[0])), B = new SandboxedBot(id(rest[1]) + '\'', load(rest[1])); const r = play(A, B, +rest[2], { record: true }); console.log(narrate(r)); }
else await vs(cmd, [rest[0]], +(rest[1] ?? 50));
