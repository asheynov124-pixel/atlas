// The whole evening, start to finish, with real taps: node game/test/play.mjs [phone|mac] [from]
// Every step leaves a picture in .shots/. Look at them. Exits 1 if anything threw, warned or did not happen.
import { launch, serve, listen, ready, checker, SIZES, SHOTS } from './lib.mjs'
import * as S from '../../core/solo.ts'
import { autoplay } from '../../core/autoplay.ts'
const only = process.argv[2] && process.argv[2] !== 'both' ? [process.argv[2]] : ['phone', 'mac'], pick = process.argv[3] ? process.argv[3].split(',') : null
const site = await serve(), b = await launch(), c = checker(), errors = []
// a grown city of a few days, for everything the first minutes cannot show
const grown = autoplay(11, 26 * 3600, 60), packed = S.pack(grown)
console.log(`a grown city: day ${S.dayOf(grown)}, era ${grown.era}, ${grown.s.cnt} places, runners ${S.runners(grown)}, earned ${grown.s.earn[0].toExponential(1)}`)
for (const size of only) {
  const phone = size === 'phone', ctx = await b.newContext({ viewport: SIZES[size], deviceScaleFactor: 1, hasTouch: phone, isMobile: phone, permissions: ['clipboard-read', 'clipboard-write'] })
  let p, cdp, n = 0
  const open = async (hash, name) => { p = await ctx.newPage(); listen(p, size + ' ' + name, errors); await p.goto(site.url + '#dev' + hash); await ready(p); if (!phone) await p.evaluate(() => __hc.app.set({ quality: 'low' })); cdp = await ctx.newCDPSession(p); return p }
  const wait = ms => p.waitForTimeout(ms), ev = (f, a) => p.evaluate(f, a)
  const shot = async name => { await p.screenshot({ path: `${SHOTS}${size}-${String(++n).padStart(2, '0')}-${name}.png` }) }
  const until = (f, a, ms = 30000) => p.waitForFunction(f, a, { timeout: ms, polling: 100 })
  const press = (x, y) => (phone ? p.touchscreen.tap(x, y) : p.mouse.click(x, y))
  const at = q => ev(q => { const a = __hc.view.anchor(q); return { x: a.x, y: a.y, on: a.on } }, q)
  const hit = q => ev(q => { const v = __hc.view, a = v.anchor(q); for (let r = 0; r < 60; r += 3) for (let i = 0; i < 12; i++) { const x = a.x + Math.cos(i / 2) * r, y = a.y + 6 + Math.sin(i / 2) * r * 0.8; if (v.pick(x, y) === q && document.elementFromPoint(x, y)?.classList.contains('touch')) return { x, y } } return null }, q)
  const tapPlot = async q => { let a = await hit(q); if (!a) { await ev(q => __hc.view.flyTo(q, { ms: 1 }), q); await wait(300); a = await hit(q) } if (!a) throw new Error('no way to touch place ' + q); await press(a.x, a.y); await wait(350) }
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  const drag = async pts => { if (phone) { await touch('touchStart', pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) for (let k = 1; k <= 5; k++) { await touch('touchMove', pts[i - 1].x + ((pts[i].x - pts[i - 1].x) * k) / 5, pts[i - 1].y + ((pts[i].y - pts[i - 1].y) * k) / 5); await wait(20) } await touch('touchEnd') } else { await p.mouse.move(pts[0].x, pts[0].y); await p.mouse.down(); for (let i = 1; i < pts.length; i++) { await p.mouse.move(pts[i].x, pts[i].y, { steps: 5 }); await wait(20) } await p.mouse.up() } await wait(300) }
  const click = async (sel, name) => { const l = typeof sel === 'string' ? p.locator(sel).first() : sel; await l.waitFor({ state: 'visible', timeout: 15000 }); phone ? await l.tap({ timeout: 10000 }) : await l.click({ timeout: 10000 }); await wait(300) }
  const button = (t, exact = false) => p.getByRole('button', { name: t, exact }).first()
  const door = async w => { await click(p.locator('nav.doors button', { hasText: w })); await wait(500) }
  const calm = () => until(() => !document.documentElement.classList.contains('in-moment') && __hc.stage.idle, null, 90000)
  const shut = async () => { await ev(() => __hc.ui.ui?.close()); await wait(400) }
  const step = async (name, f) => { if (pick && !pick.includes(name)) return; const t = Date.now(); try { const x = await f(); c.ok(x !== false, `${size} ${name}`, `${((Date.now() - t) / 1000).toFixed(1)} s${typeof x === 'string' ? '  ' + x : ''}`) } catch (e) { c.ok(false, `${size} ${name}`, String(e.message).split('\n')[0]); await p.screenshot({ path: `${SHOTS}${size}-FAILED-${name}.png` }).catch(() => {}); await ev(() => { __hc.ui.ui?.close() }).catch(() => {}) } }

  await open('', 'first visit'); await wait(2200)
  const always = pick; if (always) { await click('.begin'); await calm() }
  await step('begin', async () => { await shot('title'); await click('.begin'); await calm(); await wait(1500); await shot('first-lesson'); return ev(() => __hc.stats.mode === 'city') })
  await step('tap', async () => { await ev(() => __hc.jump(9)); await until(() => { const d = __hc.view.stats().d, w = window, same = w.__d === d; w.__d = d; return same && d < 900 }, null, 15000); await wait(300); const m = await ev(() => __hc.long.s.cash[0]); await tapPlot(25); await shot('tapped'); await shut(); return (await ev(() => __hc.long.s.cash[0])) > m })
  await step('buy', async () => {
    await ev(() => { __hc.money(4000); __hc.jump(12) }); await wait(1800); await shot('second-lesson')
    const q = await ev(() => { let b = -1, v = 1e9; for (let q = 0; q < 120; q++) if (!__hc.S.canBuy(__hc.long, q) && Math.abs(__hc.long.s.map.dist[25 * 120 + q] - 1) < v) { v = Math.abs(__hc.long.s.map.dist[25 * 120 + q] - 1); b = q } return b })
    await tapPlot(q); await wait(900); await shot('choosing'); const k = await ev(() => __hc.long.s.cnt[0]); await click('.typestrip .yes'); await wait(900); await shot('built'); await shut(); return (await ev(() => __hc.long.s.cnt[0])) === k + 1 })
  await step('upgrade', async () => { await tapPlot(25); await wait(700); await shot('deed'); const l = await ev(() => __hc.long.s.lv[25]); await click('button.dact'); await wait(500); await shot('raised'); await shut(); return (await ev(() => __hc.long.s.lv[25])) > l })
  await step('runner', async () => {
    await ev(() => { __hc.money(20000); const s = __hc.long.s; let n = 0; const near = [...Array(120).keys()].sort((a, b) => s.map.dist[25 * 120 + a] - s.map.dist[25 * 120 + b]); for (const q of near) if (n < 5 && !__hc.app.do.build(q, 1 + (n % 2))) n++; __hc.jump(20) }); await wait(1500); await shot('street')
    await door('Runners'); await shot('runner-waiting')
    const own = await ev(() => { const s = __hc.long.s, a = []; for (let q = 0; q < 120; q++) if (s.own[q] === 0 && s.ty[q] !== 6) a.push(q); return a })
    const pts = []; for (const q of own) { const h = await hit(q); if (h) pts.push(h) } if (pts.length < 3) throw new Error('only ' + pts.length + ' places in reach of the thumb')
    // around the middle, so the loop does not cross itself
    const mx = pts.reduce((a, q) => a + q.x, 0) / pts.length, my = pts.reduce((a, q) => a + q.y, 0) / pts.length; pts.sort((a, q) => Math.atan2(a.y - my, a.x - mx) - Math.atan2(q.y - my, q.x - mx))
    await drag(pts); await wait(500); await shot('round-drawn'); await shut(); const r = await ev(() => __hc.long.s.run[0][0]?.stops.length || 0); return r >= 3 && r + ' stops' })
  await step('rival', async () => { await ev(() => __hc.jump(Math.max(1, 310 - __hc.long.s.t))); await until(() => document.documentElement.classList.contains('in-moment'), null, 20000); await wait(2500); await shot('arrival'); await click(button('Good evening')).catch(async () => { await wait(6000); await click(button('Good evening')) }); await calm(); await wait(600); await shot('two-moguls'); await door('Rival'); await shot('dossier'); await p.keyboard.press('g'); await wait(200); await shut(); return ev(() => __hc.long.phase === 1) })
  await step('eight-hours', async () => {
    const t = await ev(() => { __hc.save(true); return __hc.long.s.t }); await p.close(); await open(',ahead=28800', 'after eight hours'); await wait(1200); await shot('return-title'); await click('.begin'); await until(() => __hc.stats.job === false, null, 60000); await wait(3500); await shot('homecoming-hours')
    await until(() => document.querySelector('.press.down'), null, 60000); await wait(1300); await shot('homecoming-paper'); await click(button('To the city')); await calm(); await wait(800); await shot('home-again'); const u = await ev(() => __hc.long.s.t); return u - t >= 28800 && `day ${Math.floor(t / 240)} to ${Math.floor(u / 240)}` })
  await step('grown', async () => { await ev(t => __hc.seat(t), packed); await wait(1500); await ev(() => __hc.view.flyOver({ ms: 1 })); await wait(1200); await shot('grown-city'); await ev(() => __hc.view.flyTo(25, { ms: 1, zoom: 1.6 })); await wait(1200); await shot('grown-close'); await door('Runners'); await shot('grown-runners'); await shut(); await door('City'); await shot('city-sheet'); await shut(); return true })
  await step('keep', async () => { await click('button.purse'); await wait(600); await shot('ledger'); const x = await ev(() => __hc.app.exportText()); const own = await ev(() => __hc.long.s.own.join())
    await p.locator('.ledger textarea').scrollIntoViewIfNeeded(); await click(button('Copy the city')); await wait(500); const held = await ev(() => navigator.clipboard.readText()); await shut(); await ev(() => __hc.app.restart()); await wait(500); await calm(); const gone = await ev(() => __hc.long.s.cnt[0] === 1)
    await click('button.purse'); await p.locator('.ledger textarea').scrollIntoViewIfNeeded(); await p.locator('.ledger textarea').fill(held); await shot('bring-back'); await click(button('Bring one back')); await wait(1200); const yes = button(/bring|open|yes|put/i); if (await ev(() => __hc.long.s.cnt[0] === 1)) await click(yes).catch(() => {}); await wait(800); await shut(); await shot('brought-back')
    return gone && (await ev(() => __hc.long.s.own.join())) === own && `${(x.length / 1024).toFixed(1)} KB` })
  await step('era', async () => {
    const e = await ev(() => { __hc.ripe(); __hc.jump(1); return __hc.long.era }); await wait(1200); await shot('ripe'); await ev(() => __hc.stage.turn()); await wait(2600); await shot('era-1')
    for (let i = 0; i < 6 && !(await p.locator('button.sign').isVisible().catch(() => false)); i++) { await p.locator('.btn.ox:visible').last().click({ timeout: 8000 }); await wait(1300); await shot('era-' + (i + 2)) }
    const s = await p.locator('button.sign').boundingBox(), x = s.x + s.width / 2, y = s.y + s.height / 2; if (phone) await touch('touchStart', x, y); else { await p.mouse.move(x, y); await p.mouse.down() } await until(e => __hc.long.era > e, e, 12000); if (phone) await touch('touchEnd'); else await p.mouse.up()
    await wait(2500); await shot('era-turning'); await wait(4000); await shot('era-turned'); await p.keyboard.press('Escape'); await calm().catch(() => {}); await wait(900); await shot('new-era'); return `era ${e} to ${await ev(() => __hc.long.era)}` })
  await step('finale', async () => { await ev(() => { __hc.stage.invite() }); await wait(2500); await shot('invitation'); await click(button(/table|sit|take|come|accept/i)).catch(() => click('.btn.ox')); await until(() => __hc.app.mode === 'finale', null, 15000); await calm().catch(() => {}); await wait(2500); await shot('finale-opening')
    await ev(() => { for (let i = 0; i < 40; i++) { __hc.jump(41); const s = __hc.game.s; for (let q = 0; q < 120; q++) if (s.own[q] === 0) { __hc.app.do.tap(q); __hc.app.do.upgrade(q) } for (let q = 0; q < 120; q++) __hc.app.do.build(q, i % 3) } }); await wait(1500); await shot('finale-middle')
    await ev(() => __hc.jump(15000)); await until(() => __hc.app.duels.length > 0, null, 30000); await wait(3000); await shot('finale-over'); for (let i = 0; i < 3 && !(await button('Watch it again').isVisible().catch(() => false)); i++) { await p.locator('.skip:visible').first().click({ timeout: 3000 }).catch(() => {}); await wait(2500) } await wait(1200); await shot('finale-word')
    await click(button('Watch it again')); await until(() => __hc.app.mode === 'watch', null, 15000); await wait(4000); await shot('replay'); await ev(() => __hc.app.seek(0.6)); await wait(1500); await shot('replay-later'); await ev(() => { __hc.app.seek(0.9999); __hc.app.pause(false) }); await until(() => __hc.app.playback?.duel.exact !== undefined || !__hc.app.playback?.playing, null, 40000); const ok = await ev(() => __hc.app.playback.duel.exact)
    await click(button('Leave')); await until(() => __hc.app.mode === 'city', null, 20000); await calm(); await wait(700); await shot('back-in-the-city'); return ok !== false && `exact ${ok}` })
  await step('through-time', async () => { await ev(() => __hc.app.watchTime()); await wait(3000); await shot('through-time'); await ev(() => __hc.app.stopWatching()); await wait(500); return ev(() => __hc.app.mode === 'city') })
  await step('nothing-broke', async () => { const f = await ev(() => ({ n: __hc.stats.faults, a: [...__hc.faults].map(x => x.slice(0, 300)) })); const s = await ev(() => { const { ms, work, quality, draws, triangles } = __hc.stats; return JSON.stringify({ ms, work, quality, draws, triangles }) }); if (f.n) console.log(f.a.join('\n')); return f.n === 0 && s })
  await ctx.close()
}
for (const e of new Set(errors)) c.ok(false, e)
await b.close(); site.close()
console.log(c.bad ? c.bad + ' failed' : 'all good'); process.exitCode = c.bad ? 1 : 0
