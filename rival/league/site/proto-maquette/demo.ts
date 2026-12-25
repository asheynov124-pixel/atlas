// Makes demo.json: one exhibition match between two scripted players, only so every piece type and a takeover can be seen on the table.
import fs from 'node:fs'; import * as C from '../../engine/core.ts';
const rnd = (s: number) => () => { s |= 0; s = s + 0x6d2b79f5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
let best: any = null, bs = -1;
for (let seed = 1; seed < 1500; seed++) {
  let s = C.createMatch(seed); const R = rnd(seed * 77), acts: number[][][] = [];
  while (!s.done) { const day = [0, 1].map((side) => {
    const g = (l: number) => side ? 63 - l : l, cash = s.cash[side], mine: number[] = [], free: number[] = [], theirs: number[] = []; for (let l = 0; l < 64; l++) { const q = g(l); if (s.owner[q] === side) mine.push(l); else if (s.owner[q] < 0 && !s.terrain[q]) free.push(l); else if (s.owner[q] === 1 - side) theirs.push(l); }
    const n = [0, 0, 0, 0, 0]; mine.forEach((l) => n[s.type[g(l)]]++);
    if (s.day % 17 === 3 && R() < .5) return [6, 0, 0, 90];
    if (s.day > 60 && R() < .35) { const t = theirs.filter((l) => C.takeoverCost(s, g(l)) <= cash && !s.lock[g(l)]).sort((a, b) => C.takeoverCost(s, g(b)) - C.takeoverCost(s, g(a)))[0]; if (t !== undefined) return [4, t, 0, 0]; }
    const up = mine.filter((l) => s.level[g(l)] < 5 && C.buildCost(s.type[g(l)], s.level[g(l)] + 1) <= cash).sort((a, b) => s.income[g(b)] - s.income[g(a)]);
    if (up.length && mine.length > 5 && R() < .6) return [2, up[Math.floor(R() * Math.min(3, up.length))], 0, 0];
    const want = n[1] < 3 ? 1 : n[3] < n[1] / 4 ? 3 : n[2] < n[1] / 2 ? 2 : (n[4] < 3 && s.day > 25) ? 4 : 1; const spot = free.filter((l) => C.landCost(s, side, g(l)) + C.buildCost(want, 1) <= cash).map((l) => [l, s.pop[g(l)] * (want === 1 ? 1 : .3) + mine.filter((m) => Math.max(Math.abs((m & 7) - (l & 7)), Math.abs((m >> 3) - (l >> 3))) === 1).length * (want === 4 ? 30 : 9)]).sort((a, b) => b[1] - a[1])[0]; if (spot) return [1, spot[0], want, 0];
    return [0, 0, 0, 0]; }); acts.push(day); s = C.step(s, day.map((a) => C.decodeAction(a)) as any); }
  const r = C.result(s), kinds = new Set<string>(); let lv = 0; for (let l = 0; l < 64; l++) if (s.owner[l] >= 0) { kinds.add(s.type[l] + '' + s.owner[l]); lv += s.level[l]; } const tk = s.log.filter((e) => e.k === 'takeover').length; const sc = kinds.size * 20 + lv + Math.min(5, tk) * 6 - (r.reason === 'wealth' ? 0 : 200) - Math.abs(r.score[0] - r.score[1]) / 60;
  if (sc > bs) { bs = sc; best = { id: 'demo', demo: true, title: 'Exhibition: every piece on the table', blurb: 'Two scripted players, not league contenders. Not ranked.', tags: ['exhibition'], round: 0, a: 'blue', b: 'gold', seed, winner: r.winner, score: r.score, reason: r.reason, turnDay: 0, turnText: '', days: s.day, hash: C.hashState(s), acts, tk, lv, kinds: [...kinds] }; }
}
console.log(best.seed, best.score, best.tk, best.lv, best.kinds.join(' ')); fs.writeFileSync(new URL('./demo.json', import.meta.url), JSON.stringify(best));
