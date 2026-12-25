// The city as a surveyor would draw it: every lot in its true shape, inked on cream, tinted by who owns it.
import { markup } from './kit.ts'
import { makeLayout } from '../city/layout.ts'
import { DISTRICTS, N } from '../../core/map.ts'
import type { Game } from '../types.ts'
let cache: { seed: number; body: string; vb: number[]; at: number[][] } | null = null
function plate(g: Game): NonNullable<typeof cache> {
  if (cache && cache.seed === g.s.seed) return cache
  const L = makeLayout(g.s.seed), f = (x: number) => x.toFixed(0)
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, body = ''
  const c: number[][] = Array.from({ length: 8 }, () => [0, 0, 0])
  for (const l of L.lots) {
    for (const [x, y] of l.poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    const d = g.s.map.dis[l.p]; c[d][0] += l.c[0]; c[d][1] += l.c[1]; c[d][2]++
    body += `<path data-p="${l.p}" d="M${l.poly.map(q => f(q[0]) + ' ' + f(q[1])).join('L')}Z"/>`
  }
  return (cache = { seed: g.s.seed, body, vb: [x0 - 14, y0 - 14, x1 - x0 + 28, y1 - y0 + 28], at: c.map(a => [a[0] / a[2], a[1] / a[2]]) })
}
export class Survey {
  el: SVGSVGElement; private lots: SVGElement[] = []; private last: string[] = []; private wards: SVGElement[]
  constructor(g: Game, pick: (district: number) => void) {
    const p = plate(g), [x, y, w, h] = p.vb, fs = w / 24
    this.el = markup<SVGSVGElement>(`<svg class="survey" viewBox="${p.vb.map(v => v.toFixed(0)).join(' ')}" style="aspect-ratio:${(w / h).toFixed(3)}" role="img" aria-label="Plan of the city">
      <defs><pattern id="svh" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(38)"><path d="M0 0V9" stroke="#5b432c" stroke-width="1.400" opacity=".5"/></pattern></defs>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#b9c3bd"/><g class="waves">${waves(x, y, w, h)}</g><g class="land">${p.body.replace(/ data-p="\d+"/g, '')}</g><g class="lots">${p.body}</g>
      <g class="names" font-size="${fs.toFixed(1)}">${p.at.map((a, d) => `<g data-d="${d}" class="ward"><text x="${a[0].toFixed(0)}" y="${a[1].toFixed(0)}" text-anchor="middle">${DISTRICTS[d]}</text></g>`).join('')}</g></svg>`)
    this.el.querySelectorAll<SVGElement>('[data-p]').forEach(e => { this.lots[+e.dataset.p!] = e })
    this.wards = Array.from(this.el.querySelectorAll<SVGElement>('.ward'))
    this.el.addEventListener('click', e => { const t = (e.target as Element).closest('[data-p],[data-d]') as SVGElement | null; if (t) pick(t.dataset.d ? +t.dataset.d : g.s.map.dis[+t.dataset.p!]) })
    this.refresh(g, [])
  }
  refresh(g: Game, holds: number[]): void {
    const s = g.s
    for (let p = 0; p < N; p++) { const k = s.own[p] === 0 ? 'y' : s.own[p] === 1 ? 'h' : 'n', key = k + (s.own[p] >= 0 ? Math.min(3, (s.lv[p] / 12) | 0) : '') + (s.trb[p] >= 20 ? 't' : ''); if (key !== this.last[p]) { this.last[p] = key; this.lots[p]?.setAttribute('class', 'lot ' + k + ' v' + key.slice(1, 2) + (key.endsWith('t') ? ' tr' : '')) } }
    holds.forEach((h, d) => this.wards[d].setAttribute('class', 'ward ' + (h === 0 ? 'y' : h === 1 ? 'h' : '')))
  }
}
function waves(x: number, y: number, w: number, h: number): string { let o = ''; for (let i = 0; i < 26; i++) { const yy = y + (h * (i + 0.5)) / 26; o += `<path d="M${x} ${yy.toFixed(0)}q${(w / 16).toFixed(0)} -7 ${(w / 8).toFixed(0)} 0t${(w / 8).toFixed(0)} 0 ${(w / 8).toFixed(0)} 0 ${(w / 8).toFixed(0)} 0 ${(w / 8).toFixed(0)} 0 ${(w / 8).toFixed(0)} 0 ${(w / 8).toFixed(0)} 0"/>` } return o }
