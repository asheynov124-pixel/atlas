import test from 'node:test'
import assert from 'node:assert/strict'
import * as C from '../index.ts'
const GOLD = '4edeb3dc95ed6f06'
const play = (seed: number, a: C.Bot, b: C.Bot) => { const s = C.createMatch(seed); while (!s.over) C.step(s, [a(s, 0), b(s, 1)]); return s }
test('the same seed and actions give the same city, bit for bit', () => {
  for (let i = 0; i < 8; i++) assert.equal(C.hashState(play(i, C.steady, C.random(i))), C.hashState(play(i, C.steady, C.random(i))))
  assert.notEqual(C.hashState(play(1, C.steady, C.reader)), C.hashState(play(2, C.steady, C.reader)))
})
test('a known match has a known hash (guards the frozen rules)', () => { assert.equal(C.hashState(play(7, C.reader, C.steady)), GOLD) })
test('swapping seats swaps the result exactly', () => {
  for (let i = 0; i < 60; i++) {
    const A = C.random(i), B = C.random(i + 500), x = play(i, A, B), y = play(i, B, A)
    assert.deepEqual(x.earn, y.earn.slice().reverse()); assert.deepEqual(x.cash, y.cash.slice().reverse())
    assert.deepEqual([...C.observe(x, 0)], [...C.observe(y, 1)])
  }
})
test('both seats see 184 finite numbers', () => { const s = play(3, C.reader, C.showman); for (const k of [0, 1]) { const o = C.observe(s, k); assert.equal(o.length, 184); for (const v of o) assert.ok(Number.isFinite(v) && Math.abs(v) < 10) } })
test('skill matters', () => {
  const rate = (a: C.Bot, b: C.Bot) => { let w = 0; for (let i = 0; i < 10; i++) { w += C.result(play(i, a, b)).winner === 0 ? 1 : 0; w += C.result(play(i, b, a)).winner === 1 ? 1 : 0 } return w / 20 }
  assert.ok(rate(C.steady, C.miser) >= 0.95); assert.ok(rate(C.steady, C.showman) >= 0.8); assert.ok(rate(C.reader, C.steady) >= 0.6)
})
test('bad numbers are harmless', () => { const s = C.createMatch(1); C.step(s, [[NaN, Infinity, -9] as number[], []]); assert.equal(s.t, 240) })
test('far more than 200 times faster than real time', () => { const t = performance.now(); for (let i = 0; i < 10; i++) play(i, C.steady, C.reader); const real = 10 * 60 * 240; assert.ok(real / ((performance.now() - t) / 1000) > 20000) })
