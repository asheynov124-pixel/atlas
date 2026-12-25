// Harness: test.html?t=1200&seed=7&p=25&zoom=1.3&over=1 . window.city, window.g
import { City } from './city.ts'
import { autoplay } from '../../core/autoplay.ts'
import * as S from '../../core/solo.ts'
const Q = new URLSearchParams(location.search), n = (k: string, d: number) => (Q.has(k) ? +Q.get(k)! : d), note = document.getElementById('n')!, w = window as any
async function go(): Promise<void> {
  const secs = n('t', 60), g = secs ? autoplay(n('seed', 7), secs, 5) : S.createGame(n('seed', 7)), c = new City(), el = document.getElementById('c') as HTMLCanvasElement; w.g = g; w.city = c; w.S = S; if (Q.has('q')) c.setQuality(n('q', 1))
  await c.start(el, g, f => { note.textContent = Math.round(f * 100) + '%' }); let clock = g.s.t, prev = performance.now(); w.auto = !Q.has('hold'); w.speed = n('speed', 1)
  if (Q.has('over')) c.flyOver({ ms: 0 }); else if (Q.has('p') || Q.has('zoom')) c.flyTo(n('p', 25), { zoom: n('zoom', 1.3), ms: 0 })
  w.step = (dt: number) => { clock += (dt / 1000) * w.speed; if (Math.floor(clock) > g.s.t) S.advance(g, Math.floor(clock)); c.sync(g, clock); c.frame(dt) }
  const loop = (t: number) => { if (w.auto) w.step(Math.min(100, t - prev)); prev = t; const s = c.stats(); if (!Q.has('clean')) note.textContent = `${s.ms} ms  ${s.draws} draws  ${s.triangles} tri  d ${s.d}\nshaders ${s.shaders | 0}  city ${s.city | 0}  total ${s.total | 0}`; else note.textContent = ''; requestAnimationFrame(loop) }; requestAnimationFrame(loop)
  const pts = new Map<number, { x: number; y: number }>(); let sum = 0; el.onpointerdown = e => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); sum = 0; el.setPointerCapture(e.pointerId) }; el.onpointermove = e => { const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; if (pts.size === 1) { sum += Math.abs(dx) + Math.abs(dy); c.pan(dx, dy) } else { const o = [...pts].find(k => k[0] !== e.pointerId)![1], a = Math.hypot(p.x - o.x, p.y - o.y), b = Math.hypot(e.clientX - o.x, e.clientY - o.y); c.zoomAt((o.x + e.clientX) / 2, (o.y + e.clientY) / 2, b / a) } p.x = e.clientX; p.y = e.clientY }; el.onpointerup = e => { pts.delete(e.pointerId); if (sum < 8) { const p = c.pick(e.clientX, e.clientY); c.select(p); if (p >= 0 && g.s.own[p] === 0 && S.tap(g, p) > 0) c.burst('collect', p, 0.5) } }; el.onwheel = e => c.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); addEventListener('resize', () => c.resize()); w.ready = true
}
go().catch(e => { note.textContent = String(e && e.stack || e); w.failed = String(e && e.stack || e) })
