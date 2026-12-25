// Nothing gets lost: node game/test/robust.mjs. Drives the built file through __hc; no look at the interface.
import { launch, serve, listen, ready, checker, SIZES } from './lib.mjs'
const site = await serve('/tmp/claude-0/s/799738299065/scratchpad/app/broken.html'), b = await launch(), c = checker(), errors = []
const open = async (ctx, hash = '#dev', name = 'page') => { const p = await ctx.newPage(); listen(p, name, errors); await p.goto(site.url + hash); await ready(p); return p }
const small = { viewport: SIZES.phone, deviceScaleFactor: 0.5 }
const settled = p => p.waitForFunction(() => !__hc.stats.job, null, { timeout: 120000 })
{ // a city, closed and opened again eight hours later
  const ctx = await b.newContext(small), p = await open(ctx)
  await p.evaluate(() => { __hc.money(5000); const s = __hc.long.s; for (const q of [24, 26, 13, 37, 14]) __hc.app.do.build(q, 1); __hc.app.do.upgrade(25, 9); __hc.jump(700) })
  const was = await p.evaluate(() => ({ t: __hc.long.s.t, own: __hc.long.s.cnt[0] }))
  await p.close()
  let q = await open(ctx, '#dev,ahead=28800', 'after 8 h')
  await settled(q)
  let now = await q.evaluate(() => ({ t: __hc.long.s.t, own: __hc.long.s.cnt[0], w: __hc.stats.worked }))
  c.ok(now.t - was.t >= 28800 && now.t - was.t < 28860 && now.own >= 1, 'eight hours pass', JSON.stringify(now.w))
  await q.evaluate(() => __hc.away(60 * 86400)); await settled(q)
  now = await q.evaluate(() => ({ t: __hc.long.s.t, w: __hc.stats.worked, d: __hc.app.throughTime().length }))
  c.ok(now.w.seconds >= 60 * 86400 - 5 && now.w.slice < 50, 'sixty days in slices under 50 ms', JSON.stringify(now))
  await q.evaluate(() => __hc.away(400 * 86400)); await settled(q)
  c.ok(await q.evaluate(t => __hc.long.s.t - t <= 60 * 86400 + 60, now.t), 'a longer absence counts as sixty days')
  // the clock goes backwards, then the page is opened again
  const t0 = await q.evaluate(() => { __hc.save(true); return { t: __hc.long.s.t, cash: __hc.long.s.cash[0] } }); await q.close()
  q = await open(ctx, '#dev,ahead=-90000', 'clock back')
  const t1 = await q.evaluate(() => ({ t: __hc.long.s.t, cash: __hc.long.s.cash[0], job: __hc.stats.job }))
  c.ok(t1.t >= t0.t && t1.t - t0.t < 20 && t1.cash >= t0.cash && !t1.job, 'a clock turned back takes nothing and gives nothing')
  // tear the newest slot, then the two others, then everything but IndexedDB
  const tear = n => q.evaluate(n => { const k = ['hc.city.0', 'hc.city.1', 'hc.city.2'].sort((a, b) => +localStorage[b].split('|')[1] - +localStorage[a].split('|')[1]); k.slice(0, n).forEach(x => localStorage[x] = localStorage[x].slice(0, 900) + 'x' + localStorage[x].slice(901)) }, n)
  for (const n of [1, 3]) {
    const own = await q.evaluate(() => { __hc.save(true); __hc.app.do.upgrade(25); __hc.save(true); return __hc.long.s.cnt[0] }); await q.waitForTimeout(150)
    // stop this page from saving over the damage on its way out
    await q.evaluate(() => { Storage.prototype.setItem = () => {} }); await tear(n).catch(() => {})
    await q.evaluate(n => { const k = ['hc.city.0', 'hc.city.1', 'hc.city.2'].sort((a, b) => +localStorage[b].split('|')[1] - +localStorage[a].split('|')[1]); k.slice(0, n).forEach(x => { localStorage.removeItem(x) }) }, n)
    await q.close(); q = await open(ctx, '#dev', 'torn ' + n)
    c.ok((await q.evaluate(() => __hc.long.s.cnt[0])) === own, n === 1 ? 'the newest slot is lost: an older one opens' : 'all of localStorage is lost: IndexedDB opens')
  }
  // two tabs
  const r = await open(ctx, '#dev', 'second tab'); await q.waitForTimeout(400)
  c.ok(await q.evaluate(() => !document.getElementById('elsewhere').hidden), 'the first tab steps back')
  c.ok(await r.evaluate(() => document.getElementById('elsewhere').hidden), 'the newest tab plays')
  await r.evaluate(() => { __hc.money(1e6); __hc.app.do.upgrade(25, 5); __hc.save(true) })
  const lv = await r.evaluate(() => __hc.long.s.lv[25]); await q.waitForTimeout(11000)
  c.ok((await q.evaluate(() => __hc.stats.mode)) === 'city' && (await r.evaluate(() => __hc.vaults.city.n)) >= 1, 'the sleeping tab stays asleep')
  await q.click('#here'); await q.waitForTimeout(300); await ready(q)
  c.ok((await q.evaluate(() => __hc.long.s.lv[25])) >= lv && await r.evaluate(() => !document.getElementById('elsewhere').hidden), 'Play here instead takes the city back, with everything in it')
  await ctx.close()
}
{ // export here, import there
  const A = await b.newContext(small), p = await open(A, '#dev', 'giver')
  await p.evaluate(() => { __hc.money(9000); __hc.app.do.build(26, 2); __hc.jump(4000) })
  const text = await p.evaluate(() => __hc.app.exportText()), all = () => __hc.long.s.ty.join() + __hc.long.s.own.join(), mine = await p.evaluate(all), inv = await p.evaluate(() => __hc.S.pack(__hc.long).length)
  const B = await b.newContext(small), q = await open(B, '#dev', 'taker')
  c.ok(/copy/i.test(await q.evaluate(t => __hc.app.importText(t.slice(0, 200)), text)), 'half a text is refused in a sentence')
  c.ok((await q.evaluate(t => __hc.app.importText(t), text)) === null && (await q.evaluate(all)) === mine, 'the city moves house', (text.length / 1024).toFixed(1) + ' KB of ' + (inv / 1024).toFixed(0))
  await q.reload(); await ready(q); c.ok((await q.evaluate(all)) === mine, 'and stays')
  await A.close(); await B.close()
}
{ // the last duel, interrupted, finished, watched
  const ctx = await b.newContext(small); let p = await open(ctx, '#dev', 'duel')
  c.ok((await p.evaluate(() => __hc.app.startFinale())) === null, 'the last duel starts')
  await p.evaluate(() => { for (let i = 0; i < 40; i++) { __hc.jump(37); const s = __hc.game.s, D = [26, 24, 13, 37]; __hc.app.do.tap(25); if (i < 14) __hc.app.do.upgrade(25); let dep = D.some(q => s.own[q] === 0 && s.ty[q] === 6); if (i >= 14 && !dep) dep = D.some(q => !__hc.app.do.build(q, 6)); if (i % 4 === 0) for (let q = 0; q < 120; q++) __hc.app.do.tap(q); if (i < 14 || dep) for (let q = 0; q < 60; q++) __hc.app.do.build(q, i % 3) } })
  c.ok(await p.evaluate(() => __hc.game.s.ty.some((k, q) => k === 6 && __hc.game.s.own[q] === 0)), 'with a depot in it, which takes no money when tapped')
  await p.waitForTimeout(300); await p.evaluate(() => __hc.app.pause(true)); await p.waitForTimeout(100)
  const h = await p.evaluate(() => { __hc.save(true); const s = __hc.game.s; return [s.t, s.cnt[0], s.cash[0], s.earn[1]].join() }); await p.close()
  p = await open(ctx, '#dev', 'duel again')
  c.ok((await p.evaluate(() => { const s = __hc.game.s; return __hc.app.mode + [s.t, s.cnt[0], s.cash[0], s.earn[1]].join() })) === 'finale' + h && await p.evaluate(() => __hc.app.paused), 'closed in the middle: it waits, paused, exactly as it was')
  await p.evaluate(() => { __hc.app.pause(false); __hc.jump(15000) }); await p.waitForFunction(() => __hc.app.duels.length === 1)
  const d = await p.evaluate(() => { __hc.app.leaveFinale(); return __hc.app.duels[0] }); c.ok(d.day >= 15, 'it ends', JSON.stringify(d))
  c.ok(await p.evaluate(() => __hc.app.mode === 'city' && !__hc.game.flags.finale), 'and the city is still there')
  await settled(p); await p.evaluate(id => __hc.app.watch(id), d.id); await p.evaluate(() => { __hc.app.seek(0.5); __hc.app.seek(0.2); __hc.app.seek(0.999) }); await p.waitForFunction(() => !__hc.app.playback.playing, null, { timeout: 30000 })
  c.ok(await p.evaluate(() => __hc.app.playback.duel.exact === true), 'watched again, the same to the last coin')
  await p.evaluate(() => { __hc.app.stopWatching(); __hc.app.watchTime() }); await p.waitForTimeout(500); c.ok(await p.evaluate(() => __hc.app.mode === 'time'), 'the city through time runs'); await p.evaluate(() => __hc.app.stopWatching())
  await ctx.close()
}
for (const e of new Set(errors)) c.ok(false, e)
await b.close(); site.close()
console.log(c.bad ? c.bad + ' failed' : 'all good'); process.exitCode = c.bad ? 1 : 0
