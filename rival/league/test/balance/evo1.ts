import { evolve, versus, seeds as sd } from '../../fast/lab.ts'; import { es, vs, seeds, sv, wr, type V } from './lib.ts'; import fs from 'node:fs'
const mk = (x: number[]) => { const v = x.map(t => Math.max(-1, Math.min(1, t))); return () => ({ act: () => v }) }, Z = new Array(16).fill(0)
const a = evolve({ make: mk, x0: Z, foes: [mk(Z)], minutes: .5, sigma: .3 }).map(t => +Math.max(-1, Math.min(1, t)).toFixed(3)); console.log('A lab evolve vs steady', sv(a))
const pool: V[] = [Z, a]; const S = seeds(100, 5000)
console.log('A v steady', wr(vs(a, [Z], S).win, 100))
for (let i = 0; i < 7; i++) { const r = es({ x0: i % 2 ? Z : pool[pool.length - 1], foes: () => pool.slice(-3), sec: 17, sigma: .3 }); pool.push(r.v); console.log('gen', r.gen, 'sig', r.sig.toFixed(2), sv(r.v), '| vs earlier:', pool.slice(0, -1).map(p => (vs(r.v, [p], S.slice(0, 60)).win * 100).toFixed(0)).join(' ')) }
fs.writeFileSync('pool1.json', JSON.stringify(pool))
