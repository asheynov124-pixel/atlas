// HALF THE CITY, drawn by hand as Didone capitals: hairlines first, then the heavy stems rise like towers.
// Cap height is 100. Every glyph keeps its stems and hairlines apart so they can be animated apart.
interface Glyph { w: number; stem: string[]; hair: string[] }
const T = 21, h = 2.2, S = 7.5 // stem, hairline, how far a serif stands out
const f = (n: number): string => (Math.round(n * 100) / 100).toString()
const poly = (...p: number[]): string => { let d = 'M'; for (let i = 0; i < p.length; i += 2) d += (i ? 'L' : '') + f(p[i]) + ' ' + f(p[i + 1]); return d + 'Z' }
const box = (x: number, y: number, w: number, t: number): string => poly(x, y, x + w, y, x + w, y + t, x, y + t)
/** hairline serif under or over a stem, with the faintest bracket */
const serif = (x0: number, x1: number, y: number, up: boolean): string => {
  const d = up ? 1 : -1, y0 = up ? y : y, a = x0 + S, b = x1 - S
  return `M${f(x0)} ${f(y0)}H${f(x1)}V${f(y0 + d * h)}H${f(b + 3)}Q${f(b)} ${f(y0 + d * h)} ${f(b)} ${f(y0 + d * (h + 3))}H${f(a)}Q${f(a)} ${f(y0 + d * h)} ${f(a - 3)} ${f(y0 + d * h)}H${f(x0)}Z`
}
const stemAt = (g: Glyph, x: number, top = true, bot = true): void => {
  g.stem.push(box(x, top ? h : 0, T, 100 - (top ? h : 0) - (bot ? h : 0)))
  if (top) g.hair.push(serif(x - S, x + T + S, 0, true))
  if (bot) g.hair.push(serif(x - S, x + T + S, 100, false))
}
/** the beak at the end of an arm */
const beak = (x: number, y: number, len: number): string => `M${f(x)} ${f(y)}V${f(y + len)}H${f(x - 1.6)}Q${f(x - 3.4)} ${f(y + len * 0.36)} ${f(x - 15)} ${f(y + Math.sign(len) * h)}V${f(y)}Z`
const beakL = (x: number, y: number, len: number): string => `M${f(x)} ${f(y)}V${f(y + len)}H${f(x + 1.6)}Q${f(x + 3.4)} ${f(y + len * 0.36)} ${f(x + 15)} ${f(y + Math.sign(len) * h)}V${f(y)}Z`
const flag = (x: number, y: number, r: number): string => `M${f(x)} ${f(y - r)}V${f(y + r)}H${f(x - 1.5)}Q${f(x - 2.6)} ${f(y + h / 2)} ${f(x - 10)} ${f(y + h / 2)}V${f(y - h / 2)}Q${f(x - 2.6)} ${f(y - h / 2)} ${f(x - 1.5)} ${f(y - r)}Z`

const G: Record<string, () => Glyph> = {
  H: () => { const g: Glyph = { w: 92, stem: [], hair: [] }; stemAt(g, S); stemAt(g, 92 - S - T); g.hair.push(box(S + T, 49, 92 - 2 * S - 2 * T, h)); return g },
  I: () => { const g: Glyph = { w: 2 * S + T, stem: [], hair: [] }; stemAt(g, S); return g },
  L: () => { const g: Glyph = { w: 74, stem: [], hair: [] }; stemAt(g, S); g.hair.push(box(S + T, 100 - h, 74 - S - T, h), beak(74, 100, -34)); return g },
  F: () => { const g: Glyph = { w: 72, stem: [], hair: [] }; stemAt(g, S); g.hair.push(box(S + T, 0, 72 - S - T, h), beak(72, 0, 30), box(S + T, 48, 24, h), flag(S + T + 26, 49.1, 12)); return g },
  E: () => { const g: Glyph = { w: 76, stem: [], hair: [] }; stemAt(g, S); g.hair.push(box(S + T, 0, 72 - S - T, h), beak(72, 0, 28), box(S + T, 48, 24, h), flag(S + T + 26, 49.1, 12), box(S + T, 100 - h, 76 - S - T, h), beak(76, 100, -32)); return g },
  T: () => { const w = 84, x = (w - T) / 2, g: Glyph = { w, stem: [box(x, h, T, 100 - 2 * h)], hair: [] }; g.hair.push(box(0, 0, w, h), beak(w, 0, 32), beakL(0, 0, 32), serif(x - S - 2, x + T + S + 2, 100, false)); return g },
  A: () => { // apex slightly over the line, thin left leg, heavy right leg
    const w = 98, ax = 44, g: Glyph = { w, stem: [], hair: [] }, r = w - S - 2
    g.stem.push(poly(ax - 3, -2, ax + 6.5, -2, r, 100 - h, r - T - 2, 100 - h))
    g.hair.push(poly(ax - 0.4, 4.5, ax + 1.6, 10, 13.2, 100 - h, 10.4, 100 - h), box(23, 66, 44, h), serif(0, 25, 100, false), serif(r - T - 2 - S, r + S, 100, false))
    return g
  },
  Y: () => {
    const w = 94, x = 38, g: Glyph = { w, stem: [], hair: [] }
    g.stem.push(poly(7, h, 7 + T + 1, h, x + T, 55, x + T, 100 - h, x, 100 - h, x, 57))
    g.hair.push(poly(79, h, 82, h, x + T, 57, x + T - 1.4, 53.5), serif(0, 7 + T + 1 + S, 0, true), serif(67, w, 0, true), serif(x - S, x + T + S, 100, false))
    return g
  },
  C: () => {
    const w = 84, g: Glyph = { w, stem: [], hair: [] }, cx = 46, rx = 46, ry = 52, ix = T + 1.5 + 32, irx = 32, iry = 49.6
    const P: string[] = [], a0 = 0.72, n = 40
    for (let i = 0; i <= n; i++) { const a = -a0 - ((2 * Math.PI - 2 * a0) * i) / n; P.push(f(cx + rx * Math.cos(a) * (Math.cos(a) > 0 ? 0.86 : 1)) + ' ' + f(50 + ry * Math.sin(a))) }
    for (let i = n; i >= 0; i--) { const a = -a0 * 1.02 - ((2 * Math.PI - 2.04 * a0) * i) / n; P.push(f(ix + irx * Math.cos(a) * (Math.cos(a) > 0 ? 0.72 : 1)) + ' ' + f(50 + iry * Math.sin(a))) }
    g.stem.push('M' + P.join('L') + 'Z')
    const top = 50 - ry * Math.sin(a0), bx = cx + rx * Math.cos(a0) * 0.86
    g.hair.push(`M${f(bx + 1.6)} 0V34H${f(bx - 0.4)}Q${f(bx - 4)} ${f(top + 3)} ${f(bx - 20)} 3.4Q${f(bx - 6)} 6 ${f(bx - 1.2)} 12V0Z`)
    g.hair.push(`M${f(bx + 3)} 72Q${f(bx - 1)} 91 ${f(bx - 22)} 99.6Q${f(bx - 6)} 90 ${f(bx + 0.6)} 72Z`)
    return g
  },
}
const KERN: Record<string, number> = { AL: -1, LF: -2, HA: -5, IT: -1, TY: -10, CI: 2, LA: -4, TA: -10 }
export interface Word { svg: string; w: number; stems: { x: number; w: number }[] }
/** One word as groups: g.l > path.s (stems) + path.t (hairlines). gap = letterspacing in cap units. */
export function word(text: string, gap = 7): Word {
  let x = 0, out = ''
  const stems: Word['stems'] = []
  for (let i = 0; i < text.length; i++) {
    const g = G[text[i]]()
    if (i) x += gap + (KERN[text[i - 1] + text[i]] || 0)
    out += `<g class="l" transform="translate(${f(x)} 0)"><path class="t" d="${g.hair.join('')}"/><path class="s" d="${g.stem.join('')}"/></g>`
    x += g.w
  }
  return { svg: out, w: x, stems }
}
/** Lit windows down the straight stems of a word: [x, y, lit] in the word's own units. */
const STEMS: Record<string, number[]> = { H: [S, 92 - S - T], I: [S], L: [S], F: [S], E: [S], T: [(84 - T) / 2], A: [], Y: [], C: [] }
export function windows(text: string, gap: number, seed: number, share: number): string {
  let x = 0, d = '', r = seed
  const rnd = (): number => (r = (Math.imul(r, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff
  for (let i = 0; i < text.length; i++) {
    if (i) x += gap + (KERN[text[i - 1] + text[i]] || 0)
    for (const sx of STEMS[text[i]]) for (let row = 0; row < 11; row++) for (let c = 0; c < 3; c++) if (rnd() < share) d += box(x + sx + 3.6 + c * 5.2, 7.5 + row * 8, 3.2, 4.6)
    x += G[text[i]]().w
  }
  return d
}
let uid = 0
/**
 * The title, stacked: his bank above in cold light, the river, yours below in amber.
 * `plain` prints it in one ink (credits, the paper).
 */
export function titleMark(o: { plain?: string } = {}): string {
  const a = word('HALF'), b = word('CITY', 9), w = Math.max(a.w, b.w), id = 'tm' + ++uid
  const ax = (w - a.w) / 2, bx = (w - b.w) / 2
  const river = `M-6 131C${f(w * 0.12)} 126 ${f(w * 0.2)} 137 ${f(w * 0.33)} 132M${f(w * 0.67)} 131C${f(w * 0.8)} 125 ${f(w * 0.88)} 136 ${f(w + 6)} 130`
  const the = word('THE', 16), k = 0.17
  const ink = o.plain
  return `<svg class="hc-mark" viewBox="-8 -8 ${f(w + 16)} 278" role="img" aria-label="Half the City"><defs>
<linearGradient id="${id}c" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#f4fbff"/><stop offset=".55" stop-color="#d3eafa"/><stop offset="1" stop-color="#8fc0e6"/></linearGradient>
<linearGradient id="${id}w" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff3d8"/><stop offset=".45" stop-color="#ffdf9f"/><stop offset="1" stop-color="#f3a746"/></linearGradient></defs>
<g class="wd cold" transform="translate(${f(ax)} 0)" fill="${ink || `url(#${id}c)`}">${a.svg}${ink ? '' : `<path class="win" d="${windows('HALF', 7, 77, 0.34)}" fill="#33597c"/>`}</g>
<g class="the" transform="translate(${f(w / 2 - (the.w * k) / 2)} 122.500) scale(${k})" fill="${ink || '#f3e6cd'}">${the.svg}</g>
<path class="river" d="${river}" fill="none" stroke="${ink || '#cfe2ee'}" stroke-width="1.1"/>
<g class="wd warm" transform="translate(${f(bx)} 161)" fill="${ink || `url(#${id}w)`}">${b.svg}${ink ? '' : `<path class="win" d="${windows('CITY', 9, 41, 0.34)}" fill="#a8590f"/>`}</g></svg>`
}
