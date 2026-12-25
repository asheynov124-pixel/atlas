// Are the published numbers honest? Simulated leagues with known true strengths.   node --test test/rating.test.ts
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto'; import { spawnSync } from 'node:child_process';
import { rate, duel, circles, leadCall, type G } from '../engine/rating.ts'; import { judge, budget, champion, exact } from '../engine/final.ts';
let r = 20250; const R = () => { r = (r + 0x6D2B79F5) | 0; let t = Math.imul(r ^ (r >>> 15), 1 | r); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const nrm = () => Math.sqrt(-2 * Math.log(1 - R())) * Math.cos(2 * Math.PI * R()), pct = (x: number) => (100 * x).toFixed(1) + '%';
const Phi = (x: number) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - d : d; };
const win = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400)); let next = 1;
// corr: how much a map favours the same bot in all its games there, with every single win chance kept exact.
function round(T: number[], maps: number, corr = 0): G[] { const g: G[] = []; for (let m = 0; m < maps; m++) { const seed = next++, z = corr ? T.map(nrm) : []; for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) { const p = win(T[i], T[j]), a = corr ? Phi(Math.sqrt(corr / 2) * (z[j] - z[i]) + Math.sqrt(1 - corr) * nrm()) < p : R() < p; g.push({ a: 'b' + i, b: 'b' + j, seed, winner: a ? 0 : 1 }); } } return g; }
const names = (n: number) => Array.from({ length: n }, (_, i) => 'b' + i), flat = (n: number) => new Array(n).fill(0);

test('the fit recovers known strengths', () => {
  const T = [-420, -250, -90, 0, 60, 280, 420], q = rate(round(T, 3000), 20); let worst = 0; for (const x of q) worst = Math.max(worst, Math.abs(x.elo - 1500 - T[+x.id.slice(1)])); // T has mean 0
  console.log(`worst error after 3000 maps: ${worst.toFixed(0)} Elo`); assert.ok(worst < 25); assert.deepEqual(q.map((x) => x.id), ['b6', 'b5', 'b4', 'b3', 'b2', 'b1', 'b0']);
});
test('95% intervals cover the truth about 95% of the time', () => {
  for (const [n, maps, sd, corr, leagues] of [[8, 60, 150, 0, 150], [8, 60, 150, 0.4, 150], [8, 20, 150, 0.4, 150], [12, 60, 300, 0.4, 70], [6, 60, 600, 0, 150], [2, 60, 150, 0, 500]]) {
    let hit = 0, all = 0; for (let l = 0; l < leagues; l++) { const T = flat(n).map(() => sd * nrm()), m = T.reduce((a, b) => a + b, 0) / n; for (const q of rate(round(T, maps, corr), 200, l + 1)) { const t = 1500 + T[+q.id.slice(1)] - m; all++; if (q.lo - 0.5 <= t && t <= q.hi + 0.5) hit++; } }
    console.log(`coverage ${pct(hit / all)} (${n} bots, ${maps} maps, spread ${sd}, map effect ${corr}, ${all} intervals)`); assert.ok(hit / all > 0.915 && hit / all < 0.985, `coverage ${hit / all}`); }
});
test('a perfect record is uncertain too', () => {
  const g = Array.from({ length: 60 }, (_, i) => ({ a: i & 1 ? 'x' : 'y', b: i & 1 ? 'y' : 'x', seed: i, winner: i & 1 ? 0 : 1 })), [x, y] = rate(g), d = duel(g, 'x', 'y');
  console.log(`60-0: Elo ${x.elo} [${x.lo}..${x.hi}] against ${y.elo} [${y.lo}..${y.hi}]; win rate [${pct(d.lo)}-${pct(d.hi)}]`);
  assert.equal(x.id, 'x'); assert.ok(x.hi - x.lo > 200 && x.lo > y.hi && x.lo <= x.elo && x.elo <= x.hi); assert.equal(d.rate, 1); assert.ok(d.lo > 0.9 && d.lo < 0.96);
  assert.ok(duel(g.slice(0, 4), 'x', 'y').lo < 0.52); // four wins prove next to nothing
});
test('circles are reported', () => {
  const g: G[] = []; const add = (a: string, b: string, p: number) => { for (let s = 0; s < 100; s++) g.push({ a, b, seed: s, winner: s < p * 100 ? 0 : 1 }); };
  add('A', 'B', 0.7); add('B', 'C', 0.7); add('C', 'A', 0.7); for (const x of 'ABC') add(x, 'D', 0.9);
  assert.deepEqual(circles(g, ['A', 'B', 'C', 'D']), [['A', 'B', 'C']]); assert.equal(leadCall(g, 'A', ['A', 'B', 'C', 'D'], ['A', 'B', 'C', 'D']).real, false);
  let bad = 0; for (let l = 0; l < 200; l++) if (circles(round(flat(8), 60), names(8)).length) bad++; console.log(`false circles among 8 equal bots: ${pct(bad / 200)} of rounds`); assert.ok(bad / 200 <= 0.05);
});
test('LEAD IS REAL is rarely wrong, looking after each of 40 rounds', () => {
  // Any call is false when the best bots are equal. The leader is whoever leads that day.
  const run = (T: number[], leagues: number) => { let bad = 0; const ids = names(T.length); for (let l = 0; l < leagues; l++) { const g: G[] = [], w = flat(T.length); for (let k = 0; k < 40; k++) { for (const x of round(T, 20, 0.3)) { g.push(x); w[+[x.a, x.b][x.winner].slice(1)]++; } if (leadCall(g, 'b' + w.indexOf(Math.max(...w)), ids, ids).real) { bad++; break; } } } return bad / leagues; };
  const two = run([0, 0], 1000), top = run([0, 0, -300, -300], 150), eight = run(flat(8), 25); console.log(`false alarms: two equal bots ${pct(two)}, two equal bots above two weak ones ${pct(top)}, best of eight equal bots ${pct(eight)}`);
  for (const x of [two, top, eight]) assert.ok(x <= 0.05);
  const ids = names(4); let found = 0; for (let l = 0; l < 100; l++) if (leadCall(round([200, 0, 0, 0], 120), 'b0', ids, ids).real) found++; console.log(`a bot 200 Elo better is called after 120 maps ${pct(found / 100)} of the time`); assert.ok(found >= 80);
});
test('the final: exact intervals, and false verdicts at most 5% after picking and repeating', () => {
  assert.deepEqual(exact(5, 10, 0.05).map((x) => +x.toFixed(4)), [0.1871, 0.8129]); assert.deepEqual(exact(60, 60, 0.05).map((x) => +x.toFixed(4)), [0.9404, 1]); assert.equal(judge('a', 'b', 0, 0, 600, 0.05).verdict, 'tie');
  const play = (p: number) => { let w = 0; for (let i = 0; i < 600; i++) if (R() < p) w++; return w; }, memo = new Map<string, any>(); const j = (a: string, b: string, w: number, k: number, m: number) => { const key = `${w},${k},${m}`; if (!memo.has(key)) memo.set(key, judge('a', 'b', w, 600 - w, 0, budget(k, m))); const v = memo.get(key); return { ...v, a, b, winner: v.winner && (v.winner === 'a' ? a : b) }; };
  let any = 0, crown = 0, power = 0; const L = 1500, ids = names(4);
  for (let l = 0; l < L; l++) { let f = false, c = false; for (let k = 1; k <= 5; k++) { const v = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => j(a, b, play(0.5), k, 6))); if (v.some((x) => x.verdict === 'real')) f = true; if (champion(ids, v)) c = true; } any += +f; crown += +c; if (j('a', 'b', play(0.58), 1, 1).winner === 'a') power++; }
  console.log(`four equal bots, five finals in a row: any false "real" ${pct(any / L)}, false champion ${pct(crown / L)}; a true 58% is found real ${pct(power / L)} of the time in one final of 600 maps`); assert.ok(any / L <= 0.05); assert.ok(power / L > 0.9);
});
test('final.ts runs end to end and records its plan', () => {
  const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'final-')), reg: any = { entrants: {} };
  try {
    for (const n of ['steady', 'dice']) { const f = path.join(root, 'bots/public', n + '.js'); reg.entrants[n + '.v1'] = { file: path.relative(root, f), family: n, round: 1, sha: crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 12) }; } fs.writeFileSync(path.join(dir, 'registry.json'), JSON.stringify(reg));
    const go = (...a: string[]) => spawnSync(process.execPath, [path.join(root, 'engine/final.ts'), ...a], { env: { ...process.env, LEAGUE_DATA: dir, THREADS: '1' }, encoding: 'utf8' });
    const o = go('steady.v1', 'dice.v1', 'maps=30'); assert.equal(o.status, 0, o.stderr); go('steady.v1', 'dice.v1', 'maps=5'); console.log(o.stdout.trim());
    const { finals } = JSON.parse(fs.readFileSync(path.join(dir, 'final.json'), 'utf8')); assert.equal(finals.length, 2); assert.equal(finals[0].status, 'done'); const v = finals[0].verdicts[0]; assert.equal(v.wins + v.losses + v.draws, 30); assert.equal(new Set(finals[0].seeds).size, 30); assert.equal(finals[0].winners['steady.v1|dice.v1'].length, 30); assert.ok(finals[1].alphaPerPairing < finals[0].alphaPerPairing); assert.deepEqual(fs.readdirSync(dir).sort(), ['final.json', 'registry.json']);
    assert.equal(go('steady.v1', 'nobody', 'maps=5').status, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
