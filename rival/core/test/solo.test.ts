import test from 'node:test'
import assert from 'node:assert/strict'
import * as C from '../index.ts'
import * as S from '../solo.ts'
import { autoplay } from '../autoplay.ts'
const h = (g: S.Game) => C.hashState(g.s) + g.say.length + g.hold + g.mogul
test('splitting time away changes nothing', () => {
  for (let i = 0; i < 4; i++) {
    const a = autoplay(i, 3600, 1), txt = S.pack(a), x = S.unpack(txt), y = S.unpack(txt), to = a.s.t + 40000
    S.advance(x, to)
    const r = C.rng(i); while (y.s.t < to) S.advance(y, Math.min(to, y.s.t + 1 + Math.floor(r() * 900)))
    assert.equal(h(x), h(y))
    const z = S.unpack(txt); S.fastForward(z, to); assert.equal(h(z), h(x))
    let w = S.unpack(txt); while (w.s.t < to) { S.advance(w, Math.min(to, w.s.t + 7001)); w = S.unpack(S.pack(w)) } assert.equal(h(w), h(x))
  }
})
test('eras turn without losing an address', () => {
  const g = autoplay(1, 3600, 1); g.s.earn[0] = 1e13; g.beaten = 2
  const mine = [...g.s.own].filter(o => o === 0).length, L = g.s.own.indexOf(0)
  assert.equal(S.turnEra(g, L, 1), null); assert.equal([...g.s.own].filter(o => o === 0).length, mine)
  assert.equal(S.drawRail(g, 0, [5, 60, 100, 110]), null); S.advance(g, g.s.t + 20000)
  g.s.earn[0] = 1e14; g.beaten = 4; assert.equal(S.turnEra(g, L, 2), null); S.advance(g, g.s.t + 130); assert.equal(g.s.phase, Math.floor(g.s.t / 120) & 1); S.advance(g, g.s.t + 20000)
  g.s.earn[0] = 1e17; g.beaten = 6; assert.equal(S.turnEra(g, L, 3), null); S.advance(g, g.s.t + 20000)
  for (const r of g.s.rate) assert.ok(Number.isFinite(r) && r >= 0)
  assert.equal(h(S.unpack(S.pack(g))), h(g))
})
