// The rough first version: the real rules and the real city behind a small interface. Kept as a fallback.
import * as S from '../../core/solo.ts'
import * as E from '../../core/engine.ts'
import { DISTRICTS } from '../../core/map.ts'
import { City } from '../city/city.ts'
import { speak, placeName } from '../voices.ts'
const $ = (i: string) => document.getElementById(i)!
const KEY = 'half-the-city-rough'
const U = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion', 'quintillion', 'sextillion', 'septillion']
function parts(x: number): [string, string] { if (x < 1e5) return [Math.floor(x).toLocaleString('en-US'), '']; let i = 0; while (x >= 1000 && i < 8) { x /= 1000; i++ } return [x < 10 ? x.toFixed(2) : x < 100 ? x.toFixed(1) : x.toFixed(0), U[i]] }
const money = (x: number) => { if (x > 0 && x < 10) return x.toFixed(1); return parts(x).join(' ').trim() }
let g: S.Game, view: any, base = 0, sel = -1, type = -1, last = 0, sayT = -1, sayUntil = 0, tick = 0
const wall = () => Date.now() / 1000
const now = () => Math.max(g.s.t, wall() - base)
function save(): void { try { const o = JSON.stringify({ at: wall(), g: S.pack(g) }); const a = localStorage.getItem(KEY); if (a) localStorage.setItem(KEY + '-b', a); localStorage.setItem(KEY, o) } catch { /* private mode */ } }
function load(): number { for (const k of [KEY, KEY + '-b']) try { const o = JSON.parse(localStorage.getItem(k) || ''); g = S.unpack(o.g); return Math.max(0, Math.min(5184000, wall() - o.at)) } catch { /* next */ } g = S.createGame(((Math.random() * 1e9) | 0) + 1); return 0 }
const name = (p: number) => { try { return placeName(g, p, g.s.ty[p]) } catch { return E.TYPES[g.s.ty[p]] || 'Empty lot' } }
function loops(): void { const R = E.planRoutes(g.s, 0); for (let i = 0; i < Math.min(R.length, S.runners(g)); i++) S.setRunner(g, i, R[i], S.DEFAULT_CARDS) }
function say(html: string, ms = 7000): void { $('say').innerHTML = html; $('say').style.opacity = '1'; sayUntil = performance.now() + ms }
function close(): void { sel = -1; type = -1; view.select(-1); view.overlay(null); $('nums').innerHTML = ''; $('deed').className = '' }
let nums: number[][] = []
function deltas(k: number, n = 1): void { nums = S.preview(g, sel, k, n).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 9); $('nums').innerHTML = nums.map(([, d]) => `<span style="color:${d > 0 ? '#ffd48a' : '#ff9d86'}">${d > 0 ? '+' : '−'}${money(Math.abs(d))}</span>`).join('') }
function deed(): void {
  const s = g.s, p = sel, d = $('deed')
  if (p < 0) return
  const o = s.own[p], k = s.ty[p]
  if (o === 0 && k >= 0) {
    const n = S.levelsFor(g, p, 1), ten = S.levelsFor(g, p, 10), most = S.levelsFor(g, p, 0), lk = S.leak(g, p), tr = s.trb[p]
    d.innerHTML = `<div id="x">×</div><h2>${name(p)}</h2><p>${E.TYPES[k]}, ${DISTRICTS[s.map.dis[p]]}, floor ${s.lv[p]}</p><p>Earns <b>${money(s.rate[p])}</b> a second${tr >= 10 ? `. <b style="color:#a3240c">${tr >= 20 ? 'On strike' : 'Grumbling'}</b>` : lk > 0.05 ? `. ${Math.round(lk * 100)}% is lost: nobody empties the till in time` : ''}</p><div class="row">${k === 6 ? '' : `<button data-u="1" ${n.cost > s.cash[0] ? 'disabled' : ''}>Raise<br>${money(n.cost)}</button><button data-u="10" ${ten.cost > s.cash[0] ? 'disabled' : ''}>Ten floors<br>${money(ten.cost)}</button><button data-u="0" ${most.n < 1 ? 'disabled' : ''}>Most (${most.n})<br>${money(most.cost)}</button>`}${tr >= 1 ? `<button class="q" data-c="1">Calm<br>${money(E.calmCost(s, p))}</button>` : ''}</div>`
  } else if (o === 1) {
    const ok = E.takeable(s, 0, p)
    d.innerHTML = `<div id="x">×</div><h2>${k >= 0 ? name(p) : 'His lot'}</h2><p>${k >= 0 ? E.TYPES[k] : ''} of ${S.MOGULS[g.mogul]?.name || 'your rival'}, earning ${money(s.rate[p])} a second</p><p>${ok ? 'Troubled or neglected, and you surround it.' : 'To buy him out, own most of its neighbours and wait for trouble or neglect.'}</p><div class="row"><button data-b="1" ${!ok || E.takePrice(s, p) > s.cash[0] ? 'disabled' : ''}>Offer ${money(E.takePrice(s, p))}</button></div>`
  } else {
    const why = S.canBuy(g, p)
    if (why) { d.innerHTML = `<div id="x">×</div><h2>To let</h2><p>${why[0].toUpperCase() + why.slice(1)}.</p>` }
    else {
      if (type < 0) { type = 0; for (let t = 0; t < 9; t++) if (S.unlocked(g, t) && S.buildCost(g, p, t) <= s.cash[0] && t !== 6) type = t }
      const c = S.buildCost(g, p, type)
      d.innerHTML = `<div id="x">×</div><h2>What goes here?</h2><div id="types">${E.TYPES.map((t, i) => S.unlocked(g, i) ? `<div data-t="${i}" class="${i === type ? 'on' : ''}"><b>${t}</b>${money(S.buildCost(g, p, i))}</div>` : i && S.unlocked(g, i - 1) ? `<div class="no"><b>${t}</b>after ${money(g.s.unlocks![i])} earned</div>` : '').join('')}</div><div class="row"><button data-k="1" ${c > s.cash[0] ? 'disabled' : ''}>Open a ${E.TYPES[type]} for ${money(c)}</button></div>`
      view.overlay({ ghost: { p, type }, marks: [{ p, as: 'can' }], deltas: nums, dim: 0.25 })
    }
  }
  d.className = 'on'
}
function pick(p: number): void {
  if (p < 0) { close(); return }
  sel = p; type = -1; nums = []; $('nums').innerHTML = ''; view.select(p); view.overlay(null)
  if (g.s.own[p] === 0) { const x = S.tap(g, p); if (x > 0) view.burst('collect', p, x) }
  deed(); if (g.s.own[p] < 0 && !S.canBuy(g, p)) deltas(type)
}
function click(e: Event): void {
  const el = (e.target as HTMLElement).closest('[data-u],[data-k],[data-t],[data-c],[data-b],#x') as HTMLElement | null
  if (!el || (el as HTMLButtonElement).disabled) return
  S.advance(g, now())
  if (el.id === 'x') { close(); return }
  const D = el.dataset, p = sel
  if (D.t) { type = +D.t; deltas(type); deed(); return }
  if (D.u !== undefined) { const t = (g.s.lv[p] / 10) | 0; if (!S.upgrade(g, p, +D.u)) view.burst(((g.s.lv[p] / 10) | 0) > t ? 'tier' : 'upgrade', p) }
  if (D.c) { if (!S.calm(g, p)) view.burst('calm', p) }
  if (D.b) { const r = S.bid(g, p); say(r || 'The offer is made. He has until midnight to answer it.') }
  if (D.k) { if (!S.build(g, p, type)) { view.overlay(null); $('nums').innerHTML = ''; nums = []; view.burst('build', p) } }
  save(); deed()
}
function hud(): void {
  const s = g.s, a = E.income(s, 0), b = E.income(s, 1), c = parts(s.cash[0]), h = E.districts(s)
  $('cash').innerHTML = `${c[0]}${c[1] ? `<i>${c[1]}</i>` : ''}`; $('rate').textContent = `+ ${money(a)} a second`
  const m = Math.floor((s.t % 240) * 6); $('day').textContent = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}, day ${Math.floor(s.t / 240) + 1}`
  ;($('bar').firstChild as HTMLElement).style.width = `${a + b > 0 ? (a / (a + b)) * 100 : 100}%`
  $('who').textContent = s.cnt[1] ? `You ${s.cnt[0]} (${h[0]} districts), ${S.MOGULS[g.mogul].name} ${s.cnt[1]} (${h[1]})` : `You own ${s.cnt[0]}`
  const n = S.runners(g), dock = $('dock'), want = (n ? 'r' : '') + (S.canTurn(g) ? 'e' : '') + (g.event && g.event.choice < 0 && !g.event.done ? 'v' : '') + (sel < 0)
  if (dock.dataset.w !== want) { dock.dataset.w = want; dock.innerHTML = sel >= 0 ? '' : (n ? '<button data-r="1">Send runners</button>' : '') + (S.canTurn(g) ? '<button data-e="1">Turn the era</button>' : '') }
}
function frame(t: number): void {
  const dt = Math.min(100, t - last); last = t
  S.advance(g, now()); view.sync(g, now()); view.frame(dt)
  if (++tick % 12 === 0) { hud(); if (sel >= 0 && g.s.own[sel] >= 0) { const f = document.querySelector('#deed :active'); if (!f) deed() } }
  if (nums.length) { const sp = $('nums').children; nums.forEach(([p], i) => { const a = view.anchor(p), e = sp[i] as HTMLElement; if (e) { e.style.left = a.x + 'px'; e.style.top = a.y - 12 + 'px'; e.style.opacity = a.on ? '1' : '0' } }) }
  const l = g.say[g.say.length - 1]
  if (l && l.t > sayT) { sayT = l.t; let w = ''; try { w = speak(g, l) } catch { /* no line */ } if (w) say(`${w}<b>${l.who < 7 ? S.MOGULS[l.who].name : ''}</b>`) }
  if (sayUntil && t > sayUntil) { sayUntil = 0; $('say').style.opacity = '0' }
  requestAnimationFrame(frame)
}
async function boot(): Promise<void> {
  const away = load(), cv = $('c') as HTMLCanvasElement
  let r: S.Report | null = null
  if (away > 60) r = S.fastForward(g, g.s.t + away, 4); else S.advance(g, g.s.t + away)
  base = wall() - g.s.t; sayT = g.say.length ? g.say[g.say.length - 1].t : -1
  view = new City(); await view.start(cv, g, (f: number) => { $('st').textContent = `Lighting the streets, ${Math.round(f * 100)}%` })
  view.sync(g, now()); $('title').style.opacity = '0'; setTimeout(() => $('title').remove(), 1000)
  view.flyTo(25, { ms: 1200 })
  if (r) say(`While you were away your runners brought in ${money(r.earned)}.${r.wasted > 0 ? ` ${money(r.wasted)} was lost at full tills.` : ''}${r.lost.length ? ` He took ${r.lost.length} of your places.` : ''}`, 14000)
  else if (g.s.cnt[0] < 2) say('That little light is yours. Tap it to empty the till, then tap a dark house beside it.', 12000)
  const P = new Map<number, number[]>(); let moved = 0, pin = 0
  cv.addEventListener('pointerdown', e => { P.set(e.pointerId, [e.clientX, e.clientY]); if (P.size === 1) moved = 0; cv.setPointerCapture(e.pointerId) })
  cv.addEventListener('pointermove', e => { const q = P.get(e.pointerId); if (!q) return; const dx = e.clientX - q[0], dy = e.clientY - q[1]; q[0] = e.clientX; q[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy); if (P.size === 1) { if (moved > 8) view.pan(dx, dy) } else { const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pin) view.zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pin); pin = d } })
  const up = (e: PointerEvent) => { if (P.size === 1 && moved <= 8 && e.type === 'pointerup') { S.advance(g, now()); pick(view.pick(e.clientX, e.clientY)) } P.delete(e.pointerId); pin = 0 }
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up)
  cv.addEventListener('wheel', e => { e.preventDefault(); view.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)) }, { passive: false })
  $('deed').addEventListener('click', click)
  $('dock').addEventListener('click', e => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; if (b.dataset.r) { loops(); save(); say('Your runners are walking the richest loops. They empty tills, calm trouble and raise places when money is plentiful.') } if (b.dataset.e) { let q = -1; for (let p = 0; p < 120; p++) if (g.s.own[p] === 0 && g.s.ty[p] >= 0 && (q < 0 || g.s.rate[p] > g.s.rate[q])) q = p; S.turnEra(g, q, 0); save() } })
  addEventListener('resize', () => view.resize()); addEventListener('pagehide', save); setInterval(save, 10000)
  document.addEventListener('visibilitychange', () => { if (document.hidden) save() })
  ;(window as any).__rough = { get g() { return g }, view, pick }
  requestAnimationFrame(t => { last = t; frame(t) })
}
boot().catch(e => { $('st').textContent = 'The city could not be drawn: ' + (e && e.message || e) })
