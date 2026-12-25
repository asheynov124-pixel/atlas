// Fast checks without a browser: node game/test/unit.ts
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import * as S from '../../core/solo.ts'
import * as C from '../../core/index.ts'
import { createFinale, advanceFinale } from '../../core/finale.ts'
import { autoplay } from '../../core/autoplay.ts'
import * as V from '../save.ts'
import * as R from '../replay.ts'
import { gather, scheduleBrain } from '../champions.ts'
import { league } from '../league.ts'
import { existsSync, readFileSync } from 'node:fs'
const t = (n: string, f: () => any) => { const a = performance.now(); return Promise.resolve(f()).then(x => console.log('ok  ', n, x === undefined ? '' : x, (performance.now() - a).toFixed(1) + ' ms')) }
const g = autoplay(7, 6 * 3600, 120), fb = new URL('../fallback-champion.json', import.meta.url)
const rivals = gather([], existsSync(fb) ? JSON.parse(readFileSync(fb, 'utf8')) : null), brain = rivals[0]?.sit() || (() => new Array(16).fill(0))
const city = (game = g): V.City => ({ format: V.FORMAT, at: 123456, begun: 1, game, duel: null })
await t('city text goes there and back, and plays on identically', () => { const x = V.cityText(city()), y = V.cityFrom(x); assert.equal(V.cityText(y), x); const a = S.unpack(S.pack(g)); S.advance(a, g.s.t + 9000); S.advance(y.game, g.s.t + 9000); assert.equal(C.hashState(a.s), C.hashState(y.game.s)); return (x.length / 1024).toFixed(0) + ' KB' })
await t('slots rotate, a torn slot falls back', async () => {
  const sh = V.memoryShelf(), v = new V.Vault('t', sh)
  for (let i = 1; i <= 7; i++) assert.ok(v.save('body ' + i))
  const w = new V.Vault('t', sh); assert.equal(await w.load(x => x), 'body 7'); assert.equal(w.n, 7)
  sh.set('hc.t.' + (7 % 3), sh.get('hc.t.' + (7 % 3))!.replace('body 7', 'body 9'))
  const x = new V.Vault('t', sh); assert.equal(await x.load(b => b), 'body 6'); assert.ok(x.note); assert.ok(x.save('body 8')); assert.equal(await new V.Vault('t', sh).load(b => b), 'body 8')
  assert.equal(await new V.Vault('t', sh).load(b => { if (b === 'body 8') throw 1; return b }), 'body 6')
})
await t('a full disk keeps the newest good copy', () => { const sh = V.memoryShelf(), v = new V.Vault('q', sh); v.save('a'); v.save('b'); v.save('c'); const real = sh.set; sh.set = () => { throw new Error('quota') }; assert.equal(v.save('d'), false); sh.set = real; return new V.Vault('q', sh).load(x => x).then(x => assert.equal(x, 'c')) })
await t('export and import', async () => { const b = V.cityText(city()), x = await V.exportText(b, '{"a":1}'), y = await V.importText('Here is my city:\n' + x.replace(/(.{70})/g, '$1\n') + '\n'); assert.equal(y.cityBody, b); assert.equal(y.album, '{"a":1}'); await assert.rejects(V.importText(x.slice(0, -9))); await assert.rejects(V.importText('hello')); return (x.length / 1024).toFixed(0) + ' KB' })
await t('own inflate agrees with zlib', () => { const u = new Uint8Array(70000); for (let i = 0; i < u.length; i++) u[i] = i % 7 ? (i * i) & 63 : (i * 2654435761) >>> 24; for (const o of [{ level: 0 }, { level: 1 }, { level: 9 }, { strategy: 4 }]) for (const n of [0, 1, 300, 70000]) assert.deepEqual(Buffer.from(V.inflate(deflateRawSync(u.subarray(0, n), o as any))), Buffer.from(u.subarray(0, n))) })
await t('a duel recorded by hand plays again exactly', () => {
  const f = createFinale(99, brain), tape = R.newTape(99, 'x', 'X', 5)
  const r = C.rng(4); let clock = 0, idle = 0, depot = false; const lazy = new Set<R.Step>()
  const doit = (w: any, ...a: any[]) => { const before = C.hashState(f.s), e = (S as any)[w](f, ...a); if (R.counts(f, w, a, e)) { R.write(tape, f, w, a); if (e === 0 && C.hashState(f.s) !== before) { idle++; lazy.add(tape.steps[tape.steps.length - 1]) } } else assert.equal(C.hashState(f.s), before, 'refused ' + w + ' changed something: ' + e); return e }
  while (!f.s.over) {
    clock += r() * 20; advanceFinale(f, Math.floor(clock), brain)
    if (f.s.over) break
    // save up for a depot: it earns nothing, but a tap there is still a visit
    if (!depot && clock > 2200) { depot = Array.from({ length: 120 }, (_, p) => p).some(p => doit('build', p, 6) === null); for (let p = 0; p < 120; p++) doit('tap', p); if (!depot) continue }
    for (let i = 0; i < 6; i++) { const p = Math.floor(r() * 120), k = Math.floor(r() * 9); doit('tap', p); doit('build', p, k); if (f.s.own[p] === 0) { doit('upgrade', p, i - 2); doit('calm', p); if (r() < 0.05) doit('renovate', p, k) } doit('bid', p) }
    if (r() < 0.05) C.planRoutes(f.s, 0).forEach((x, i) => doit('setRunner', i, x, S.DEFAULT_CARDS))
  }
  R.seal(tape, f)
  const q = new R.Player(JSON.parse(JSON.stringify(tape)), () => brain)
  for (let x = 0; x <= tape.to; x += 137) q.to(x)
  q.to(tape.to); assert.ok(q.exact); q.to(5000); const h = C.hashState(q.g.s); q.to(100); q.to(5000); assert.equal(C.hashState(q.g.s), h); q.to(tape.to); assert.ok(q.exact)
  const half = { ...tape, to: 1800, steps: tape.steps.filter(m => m[0] <= 1800) }, z = R.resume(half, () => brain).g; assert.equal(z.s.t, 1800)
  assert.ok(idle > 0, 'no idle taps in this duel'); const deaf = new R.Player({ ...tape, steps: tape.steps.filter(m => !lazy.has(m)) }, () => brain); const at = [...lazy][0][0]; deaf.to(at); q.to(at); assert.notEqual(C.hashState(deaf.g.s), C.hashState(q.g.s), 'idle taps should matter')
  return idle + ' idle taps among ' + tape.steps.length + ' moves, ' + (JSON.stringify(tape).length / 1024).toFixed(0) + ' KB'
})
await t('Mirror remembers you within a duel, forgets you after it, and plays the same evening again exactly', () => {
  const boss = gather(league, null)[0]; assert.equal(boss.id, 'mirror')
  const evening = (stop: number): R.Tape => {
    const tape = R.newTape(4242, 'mirror', 'Mirror', 1); let mind = boss.sit(), f = createFinale(4242, mind); const r = C.rng(9)
    for (let c = 7; !f.s.over; c += 1 + r() * 40) {
      advanceFinale(f, Math.floor(c), mind); if (f.s.over) break
      if (stop && c > stop) { stop = 0; tape.to = f.s.t; const z = R.resume(JSON.parse(JSON.stringify(tape)), boss.sit); assert.equal(C.hashState(z.g.s), C.hashState(f.s)); f = z.g; mind = z.brain }
      for (let i = 0; i < 4; i++) { const p = Math.floor(r() * 120), w = (['tap', 'build', 'upgrade'] as const)[Math.floor(r() * 3)], a = w === 'tap' ? [p] : [p, 1 + Math.floor(r() * 4)], e = (S as any)[w](f, ...a); if (R.counts(f, w, a, e)) R.write(tape, f, w, a) }
    }
    R.seal(tape, f); return tape
  }
  const a = evening(0), b = evening(7000); assert.equal(a.end, b.end)
  const q = new R.Player(a, boss.sit); q.to(a.to); assert.ok(q.exact); q.to(3000); q.to(a.to); assert.ok(q.exact)
  return 'closed on day 29, opened again, ended the same; won by ' + (a.won ? 'Mirror' : 'you')
})
await t('diary stays small over sixty days', () => { const x = S.createGame(3), d = new R.Diary(); let n = 0; while (x.s.t < 60 * 86400) { S.advance(x, x.s.t + 240); d.look(x) } const j = JSON.stringify(d), e = R.Diary.from(JSON.parse(j)); assert.deepEqual(e.frames(x), d.frames(x)); assert.ok(d.shots.length <= R.Diary.FULL); const f = S.frameOf(x.s), back = R.openFrame(R.pressFrame(f)); assert.deepEqual([back.own, back.ty, back.tier], [f.own, f.ty, f.tier]); return d.shots.length + ' pictures, ' + (j.length / 1024).toFixed(0) + ' KB' })
await t('the fallback champion stays inside -1..1 on strange input', () => { const o = new Float64Array(184).fill(NaN); for (const x of brain(o) as number[]) assert.ok(x >= -1 && x <= 1); o.fill(1e9); for (const x of brain(o) as number[]) assert.ok(x >= -1 && x <= 1) })
