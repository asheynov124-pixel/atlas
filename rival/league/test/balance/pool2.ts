// Fifteen styles, each held to a character (pinned numbers), each tuned against the champions; then a payoff table.
import { es, vs, seeds, sv, play, clip, type V } from './lib.ts'; import fs from 'node:fs'
const P: V[] = JSON.parse(fs.readFileSync('pool1.json', 'utf8')), S = seeds(24, 91000)
const score = P.map(p => vs(p, P.filter(q => q !== p), S).win); const ord = P.map((_, i) => i).sort((a, b) => score[b] - score[a]); console.log('pool1 scores', score.map(x => x.toFixed(2)).join(' ')); const best = P[ord[0]], second = P[ord[1]], third = P[ord[2]]
const K: [string, Record<number, number>][] = [['Theatre', { 5: 1 }], ['Kiosk/Homes', { 0: 1, 1: 1, 7: -1, 8: -1 }], ['Cafe+Workshop', { 2: 1, 3: 1 }], ['Market+Workshop', { 3: .5, 4: 1 }], ['Hotel+Theatre', { 5: .6, 7: 1 }], ['Tower', { 8: 1 }], ['Builder', { 9: 1 }], ['Upgrader', { 9: -1 }], ['Raider', { 13: 1, 15: 1 }], ['Impatient', { 11: -1 }], ['No-tower', { 8: -1 }], ['No-theatre', { 5: -1 }]]
const out: { name: string; v: V }[] = [{ name: 'Champion', v: best }, { name: 'Second', v: second }, { name: 'Steady', v: P[0] }]
for (const [name, fix] of K) { const x0 = best.slice(); for (const k in fix) x0[+k] = fix[k as any]; const r = es({ x0, fix, foes: () => [best, second], sec: 10.5, sigma: .2, maps: 4, lambda: 14 }); out.push({ name, v: r.v }); console.log(name.padEnd(16), sv(r.v), r.gen) }
fs.writeFileSync('styles.json', JSON.stringify(out))
