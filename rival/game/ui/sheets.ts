// The larger papers: the plan of the city, the rival's dossier, the ledger, a question that needs an answer, the turning of an era.
import { el, swap, put, cls, Sheet, button, choice, markup, clamp } from './kit.ts'
import { money, price, short, span, word, Word, cap, ordinal, share } from './format.ts'
import { TITLE, MANY, A, USE, mine } from './reasons.ts'
import { lamp, tick } from './glyphs.ts'
import { portrait } from './portraits.ts'
import { Survey } from './survey.ts'
import * as V from './words.ts'
import { openPaper } from './moments/newspaper.ts'
import { store } from './moments/common.ts'
import { N } from '../../core/map.ts'
import * as E from '../../core/engine.ts'
import * as S from '../../core/solo.ts'
import type { UI, Panel } from './ui.ts'
import type { Overlay, Game } from '../types.ts'

const meter = (f: number, c = ''): HTMLElement => el('div.meter' + c, el('i', { style: `transform:scaleX(${clamp(f, 0, 1).toFixed(3)})` }))
/** How far along on a road where every step multiplies: money and gates are felt on a log scale. */
const road = (x: number, to: number, from = 1): number => (x <= from ? 0 : Math.log(x / from) / Math.log(to / from))

/** A duel's opponent has no lease: asking the core for one there would throw, and the page would never open. */
const lease = (g: Game): number => (g.flags.finale ? 0 : S.leaseLeft(g))
export class CitySheet implements Panel {
  kind = 'city'; sheet: Sheet; private ui: UI; private map: Survey; private count = el('p.count.num'); private next = el('div.block'); private era = el('div.block'); private charter = el('div.block'); private kn = ''; private ke = ''; private photo: HTMLCanvasElement | null = null; private pt = -1
  constructor(ui: UI) {
    this.ui = ui; this.sheet = ui.sheet('plan', { title: 'The city', label: 'The city', onclose: () => ui.closed(this) })
    this.map = new Survey(ui.g, d => this.visit(d))
    this.sheet.body.append(this.map.el, this.count, this.walk, this.era, this.next, this.charter); this.refresh()
  }
  private visit(d: number): void { const s = this.ui.g.s; let b = -1; for (let p = 0; p < N; p++) if (s.map.dis[p] === d && (b < 0 || s.rate[p] > s.rate[b])) b = p; this.ui.close(); this.ui.app.view.flyTo(b, { zoom: 1.25, ms: 800, pad: this.ui.pad() }) }
  refresh(): void {
    const { ui } = this, g = ui.g, s = g.s, h = ui.holds(); this.map.refresh(g, h)
    put(this.count, `${cap(word(s.cnt[0]))} yours, ${s.cnt[1] ? word(s.cnt[1]) + ' ' + ({ his: 'his', her: 'hers', their: 'theirs' } as any)[V.they(g.mogul).pos] + ', ' : ''}${N - s.cnt[0] - s.cnt[1]} to let`)
    // the era and what it still asks
    const gate = S.gateOf(g), can = S.canTurn(g), e = s.earn[0], need = g.era * 2, fin = S.canFinale(g)
    const ke = [g.era, can, fin, g.beaten, (road(e, gate, 100) * 200) | 0, short(e)].join()
    if (ke !== this.ke) {
      this.ke = ke
      swap(this.era, el('h3', S.ERAS[g.era - 1]), el('p.softly', V.eraText(g.era).short),
        g.era < 4 ? [el('p.row', 'To begin ' + S.ERAS[g.era].replace('The', 'the') + ':'),
          el('ul.rules', el('li' + (e >= gate ? '.ok' : ''), markup(e >= gate ? tick() : lamp('dark', 11, 17)), el('span', `Earn ${money(gate)}. You have earned ${money(e)}.`, e < gate ? meter(road(e, gate, 100)) : null)),
            el('li' + (g.beaten >= need ? '.ok' : ''), markup(g.beaten >= need ? tick() : lamp('dark', 11, 17)), el('span', g.beaten >= need ? need === 2 ? 'Both rivals have left the city.' : Word(need) + ' rivals have left the city.' : `See off ${word(need)} rivals. ${g.beaten ? Word(g.beaten) + ' gone.' : 'None gone yet.'}`)))] : null,
        can ? button('Turn the era', () => ui.turn(), 'ox', { class: 'wide' }) : null,
        fin ? el('div', el('p.row', 'Somebody is at the door with a small suitcase. One duel, sixty days, one kiosk each.'), button('Open the door', () => { const r = ui.app.startFinale(); if (r) ui.sorry(r); else ui.close() }, 'ice', { class: 'wide' })) : null)
    }
    // the next kind of business
    let k = -1; if (s.unlocks) for (let i = 0; i < 9; i++) if (!S.unlocked(g, i) && (k < 0 || s.unlocks[i] < s.unlocks[k])) k = i
    const kn = k + ':' + (k >= 0 ? short(e) : '')
    if (kn !== this.kn) {
      this.kn = kn; this.next.hidden = k < 0
      if (k >= 0) { if (!this.photo || this.pt !== k) { this.photo = el<HTMLCanvasElement>('canvas.neg', { width: 150, height: 168 }); this.pt = k; ui.app.view.photo(mine(g)[0] ?? 25, this.photo, { type: k, level: 24 }) } swap(this.next, el('div.comes', el('span.frame.shade', this.photo), el('div', el('h3', 'Next: ' + A[k].replace(/^an? /, '')), el('p.softly', USE[k]), el('p.row.num', 'Once you have earned ' + short(s.unlocks![k]) + '.'), meter(road(e, s.unlocks![k], Math.max(1, s.unlocks![k] / 100)))))) }
    }
    this.charters()
    if (g.era === 4) { const c = S.crowdNext(g), a = S.crowdOn(g, S.dayOf(g)); put(this.walk, `The procession is in ${V.inDistrict(a)} for ${c.days} more day${c.days === 1 ? '' : 's'}. ${cap(V.inDistrict(c.district))} is next.`); this.walk.hidden = false }
  }
  private walk = el('p.row', { hidden: true })
  private kc = ''
  private charters(): void {
    const { ui } = this, g = ui.g, kc = g.era + ':' + g.s.charter + ':' + S.dayOf(g); if (kc === this.kc) return; this.kc = kc; this.charter.hidden = g.era < 2; if (g.era < 2) return
    const left = 30 - (S.dayOf(g) - (g.flags.charterDay || -99))
    swap(this.charter, el('h3', 'Charter'), S.CHARTERS.map((c, i) => el('button.pickrow' + (i === g.s.charter ? '.on' : ''), { onclick: () => { if (i === g.s.charter) return; ui.confirm(i ? 'Become ' + (i === 2 ? 'a Carnival' : i === 1 ? 'a Guild City' : 'a city of Deep Tills') + '?' : 'Tear up the charter?', V.CHARTER_TEXT[i].does + ' A charter stands for thirty days.', 'Sign it', () => { const e = ui.app.do.setCharter(i); if (e) ui.sorry(e); else ui.toast('Signed.') }) } }, markup(lamp(i === g.s.charter ? 'amber' : 'dark', 11, 17)), el('span', el('b', i ? c : 'No charter'), el('small', V.CHARTER_TEXT[i].does)))), left > 0 && left <= 30 ? el('p.softly', 'It can change in ' + word(left) + ' days.') : null)
  }
}

export class RivalSheet implements Panel {
  kind = 'rival'; sheet: Sheet; private ui: UI; private box = el('div'); private drawn = ''
  constructor(ui: UI) { this.ui = ui; this.sheet = ui.sheet('dossier', { title: ui.rivalName(), sub: V.cast(ui.g.mogul).epithet, label: 'The rival', onclose: () => ui.closed(this) }); this.sheet.body.append(this.box); this.refresh() }
  refresh(): void {
    const { ui } = this, g = ui.g, s = g.s, day = S.dayOf(g), h = ui.holds(), my = h.filter(x => x === 0).length, his = h.filter(x => x === 1).length, inc = short(E.income(s, 1))
    const key = [g.mogul, g.phase, day, my, his, inc, g.hold, g.hisHold, g.beaten, Math.ceil(lease(g)), g.sale, g.grip > 0.1].join(); if (key === this.drawn) return; this.drawn = key
    const c = V.cast(g.mogul), mo = S.MOGULS[g.mogul], fin = !!g.flags.finale, who = V.ID[g.mogul] || 'champion'
    const inv = new Array(9).fill(0); let tot = 0; for (let p = 0; p < N; p++) if (s.own[p] === 1 && s.ty[p] >= 0) { inv[s.ty[p]] += s.inv[p]; tot += s.inv[p] }
    const lean = inv.map((x, k) => ({ x, k })).filter(q => q.x > tot * 0.12).sort((a, b) => b.x - a.x).slice(0, 3)
    const need = mo?.need || 5, wins = (n: number, of: number, k: 'amber' | 'ice') => el('span.litrow', Array.from({ length: of }, (_, i) => markup(lamp(i < n ? k : 'dark', 12, 19))))
    const settle = Math.ceil(lease(g)), t = V.they(g.mogul)
    swap(this.box,
      el('div.face', markup(portrait(who, 'large')), el('div', el('p.about', c.about), el('p.softly', c.builds), g.phase === 1 || fin ? el('p.row.num', 'Earns ' + inc + ' a second from ' + word(s.cnt[1]) + ' place' + (s.cnt[1] === 1 ? '' : 's') + '.') : null)),
      g.phase === 2 && !fin ? el('p.large-print', ui.rivalName() + ' has not arrived yet. The houses across the river stand empty for ' + word(Math.max(1, Math.ceil((g.arrive - s.t) / E.DAY))) + (g.arrive - s.t > E.DAY ? ' more days.' : ' more day.')) : null,
      lean.length ? el('div.block', el('h3', 'Leans on'), ...lean.map(q => el('div.lean', el('span', cap(MANY[q.k])), meter(q.x / tot, '.ice'), el('i', share(q.x / tot))))) : null,
      fin ? el('div.block', el('h3', 'How this ends'), el('p.row', 'Whoever has collected the most money after sixty days. Or whoever leads seven of the eight districts for three days, from the fifteenth on.')) :
      g.phase === 1 ? el('div.block', el('h3', 'How to be rid of ' + t.obj),
        el('p.row', settle > 0 ? `The lease runs for ${settle > 10 ? settle : word(settle)} more day${settle === 1 ? '' : 's'}. Every place you take from ${t.obj} shortens it by ${word(S.HEART)}.` : 'The lease has run out, and the bank wants its money back.'),
        el('p.row', `${settle > 0 ? 'After that, lead' : 'Lead'} ${word(need)} of the eight districts`), el('div.goal', wins(my, 8, 'amber'), el('i', word(my) + ' now')),
        el('p.row', 'and hold them for three days'), el('div.goal', wins(g.hold, 3, 'amber'), el('i', g.hold ? word(g.hold) + ' held' : 'none yet')),
        g.sale >= 0 ? button(['See what ', t.sub, t.plural ? ' have' : ' has', ' to sell'], () => ui.openPlace(g.sale, true), 'ice', { class: 'wide' }) : null,
        el('p.softly', c.beat)) : null,
      g.phase === 1 && !fin && his >= 4 ? el('p.row.ill', g.hisHold >= 3 ? 'Five districts are lost, and a tenth of what you earn goes across the bridge every day.' : his >= 5 ? 'Five districts are lost. In ' + word(3 - g.hisHold) + (g.hisHold === 2 ? ' day' : ' days') + ' a tenth of what you earn goes across the bridge.' : 'One more district and ' + ui.rivalIn() + ' can put a toll on the bridges.') : null,
      (g.flags.truce || 0) > day ? el('p.row', 'There is a truce for ' + word(g.flags.truce - day) + (g.flags.truce - day === 1 ? ' more day.' : ' more days.')) : g.defector === 1 ? el('p.row', 'The bookkeeper works for you now.') : null,
      g.mem.length ? el('div.block', el('h3', 'Gone before'), el('ul.departed', g.mem.slice(-6).reverse().map(m => el('li', markup(portrait(V.ID[m.mogul], 'small')), el('span', el('b', V.nameOf(m.mogul)), el('small', `Left on day ${m.day + 1}, ${m.how === 1 ? 'bought out' : m.how === 2 ? 'burned out' : 'out-earned'}. You leaned on ${MANY[m.type]} in ${V.inDistrict(m.district)}.`)))))) : null)
  }
}

export class LedgerSheet implements Panel {
  kind = 'ledger'; sheet: Sheet; private ui: UI; private stats = el('dl.stats.num'); private chart = el('div.chart'); private savedEl = el('p.softly'); private t = 0; private frames: { t: number; inc: number[] }[] = []
  constructor(ui: UI) {
    this.ui = ui; this.sheet = ui.sheet('ledger', { title: 'Ledger', label: 'Ledger', onclose: () => ui.closed(this) })
    const st = ui.app.settings, vol = (label: string, k: 'sound' | 'music'): HTMLElement => { const i = el<HTMLInputElement>('input', { type: 'range', min: 0, max: 100, value: Math.round((st[k] as number) * 100), 'aria-label': label, oninput: () => ui.app.set({ [k]: +i.value / 100 } as any), onchange: () => ui.app.sound('tick') }); return el('label.vol', el('span', label), i) }
    const yn = (label: string, k: 'calm' | 'haptics', a: string, b: string): HTMLElement => el('div.vol', el('span', label), choice([a, b], st[k] ? 1 : 0, i => ui.app.set({ [k]: !!i } as any), label))
    const box = el<HTMLTextAreaElement>('textarea', { rows: 3, placeholder: 'Paste a city here', 'aria-label': 'A saved city' })
    const paper = el('div.duo', button('Today\u2019s paper', () => { ui.close(); void openPaper(ui.app) }, 'plain'), button('Watch it grow', () => { ui.close(); ui.app.watchTime() }, 'plain'))
    const duels = ui.app.duels
    this.sheet.body.append(this.chart, this.stats, paper,
      duels.length ? el('div.block', el('h3', 'Last duels'), duels.slice(0, 6).map(d => el('button.pickrow', { onclick: () => { ui.close(); ui.app.watch(d.id) } }, markup(lamp(d.won === 0 ? 'amber' : 'ice', 11, 17)), el('span', el('b', (d.won === 0 ? 'Won against ' : 'Lost to ') + d.rivalName), el('small', `${money(d.score[0])} against ${money(d.score[1])}, day ${d.day}. Watch it again.`)))), ui.club ? el('button.inkword', { onclick: () => ui.club!() }, 'Sit down with somebody at the Club') : null) : '',
      el('div.block.houserules', el('h3', 'House rules'), vol('Sound', 'sound'), vol('Music', 'music'), yn('Motion', 'calm', 'Full', 'Calm'), navigator.maxTouchPoints ? yn('Vibration', 'haptics', 'Off', 'On') : null, el('div.vol', el('span', 'Picture'), choice(['Automatic', 'Lightest', 'Finest'], ['auto', 'low', 'high'].indexOf(st.quality), i => ui.app.set({ quality: (['auto', 'low', 'high'] as const)[i] }), 'Picture'))),
      el('div.block', el('h3', 'Keep the city safe'), this.savedEl, el('div.duo', button('Copy the city', async () => { try { const t = await ui.app.exportText(); await navigator.clipboard.writeText(t); ui.toast('Copied. Paste it somewhere you trust.') } catch { ui.app.exportText().then(t => { box.value = t; box.select(); ui.toast('Copy it from the box below.') }) } }, 'plain'), button('Bring one back', async () => { if (!box.value.trim()) { box.focus(); ui.toast('Paste a saved city into the box first.'); return } let was = ''; try { was = await ui.app.exportText() } catch { /* the app keeps a spare of its own */ } const e = await ui.app.importText(box.value.trim()); if (e) ui.toast(e); else { if (was) store.set('hc.moments.spare', was); ui.close(); ui.toast('Welcome back. The city you left is in the back room, if you want it again.') } }, 'plain')), box,
        el('div.quiets', ui.backroom ? el('button.inkword', { onclick: () => ui.backroom!() }, 'Files and spare copies') : null, el('button.inkword', { onclick: () => ui.backroom ? ui.backroom() : ui.confirm('Start over?', 'This city goes dark and a new one begins, with one kiosk. A copy cannot be brought back unless you made one.', 'Start over', () => ui.app.restart(), 'Keep it') }, 'Start a new city'), matchMedia('(any-hover:hover)').matches ? el('button.inkword', { style: 'min-width:44px', onclick: () => ui.open('keys') }, 'Keys') : null)))
    this.frames = ui.app.throughTime().map(f => ({ t: f.t, inc: f.inc })); this.draw(); this.refresh()
  }
  refresh(): void {
    const { ui } = this, g = ui.g, s = g.s, v = ui.app.saved
    const rows: [string, string][] = [['Earned in this age', money(s.earn[0])], ['Best ever', money(Math.max(g.peak, ui.income())) + ' a second'], ['While you are here', g.eye ? '\u00d7' + S.eyeOf(g).toFixed(1) : 'nobody hurries'], ['Lost to full tills', money(s.waste[0])], ['Places', String(s.cnt[0])], ['Bought from rivals', String(s.takes[0])], ['Fires', String(s.fires[0])]]
    if (g.legacy.length) rows.splice(1, 0, ['What earlier ages left you', '\u00d7' + S.legacyMult(g).toFixed(1)])
    const key = rows.map(r => r[1]).join(); if ((this.stats as any)._k !== key) { (this.stats as any)._k = key; swap(this.stats, rows.map(([a, b]) => el('div', el('dt', a), el('dd', b)))) }
    put(this.savedEl, v.ok ? (v.at ? 'Saved by itself, ' + span(Math.max(0, (Date.now() - v.at) / 1000)) + ' ago.' : 'Saves by itself.') : v.note || 'This browser will not keep the city. Copy it before you leave.')
    if (++this.t % 25 === 0) this.draw()
  }
  /** Income by day, in steps of ten: a straight line is steady doubling. Yours in oxblood, theirs in blue. */
  private draw(): void {
    const { ui } = this, g = ui.g, F = this.frames.concat([{ t: g.s.t, inc: [ui.income(), E.income(g.s, 1)] }]).filter(f => f.inc[0] > 0 || f.inc[1] > 0)
    const W = 350, H = 176, l = 4, r = 6, b = 24, top = 14
    if (F.length < 4) { swap(this.chart, el('p.large-print', 'The ledger draws its first line after a day or two.')); return }
    const t0 = F[0].t, t1 = Math.max(t0 + 1, F[F.length - 1].t), lg = (v: number) => Math.log10(Math.max(0.5, v)); let hi = 0, lo = 99; for (const f of F) { hi = Math.max(hi, lg(f.inc[0]), lg(f.inc[1])); if (f.inc[0] > 0) lo = Math.min(lo, lg(f.inc[0])) }
    lo = Math.floor(lo); hi = Math.max(lo + 1, hi + 0.25)
    const X = (t: number) => l + ((t - t0) / (t1 - t0)) * (W - l - r), Y = (v: number) => H - b - ((lg(v) - lo) / (hi - lo)) * (H - b - top)
    const path = (i: number) => { let d = '', on = false; for (const f of F) { if (f.inc[i] <= 0) { on = false; continue } d += (on ? 'L' : 'M') + X(f.t).toFixed(1) + ' ' + Y(f.inc[i]).toFixed(1); on = true } return d }
    let grid = ''; const step = Math.max(1, Math.ceil((hi - lo) / 4)); for (let k = Math.ceil(lo); k <= hi; k += step) { const y = Y(Math.pow(10, k)); if (y < H - b - 4) grid += `<path d="M${l} ${y.toFixed(1)}H${W - r}"/><text x="${l}" y="${(y - 4).toFixed(1)}">${short(Math.pow(10, k))}</text>` }
    const d0 = Math.floor(t0 / E.DAY) + 1, d1 = Math.floor(t1 / E.DAY) + 1, last = F[F.length - 1]
    const mem = g.mem.map(m => { const x = X((m.day + 1) * E.DAY); return x > l + 6 && x < W - r ? `<g class="gonev"><path d="M${x.toFixed(1)} ${top}V${H - b}"/><text x="${(x < W * 0.6 ? x + 4 : x - 4).toFixed(1)}" y="${H - b - 6}" text-anchor="${x < W * 0.6 ? 'start' : 'end'}">${V.shortOf(m.mogul)} left</text></g>` : '' }).slice(-2).join('')
    const e = markup<SVGSVGElement>(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Income over time"><g class="grid">${grid}</g>${mem}<path class="his" d="${path(1)}"/><path class="you" d="${path(0)}"/><circle class="you" cx="${X(last.t).toFixed(1)}" cy="${Y(last.inc[0]).toFixed(1)}" r="3.400"/><path class="base" d="M${l} ${H - b}H${W - r}"/><text x="${l}" y="${H - 7}">Day ${d0}</text><text x="${W - r}" y="${H - 7}" text-anchor="end">Day ${d1}</text><g class="cur"><path/><circle r="3"/></g></svg>`)
    const cap0 = el('p.chartcap', el('b.y', 'You'), ' and ', el('b.h', ui.rivalShort()), ', income a second'), cur = e.querySelector('.cur')!, line = cur.querySelector('path')!, dot = cur.querySelector('circle')!
    const at = (ev: PointerEvent) => { const q = e.getBoundingClientRect(), x = ((ev.clientX - q.left) / q.width) * W; let bi = 0; F.forEach((f, i) => { if (Math.abs(X(f.t) - x) < Math.abs(X(F[bi].t) - x)) bi = i }); const f = F[bi]; cur.classList.add('on'); line.setAttribute('d', `M${X(f.t)} ${top}V${H - b}`); dot.setAttribute('cx', String(X(f.t))); dot.setAttribute('cy', String(Y(f.inc[0]))); swap(cap0, 'Day ' + (Math.floor(f.t / E.DAY) + 1) + ': ', el('b.y', short(f.inc[0])), f.inc[1] > 0 ? [' against ', el('b.h', short(f.inc[1]))] : '') }
    e.addEventListener('pointerdown', at); e.addEventListener('pointermove', at); swap(this.chart, cap0, e)
  }
}

export class EventSheet implements Panel {
  kind = 'event'; sheet: Sheet; private ui: UI; private ev: S.Event; private yes: HTMLElement; private cost: number; private when = el('p.softly')
  constructor(ui: UI) {
    this.ui = ui; const g = ui.g, e = (this.ev = g.event!), c = V.eventCard(g), pay = S.eventPrice(g); this.cost = pay
    this.sheet = ui.sheet('question', { title: c.title, sub: c.from, label: c.title, onclose: () => ui.closed(this) })
    const say = (i: number) => { const r = ui.app.do.answer(i); if (r) ui.sorry(r, pay - ui.cash); else { ui.buzz(12); ui.close() } }
    this.yes = button([c.yes], () => say(1), 'ox', { class: 'tall' })
    this.sheet.body.append(el('div.ask1', c.who !== 'city' ? markup(portrait(c.who, 'mid')) : null, el('p.large-print', c.text)), this.when, el('div.duo', button(c.no, () => say(0), 'plain', { class: 'tall' }), this.yes)); this.refresh()
  }
  refresh(): void { const { ui } = this, g = ui.g; if (g.event !== this.ev || this.ev.choice >= 0 || this.ev.done) { ui.close(); return } this.yes.setAttribute('aria-disabled', String(this.cost > ui.cash)); const left = this.ev.day * E.DAY - g.s.t; put(this.when, (this.cost > ui.cash ? 'You are ' + short(this.cost - ui.cash) + ' short of settling it. ' : '') + (left > 0 ? 'It decides itself in ' + span(left) + '.' : 'It decides itself tonight.')) }
  overlay(): Overlay | null { const e = this.ev, s = this.ui.g.s; if (e.kind === 0) { const marks: Overlay['marks'] = []; for (let p = 0; p < N; p++) if (s.map.dis[p] === e.target && s.own[p] >= 0) marks!.push({ p, as: s.own[p] ? 'his' : 'yours' }); return { marks, dim: 0.35 } } return e.kind < 4 || e.kind === 6 ? { marks: [e.target, e.other].filter(p => p >= 0).map(p => ({ p, as: 'warn' as const })), dim: 0.35 } : null }
}

/** A plain way to turn the era when no moment has taken it over: a landmark, a charter, a yes. */
export class TurnSheet implements Panel {
  kind = 'turn'; sheet: Sheet; private ui: UI; private at: number; private ch = 0
  constructor(ui: UI) {
    this.ui = ui; const g = ui.g, s = g.s, best = mine(g).filter(p => s.ty[p] !== 6).sort((a, b) => s.rate[b] - s.rate[a]).slice(0, 8); this.at = best[0]
    this.sheet = ui.sheet('turn', { title: S.ERAS[g.era], sub: 'The ' + ordinal(g.era + 1) + ' of four', label: 'Turn the era', onclose: () => ui.closed(this) })
    const snaps = best.map(p => { const c = el<HTMLCanvasElement>('canvas', { width: 168, height: 188 }); ui.app.view.photo(p, c); const b = el('button.snap' + (p === this.at ? '.on' : ''), { onclick: () => { this.at = p; snaps.forEach(x => cls(x, 'on', x === b)); ui.app.sound('tick') } }, el('span.frame', c), el('b', ui.name(p)), el('span.cost', TITLE[s.ty[p]])); return b })
    const ch = S.CHARTERS.map((c, i) => { const b = el('button.pickrow' + (i ? '' : '.on'), { onclick: () => { this.ch = i; ch.forEach(x => cls(x, 'on', x === b)); ui.app.sound('tick') } }, el('span', el('b', i ? c : 'No charter'), el('small', V.CHARTER_TEXT[i].does))); return b })
    this.sheet.body.append(el('p.large-print', V.eraText(g.era + 1).text), el('p.row', 'Every address stays yours. The floors come down to their foundations, and everything you build from now on earns ' + S.legacyFor(g).toFixed(1).replace('.0', '') + ' times as much.'), el('h3', 'One place stays as it is'), el('div.snaps', snaps), el('h3', 'And the city signs'), ...ch, button('Turn the era', () => { const e = ui.app.do.turnEra(this.at, this.ch); if (e) ui.sorry(e); else ui.close() }, 'ox', { class: 'wide' }))
  }
  refresh(): void {}
}

const KEYS: [string, string][] = [['Space', 'Empty the till under the pointer'], ['C', 'Empty every till'], ['1 to 9', 'Choose what to build'], ['Enter', 'Build it, or see more'], ['U', 'Raise the place'], ['M', 'Raise it as far as the money goes'], ['X', 'One floor, ten, or most'], ['K', 'Calm the trouble'], ['R', 'Runners'], ['O V L', 'City, rival, ledger'], ['Arrows, W A S D', 'Move over the city'], ['+ and \u2212', 'Nearer, further'], ['Esc', 'Put the paper away, or see everything'], ['?', 'This list']]
export class KeysSheet implements Panel { kind = 'keys'; sheet: Sheet; constructor(ui: UI) { this.sheet = ui.sheet('keyring', { title: 'Keys', label: 'Keys', onclose: () => ui.closed(this) }); this.sheet.body.append(el('dl.keylist', KEYS.map(([k, t]) => el('div', el('dt', k), el('dd', t))))) } refresh(): void {} }
