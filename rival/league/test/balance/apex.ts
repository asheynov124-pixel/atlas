import { es, vs, seeds, sv, type V } from './lib.ts'; import fs from 'node:fs'
const T: { name: string; v: V }[] = JSON.parse(fs.readFileSync('styles.json', 'utf8')), by = (n: string) => T.find(t => t.name === n)!.v, C: V[] = [by('Tower'), by('Upgrader')]
let r = es({ x0: C[0].map((x, i) => (x + C[1][i]) / 2), foes: () => C, sec: 45, sigma: .2, maps: 5, lambda: 16 }); C.push(r.v); console.log('apex', sv(r.v), r.gen)
for (let k = 1; k < 5; k++) { r = es({ x0: C[C.length - 1], foes: () => [C[C.length - 1]], sec: 23, sigma: .25, maps: 9, lambda: 16 }); C.push(r.v); console.log('reply', k, sv(r.v), r.gen) }
fs.writeFileSync('apex.json', JSON.stringify(C)); const S = seeds(40, 31337); for (let i = 0; i < C.length; i++) console.log(['Tower', 'Upgrader', 'Apex', 'R1', 'R2', 'R3', 'R4'][i].padEnd(9), C.map((c, j) => j === i ? ' . ' : (100 * (j > i ? vs(C[i], [c], S).win : 1 - vs(c, [C[i]], S).win)).toFixed(0).padStart(3)).join(' '))
