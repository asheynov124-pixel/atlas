import { ACT, E, core, seeds } from './lib.ts'; import * as C from '../../../core/index.ts'
let d = 0; const S = seeds(60, 777); let t0 = Date.now()
for (const q of S) { const A = [0, 1].map(() => Array.from({ length: 16 }, () => Math.random() * 2.2 - 1.1)); const { s } = core(A[0], A[1], q); ACT[0].set(A[0]); ACT[1].set(A[1]); E.fixed(q); E.hash(); if (E.earn(0) !== s.earn[0] || E.earn(1) !== s.earn[1] || E.winner() !== s.winner || E.days() !== s.t / 240) throw Error('differs ' + q); d++ }
console.log('identical to the core on', d, 'matches', Date.now() - t0, 'ms'); t0 = Date.now(); for (const q of S) E.fixed(q); console.log((Date.now() - t0) / 60, 'ms/match')
