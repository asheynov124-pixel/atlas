import test from 'node:test'
import assert from 'node:assert/strict'
import * as C from '../index.ts'
import * as S from '../solo.ts'
import { autoplay, HABITS, STYLES } from '../autoplay.ts'
import * as P from '../sim/pace.ts'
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

// ---------- pacing guards: the numbers behind core/sim/PACING.md ----------
const D = 86400
const first = (g: S.Game) => g.s.own.indexOf(0)
/** A city with some age, no open question and nothing due soon. */
const calmCity = (seed = 2, t = 7200) => { const g = autoplay(seed, t, 60); g.event = null; g.s.festival = -1; delete g.s.mapX.cuts; g.s.map = C.makeMap(seed, g.s.mapX); g.nextEvent = 1e9; return g }
const says = (g: S.Game, key: string) => g.say.some(x => x.key === key)
test('the first minutes: something to buy, something new, never a long wait', () => {
  for (const seed of [1, 2, 3, 5, 8]) {
    const f = P.first(seed, 1200)
    assert.ok(f.buys >= 3, `seed ${seed}: ${f.buys} things done in 30 s`)
    assert.ok(f.idle[0] <= 20 && f.idle[1] <= 45 && f.idle[2] <= 180, `seed ${seed}: nothing worth buying for ${f.idle}`)
    assert.ok(f.gaps[0] <= 40 && f.gaps[1] <= 80, `seed ${seed}: saved up for ${f.gaps}`)
    assert.ok(f.drought <= 80, `seed ${seed}: no news for ${f.drought} s`)
  }
})
test('a career of an evening player: every era in its place, rivals fall, the finale opens', () => {
  const r = P.run(1, HABITS.evening, STYLES.mixed, 18)
  assert.ok(r.era[0] > 0.2 && r.era[0] <= 2.1, `era 2 on day ${r.era[0]}`)
  assert.ok(r.era[1] >= 2 && r.era[1] <= 5.1, `era 3 on day ${r.era[1]}`)
  assert.ok(r.era[2] >= 5.5 && r.era[2] <= 11, `era 4 on day ${r.era[2]}`)
  assert.ok(r.finale >= 10 && r.finale <= 18, `finale on day ${r.finale}`)
  assert.ok(r.falls >= 6 && r.falls <= 20, `${r.falls} rivals fell`)
  assert.ok(r.share > 0.05 && r.share < 0.6, `he led ${r.share} of the time`)
  assert.ok(r.behind < 2.5, `behind for ${r.behind} days on end`)
})
test('an eager player is not done in a week, and even a tapper gets out of the first era', () => {
  const e = P.run(2, HABITS.eager, STYLES.mixed, 7)
  assert.ok(e.era[0] > 0.2 && e.era[0] <= 1.1); assert.ok(e.era[1] >= 2); assert.equal(e.finale, 0)
  assert.ok(P.run(2, HABITS.evening, STYLES.tapper, 4).era[0] > 0)
})
test('the bar comes down when an era drags on, never before', () => {
  const g = S.createGame(1)
  assert.equal(S.gateOf(g), S.GATES[0]); g.s.t = S.WAIT[1] * D; assert.equal(S.gateOf(g), S.GATES[0])
  g.s.t += D; assert.ok(Math.abs(S.gateOf(g) / S.GATES[0] - 0.6) < 1e-9)
})
test('the owner\'s eye lifts takings while you are about, then rests', () => {
  const g = calmCity(); S.touch(g); const a = g.s.mult[0]
  S.advance(g, g.s.t + S.EYE_FOR + 20); assert.equal(g.eye, 0); assert.ok(Math.abs(a / g.s.mult[0] - S.eyeOf(g)) < 1e-9)
  S.touch(g); assert.equal(g.s.mult[0], a)
})
test('the free lot costs only the building, once', () => {
  const g = S.createGame(4); S.advance(g, S.FREE_LOT); const p = g.lot
  assert.ok(p >= 0 && says(g, 'lot')); g.s.cash[0] = 1e4
  assert.equal(S.buildCost(g, p, 0), C.COST[0]); assert.equal(S.build(g, p, 0), null)
  assert.equal(g.lot, -2); S.advance(g, 5000); assert.equal(g.lot, -2)
})
test('a guest pays the one who greets him', () => {
  const g = calmCity(); g.guest = first(g); const c = g.s.cash[0], x = S.tap(g, g.guest)
  assert.ok(x > 0 && g.s.cash[0] >= c + S.dayIncome(g, 0)); assert.equal(g.guest, -1); assert.ok(g.nextGuest > g.s.t)
})
test('a stray joins a runner whose loop stays the same', () => {
  const g = calmCity(); g.s.run[0] = [{ stops: [first(g), g.s.own.indexOf(0, first(g) + 1)], i: 0, next: g.s.t, cards: null }]; g.walked = [g.s.t]
  S.advance(g, g.s.t + S.DOG_AFTER + 480); assert.equal(g.dog, 0); assert.ok(says(g, 'dog'))
})
test('the first kiosk becomes a landmark if you kept it, and not if you did not', () => {
  for (const keep of [true, false]) {
    const g = calmCity(); g.heirloom = 1; const p = C.HOME[0], n = g.s.map.site[p]
    g.s.own[p] = 0; g.s.ty[p] = keep ? 0 : 2; g.s.t = 3 * D; S.advance(g, 3 * D + 240)
    assert.equal(g.heirloom, keep ? 2 : 3); assert.equal(g.s.map.site[p], n + (keep ? S.KIOSK_PEOPLE : 0))
  }
})
test('the vault: money now, or people for good', () => {
  for (const c of [0, 1]) {
    const g = calmCity(), p = first(g), n = g.s.map.site[p], cash = g.s.cash[0]
    g.vault = p; g.event = { kind: 6, target: p, other: -1, day: S.dayOf(g), until: 0, choice: -1, done: 0 }
    assert.equal(S.answer(g, c), null); assert.equal(g.event, null); assert.equal(g.vaultWas, c ? 1 : 2)
    assert.equal(g.s.map.site[p], n + (c ? S.VAULT_PEOPLE : 0)); assert.equal(g.s.cash[0] > cash, !c)
  }
})
const water = (g: S.Game) => { const d = S.dayOf(g); g.flood = 1; g.event = { kind: 7, target: 48, other: 71, day: d + 1, until: d + 1 + S.FLOOD_DAYS, choice: -1, done: 0 } }
test('the flood empties the riverside, recedes, and leaves gardens; sandbags hold it', () => {
  const g = calmCity(), before = S.RIVERSIDE.map(p => g.s.map.site[p]); water(g)
  S.advance(g, g.s.t + 3 * 240); assert.equal(g.flood, 2); assert.ok(S.RIVERSIDE.every(p => g.s.map.site[p] === 0))
  S.advance(g, g.s.t + S.FLOOD_DAYS * 240); assert.equal(g.flood, 3)
  assert.deepEqual(S.RIVERSIDE.map(p => g.s.map.site[p]), before.map(x => x + S.SILT_PEOPLE))
  const b = calmCity(); water(b); b.s.cash[0] = 1e12; assert.equal(S.answer(b, 1), null); assert.equal(b.flood, 4); assert.equal(b.event, null)
})
test('nothing half finished survives a turn of the era', () => {
  for (const kind of [0, 1, 7]) {
    const g = calmCity(), s = g.s, d = S.dayOf(g), e = s.map.edges.find(([a, b]) => b - a === 1)!
    if (kind === 7) water(g); else g.event = { kind, target: kind ? e[0] : 3, other: kind ? e[1] : -1, day: d + 1, until: d + 1 + S.EVENT_DAYS, choice: -1, done: 0 }
    S.advance(g, s.t + 3 * 240); assert.equal(g.event!.done, 1)
    s.earn[0] = 1e13; g.beaten = 2; assert.equal(S.turnEra(g, first(g), 1), null)
    assert.equal(g.event, null); assert.equal(s.festival, -1); assert.equal((s.mapX.cuts || []).length, 0); assert.ok(s.map.site.every(n => n > 0))
  }
})
test('a rival short of money sells, and buying is immediate', () => {
  const g = calmCity(2, 14400), s = g.s; let p = -1
  for (let i = 0; i < C.N; i++) if (s.own[i] === 1) p = i
  g.sale = p; s.cash[0] = 1e12; assert.equal(S.buySale(g), null); assert.equal(s.own[p], 0); assert.equal(g.sale, -1)
  assert.equal(S.buySale(g), 'nothing is for sale')
})
test('night moves the crowd to the water, and the procession visits every district', () => {
  const l = P.layout(5), at = (n: string) => l.find(x => x.name === n)!
  assert.ok(at('day to night').overlap < 0.8); assert.ok(at('one procession to the next').overlap < 0.6)
  const g = S.createGame(9), seen = new Set<number>(); for (let k = 0; k < 8; k++) seen.add(S.crowdOn(g, k * S.CROWD_DAYS)); assert.equal(seen.size, 8)
  g.s.t = 1000 * 240; assert.equal(S.crowdNext(g).district, S.crowdOn(g, 1000 + S.crowdNext(g).days))
})
test('renovating at night cannot spend what went into the day floor', () => {
  const g = calmCity(2, 14400), p = first(g); g.s.ty[p] = 0; g.s.lv[p] = 5; g.s.inv[p] = 1e9; g.s.night = true
  assert.ok(C.putIn(g.s, p) < 1e4); g.s.night = false; assert.equal(C.putIn(g.s, p), 1e9)
})

// ---------- what an adversary found (core/sim/PACING.md) ----------
test('leaving in the first minute: the tills are not lost, and time in pieces is still the same time', () => {
  for (const seed of [1, 2, 3]) {
    const g = autoplay(seed, 30, 2), txt = S.pack(g), r = S.fastForward(g, g.s.t + 8 * 3600)
    assert.ok(r.earned > 1e5, `seed ${seed}: ${r.earned} taken`); assert.ok(r.wasted < r.earned, `seed ${seed}: ${r.wasted} lost`)
    assert.ok(r.says.some(x => x.key === 'runner-alone'))
    const x = S.unpack(txt); let e = 0, w = 0
    while (x.s.t < g.s.t) { const q = S.fastForward(x, Math.min(g.s.t, x.s.t + 61), 1); e += q.earned; w += q.wasted }
    assert.equal(h(x), h(g)); assert.ok(Math.abs(e / r.earned - 1) < 1e-9 && Math.abs(w / r.wasted - 1) < 1e-9)
    // staying a little longer and building more is still worth more
    const later = autoplay(seed, 240, 2); assert.ok(S.fastForward(later, later.s.t + 8 * 3600).earned > 2 * r.earned)
  }
})
test('the neighbour helps only while you are out and no runner has walked', () => {
  const g = S.createGame(1); S.touch(g); S.advance(g, 110); assert.equal(g.s.earn[0], 0); S.advance(g, 130); assert.ok(g.s.earn[0] > 0)
  const b = S.createGame(1); b.s.earn[0] = 2000; S.setRunner(b, 0, [], []); S.advance(b, 1000); assert.equal(b.s.earn[0], 2000)
  // every loop left empty: two hours later the runner finds his own way
  S.advance(b, S.ALONE + 480); assert.ok(b.s.run[0][0].stops.length > 0); S.advance(b, b.s.t + 1000); assert.ok(b.s.earn[0] > 2000)
})
test('turning into the last era after dark does not swap day and night for good', () => {
  const g = calmCity(2, 14400), s = g.s
  s.earn[0] = 1e13; g.beaten = 2; assert.equal(S.turnEra(g, first(g), 0), null)
  s.earn[0] = 1e16; g.beaten = 4; assert.equal(S.turnEra(g, first(g), 0), null)
  S.advance(g, (Math.floor(s.t / 240) + 1) * 240 + 130); assert.equal(s.phase, 1)
  const night = Array.from(s.ty), day = Array.from(s.ty2)
  s.earn[0] = 1e17; g.beaten = 6; assert.equal(S.turnEra(g, first(g), 0), null)
  assert.equal(s.phase, 1); assert.deepEqual(Array.from(s.ty), night); assert.deepEqual(Array.from(s.ty2), day)
})
test('sandbags cost a day\'s worth even when the night floor is empty', () => {
  const g = calmCity(2, 14400), s = g.s
  s.earn[0] = 1e13; g.beaten = 2; S.turnEra(g, first(g), 0); s.earn[0] = 1e16; g.beaten = 4; S.turnEra(g, first(g), 0)
  S.advance(g, (Math.floor(s.t / 240) + 1) * 240 + 130); assert.equal(C.income(s, 0), 0); water(g)
  assert.ok(S.eventPrice(g) > 0); assert.equal(S.eventPrice(g), S.dayIncome(g, 0) * 300)
})
test('nobody pays for an estate that is no longer his', () => {
  const g = calmCity(2, 14400), s = g.s, d = S.dayOf(g); s.cash[0] = 1e12
  g.event = { kind: 3, target: first(g), other: -1, day: d + 1, until: d + 2, choice: -1, done: 0 }
  assert.equal(S.answer(g, 1), 'it is no longer his'); assert.equal(s.cash[0], 1e12); assert.equal(S.answer(g, 0), null)
})
test('the last penny and the free lot', () => {
  for (let L = 1; L < 200; L++) { const g = S.createGame(1); g.s.lv[25] = L; g.s.cash[0] = S.levelsFor(g, 25, 7).cost; assert.equal(S.upgrade(g, 25, 7), null); assert.ok(g.s.cash[0] >= 0) }
  const g = S.createGame(4); S.advance(g, S.FREE_LOT); g.s.own[g.lot] = 0; g.s.ty[g.lot] = 0; g.s.lv[g.lot] = 1; g.s.cnt[0]++
  S.advance(g, g.s.t + 20); assert.equal(g.lot, -2)
})
test('digging a rail line again is never free, whichever floor is open', () => {
  const g = S.createGame(3); g.era = 3; g.s.night = true; g.s.cash[0] = 1e9; g.floors[0][0] = 100; g.floors[1][0] = 0
  assert.equal(S.railPrice(g, 0), 0); assert.equal(S.drawRail(g, 0, [5, 60]), null)
  assert.ok(S.railPrice(g, 0) > 0); const c = g.s.cash[0]; assert.equal(S.drawRail(g, 0, [5, 100]), null); assert.ok(g.s.cash[0] < c)
})
