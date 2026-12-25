// The last table: the invitation, the sixty days, the last word, the duel played again, and the Club.
import { el, shutMark, markup, isCalm, isWide, swap, put, clamp } from '../kit.ts'
import { type App, Layer, later, paint, money, fig, count, many, cap, host, style, subtitle, inout } from './common.ts'
import { portrait, rivalName, seatOf, say, duelLine, CLOSING, LETTERS, CHAMPION, headline } from './speak.ts'
import { nameOf, district } from './names.ts'
import { DUEL_DAYS } from '../../../core/duel.ts'
import { DISTRICTS } from '../../../core/map.ts'
import * as E from '../../../core/engine.ts'
import type { Duel, Rival } from '../../app-api.ts'
import type { Game } from '../../types.ts'

const faceOf = (app: App, id: string): number => { const i = seatOf(id); return i }
const TERMS = [`${cap(count(DUEL_DAYS))} days. One kiosk each, and the same purse.`, 'The same streets, turned half way round, so neither of us can blame the map.', 'Whoever has collected more money on the last evening has won.', 'Or lead seven districts of the eight for three days running, and it ends that night.', 'Your own city waits outside meanwhile, and loses nothing.']
/** Who leads each district: 0 you, 1 the other, -1 nobody. */
export function leads(g: Game): number[] { const s = g.s, a = new Array(8).fill(0), b = new Array(8).fill(0); for (let p = 0; p < 120; p++) if (s.own[p] === 0) a[s.map.dis[p]] += s.rate[p]; else if (s.own[p] === 1) b[s.map.dis[p]] += s.rate[p]; return a.map((x: number, i: number) => (x > b[i] ? 0 : b[i] > x ? 1 : -1)) }

// ---------- the invitation ----------
/** A letter from the one who learned the city overnight (or from any opponent of the Club). Resolves true when the duel is on the table. */
export async function invitation(app: App, id?: string): Promise<boolean> {
  const r = id ? app.rivals.find(x => x.id === id) : app.rivals[0], seat = r ? faceOf(app, r.id) : CHAMPION, stranger = !r || seat === CHAMPION
  const L = new Layer('invite', { label: 'An invitation' }), end = later<boolean>(), shut = (): void => end.done(false)
  L.onescape = shut
  const no = el('p.refused', { hidden: true })
  const first = !app.duels.length && stranger
  const body = first ? LETTERS[2].body.slice(0, 1).concat('You have finished with the others. I would like to call on you properly now.') : [stranger ? duelLine('start', app.duels.length) : (r!.style || 'Sixty days. Nothing personal.')]
  const page = el('article.letter.paper', el('div.oval', markup(portrait(seat))),
    el('div.hand', body.map(t => el('p', t))),
    el('h2', 'The terms'), el('ol.terms', TERMS.map(t => el('li', t))),
    el('p.signed', first || stranger ? 'Your lodger' : r!.name, r && stranger && r.name !== rivalName(CHAMPION) ? el('small', 'who tonight plays as ' + r.name) : null),
    no, el('div.pair', el('button.btn.plain', { onclick: shut }, 'Not tonight'), el('button.btn.ox', { onclick: () => { const x = app.startFinale(r ? r.id : undefined); if (x) { app.sound('deny'); no.textContent = cap(x) + '.'; no.hidden = false } else end.done(true) } }, 'Sit down')))
  L.el.append(el('div.veil', { onclick: shut }), el('div.table', { onclick: (e: Event) => { if (e.target === e.currentTarget) shut() } }, page))
  app.sound('letter'); await paint(); page.classList.add('down')
  const ok = await end.p
  if (ok) {
    // both first kiosks light, and it starts
    page.classList.remove('down'); L.el.classList.add('begins')
    const c = el('div.agecard', el('p', 'The last table'), el('h1', `${cap(count(DUEL_DAYS))} days`), el('p.sh', 'One kiosk each.')); L.el.appendChild(c); app.pause(true); app.view.flyOver({ ms: 0 }); await paint(); c.classList.add('in'); app.sound('arrive')
    await L.wait(isCalm() ? 900 : 2300); c.classList.add('out'); app.pause(false)
  } else app.sound('close')
  await L.close(500)
  return ok
}

// ---------- the board above the city ----------
/** Day x of 60, both totals, who leads which district, and the clock in your hand. Call frame() every frame; dispose() when the mode changes. */
export class DuelHud {
  el: HTMLElement; private app: App; private day = el('b.num'); private you = el('span.num'); private him = el('span.num'); private bar = el('i'); private lamps = el('div.eight'); private rule = el('i'); private word = el('p.stand2'); private stop: HTMLElement; private speeds: HTMLElement[]; private key = ''; private t = 0; private said = -1
  constructor(app: App, o: { onquit?: () => void } = {}) {
    style(); this.app = app; document.documentElement.classList.add('dueling')
    const r = app.game.s, name = app.across || rivalName(CHAMPION); void r
    this.stop = el('button.dw', { onclick: () => { app.pause(!app.paused); app.sound('tick'); this.draw() } }, 'Pause')
    this.speeds = [1, 3, 6].map(x => el('button.dw.sp', { 'data-x': x, 'aria-label': `${count(x)} times as fast`, onclick: () => { app.setSpeed(x); if (app.paused) app.pause(false); app.sound('tick'); this.draw() } }, x + '\u00d7'))
    this.el = el('section.duelhud', { 'aria-label': 'The duel' },
      el('div.board', el('p.dayline', 'Day ', this.day, el('span', ` of ${DUEL_DAYS}`)), el('div.tide60', this.rule),
        el('div.sides', el('div.y', el('small', 'You'), this.you), this.lamps, el('div.h', el('small', name), this.him)), el('div.tide', this.bar), this.word),
      el('div.clockrow', this.stop, el('span.sps', this.speeds), el('button.dw', { onclick: () => this.leave(o.onquit) }, 'Give up')))
    host().appendChild(this.el); void this.el.offsetHeight; this.el.classList.add('in'); this.draw()
  }
  frame(_dt = 16): void { const n = performance.now(); if (n - this.t > 180) { this.t = n; this.draw() } }
  private draw(): void {
    const { app } = this, s = app.game.s, d = Math.min(DUEL_DAYS, Math.floor(app.now / E.DAY) + 1), a = s.earn[0], b = s.earn[1]
    put(this.day, String(d)); this.rule.style.width = ((app.now / E.DAY / DUEL_DAYS) * 100).toFixed(2) + '%'
    put(this.you, money(a)); put(this.him, money(b)); this.bar.style.width = (a + b > 0 ? (a / (a + b)) * 100 : 50).toFixed(1) + '%'
    const l = leads(app.game), k = l.join()
    if (k !== this.key) { this.key = k; swap(this.lamps, l.map((x, i) => el('i.' + (x === 0 ? 'a' : x === 1 ? 'b' : 'n'), { title: DISTRICTS[i] }))) }
    const h0 = s.hold[0], h1 = s.hold[1], y = l.filter(x => x === 0).length, h = l.filter(x => x === 1).length, left = DUEL_DAYS - d
    const w = h1 > 0 ? `Seven districts are cold. ${cap(many(3 - h1, 'more night'))} and it is over.` : h0 > 0 ? `Seven districts are yours. Hold them ${many(3 - h0, 'more night')}.` : left <= 5 ? (left ? `${cap(many(left, 'day'))} left.` : 'The last day.') : y >= 6 ? 'One more district and it could end here.' : h >= 6 ? 'One more cold district and it could end here.' : ''
    put(this.word, w); this.word.classList.toggle('bad', h1 > 0 || (h >= 6 && !h0))
    put(this.stop, app.paused ? 'Go on' : 'Pause'); this.stop.classList.toggle('on', app.paused)
    for (const e of this.speeds) e.classList.toggle('on', !app.paused && +e.dataset.x! === app.speed)
    void this.said
  }
  private leave(done?: () => void): void {
    const app = this.app, was = app.paused; app.pause(true)
    const L = new Layer('askleave', { label: 'Give up?' })
    const no = (): void => { app.pause(was); void L.close(250) }
    L.onescape = no
    L.el.append(el('div.veil', { onclick: no }), el('article.slipask.paper', el('h2', 'Leave the table?'), el('p', 'The duel is given up, and your own city goes on where it was.'), el('div.pair', el('button.btn.plain', { onclick: no }, 'Stay'), el('button.btn.ox', { onclick: () => { void L.close(250); app.leaveFinale(); done?.() } }, 'Give it up'))))
  }
  dispose(): void { document.documentElement.classList.remove('dueling'); this.el.classList.remove('in'); setTimeout(() => this.el.remove(), 350) }
}

// ---------- the last word ----------
export type After = 'watch' | 'again' | 'city'
/** The end of a duel: the other one speaks, then the score on paper. Resolves with what the player wants next; the caller does it. */
export async function duelOver(app: App, r: Duel): Promise<After> {
  const L = new Layer('lastword', { label: r.won === 0 ? 'The city is yours' : 'It is over' }), end = later<After>(), seat = faceOf(app, r.rival)
  const key = r.won === 0 ? 'loses' : r.won === 1 ? 'wins' : 'draw', lines = seat === CHAMPION ? CLOSING[key] : [duelLine(key, r.day)]
  L.onescape = () => L.skip(); L.el.addEventListener('click', () => L.nudge())
  const skip = el('button.word.skip', { onclick: (e: Event) => { e.stopPropagation(); L.skip() } }, 'Skip')
  L.el.append(el('div.dark'), el('div.verdict' + (r.won === 0 ? '.won' : r.won === 1 ? '.lost' : ''), el('h1', r.won === 0 ? 'The city is yours' : r.won === 1 ? 'The city is cold' : 'Dead level')), skip)
  app.view.overlay(null); app.view.select(-1); app.view.flyOver({ ms: isCalm() ? 0 : 1800 })
  await paint(); L.el.classList.add('s1')
  await L.wait(2600); L.el.classList.add('s2')
  const face = el('div.oval', markup(portrait(seat))), stage = el('div.stand', face, el('div.speech')); L.el.appendChild(stage); await paint(); stage.classList.add('in')
  for (const t of lines) { if (L.skipped) break; const p = subtitle(t); swap(stage.lastElementChild!, p); await L.wait(1500 + t.length * 47) }
  L.resume(); stage.classList.add('out'); L.el.classList.add('s3')
  const [a, b] = r.score, tot = a + b || 1
  const page = el('article.act.paper.score', el('p.kick', `${r.rivalName}, day ${r.day}`), el('h1', r.won === 0 ? 'Won' : r.won === 1 ? 'Lost' : 'Drawn'),
    el('div.sums', el('div', el('small', 'You collected'), el('b.num', money(a))), el('div', el('small', 'The other side'), el('b.num', money(b)))),
    el('div.tide.ink', el('i', { style: `width:${((a / tot) * 100).toFixed(1)}%` })),
    el('p.prose', r.day < DUEL_DAYS ? `Seven districts, three days running. It never reached day ${DUEL_DAYS}.` : Math.abs(a - b) / tot < 0.04 ? 'It was as close as it looks.' : `Decided on money, on the last evening.`),
    el('div.stack', el('button.btn.ox.wide', { onclick: () => end.done('watch') }, 'Watch it again'), el('div.pair', el('button.btn.plain', { onclick: () => end.done('again') }, 'Another sixty days'), el('button.btn.plain', { onclick: () => end.done('city') }, 'Home'))))
  L.onescape = () => end.done('city')
  L.el.appendChild(el('div.table', page)); await paint(); page.classList.add('leaf', 'down'); app.sound('page')
  const x = await end.p; app.sound('close'); await L.close(420)
  return x
}

// ---------- the duel again ----------
interface Mark { t: number; p: number; w: number; text: string; side: number }
/** What was worth looking at, from the city's own log. */
export function moments(g: Game, keep = 14): Mark[] {
  const out: Mark[] = [], S = g.s, T = Math.max(1, S.t)
  for (const l of S.log) {
    const w = l.kind === 8 ? 100 : l.kind === 2 ? 60 : l.kind === 3 ? 34 : l.kind === 1 ? 4 + l.amount * 3 : l.kind === 6 ? 20 : l.kind === 4 ? 12 : l.kind === 0 ? (l.type >= 7 ? 26 : l.type >= 5 ? 9 : 2) : 0
    if (!w) continue
    let text = ''; try { text = headline(g, l) } catch { /* silent day */ }
    if (l.kind === 8) text = l.side === 0 ? 'The last evening. You win.' : l.side === 1 ? 'The last evening. The other side wins.' : 'The last evening. Level.'
    out.push({ t: Math.min(T, l.day * E.DAY + (l.kind === 8 ? 0 : 120)), p: l.p, w, text, side: l.side })
  }
  out.sort((a, b) => b.w - a.w)
  const picked: Mark[] = []
  for (const m of out) { if (picked.length >= keep) break; if (picked.every(q => Math.abs(q.t - m.t) > T / 48)) picked.push(m) }
  return picked.sort((a, b) => a.t - b.t)
}
/** A finished duel on the living city: scrub, pick a speed, or let the camera find what mattered. Resolves when put away. */
export async function replayDeck(app: App, id: string): Promise<void> {
  if (app.mode !== 'watch' || app.playback?.duel?.id !== id) app.watch(id)
  if (app.mode !== 'watch' || !app.playback) return
  const L = new Layer('deck', { label: 'The duel again', quiet: true }), end = later<void>(), pb = app.playback, T = Math.max(1, pb.to), duel = pb.duel
  document.documentElement.classList.add('watching')
  app.pause(true)
  // walk to the end once to read what happened, then stand at the beginning
  app.seek(1); const marks = moments(app.game), curve = [] as number[]; app.seek(0)
  let head = 0, on = true, rate = 240, guide = true, hold = 0, gone = false, lastSeek = -1, next = 0
  const day = el('b.num'), you = el('span.num'), him = el('span.num'), share = el('i'), knob = el('i.knob'), done = el('i.done'), note = el('p.news2')
  const pins = marks.map(m => el('button.pin.' + (m.side === 1 ? 'b' : 'a') + (m.w >= 34 ? '.big' : ''), { style: `left:${((m.t / T) * 100).toFixed(2)}%`, 'aria-label': `Day ${Math.floor(m.t / E.DAY)}: ${m.text}`, onclick: (e: Event) => { e.stopPropagation(); to(m.t - 60); visit(m) } }))
  const line = el('div.line', { role: 'slider', tabindex: '0', 'aria-label': 'Time', 'aria-valuemin': '0', 'aria-valuemax': String(Math.round(T / E.DAY)) }, el('i.rail'), done, pins, knob)
  const play = el('button.dw.play', { onclick: () => { if (head >= T) to(0); on = !on; app.sound('tick'); draw() } })
  const speeds = ([[60, '1\u00d7'], [240, '4\u00d7'], [960, '16\u00d7']] as [number, string][]).map(([r, t]) => el('button.dw.sp', { 'data-r': r, onclick: () => { rate = r; on = true; app.sound('tick'); draw() } }, t))
  const cam = el('button.dw.cam', { onclick: () => { guide = !guide; if (!guide) app.view.flyOver({ ms: 900 }); draw() } }, 'Follow')
  L.el.append(el('div.score3', el('p.dayline', 'Day ', day, el('span', ` of ${DUEL_DAYS}`)), el('div.sides', el('div.y', el('small', 'You'), you), el('div.h', el('small', duel ? duel.rivalName : 'The other side'), him)), el('div.tide', share)),
    note, el('div.machine', line, el('div.clockrow', play, el('span.sps', speeds), cam, el('button.dw', { onclick: () => end.done() }, 'Leave'))))
  const to = (t: number): void => { head = clamp(t, 0, T); seek(); next = marks.findIndex(m => m.t > head); if (next < 0) next = marks.length; hold = 0; draw() }
  const seek = (): void => { if (Math.abs(head - lastSeek) < 1 && head !== T) return; lastSeek = head; app.seek(head / T) }
  const visit = (m: Mark): void => {
    note.textContent = m.text; note.className = 'news2 in ' + (m.side === 1 ? 'b' : 'a'); hold = 2300
    if (m.p >= 0) { if (guide) app.view.flyTo(m.p, { zoom: isWide() ? 1.35 : 1.5, ms: isCalm() ? 0 : 900, pad: { t: 130, r: 0, b: 170, l: 0 } }); app.view.overlay({ marks: [{ p: m.p, as: m.side === 1 ? 'his' : 'yours' }] }) }
    else if (guide) app.view.flyOver({ ms: 1100 })
  }
  const draw = (): void => {
    const s = app.game.s, a = s.earn[0], b = s.earn[1]
    put(day, String(Math.min(DUEL_DAYS, Math.floor(head / E.DAY) + (head >= T ? 0 : 1)))); put(you, money(a)); put(him, money(b)); share.style.width = (a + b > 0 ? (a / (a + b)) * 100 : 50).toFixed(1) + '%'
    const x = ((head / T) * 100).toFixed(2) + '%'; knob.style.left = x; done.style.width = x; line.setAttribute('aria-valuenow', String(Math.floor(head / E.DAY)))
    put(play, head >= T ? 'From the start' : on ? 'Pause' : 'Play'); for (const e of speeds) e.classList.toggle('on', on && +e.dataset.r! === rate); cam.classList.toggle('on', guide)
  }
  // the line is a till roll you can pull
  let drag = false
  const pull = (e: PointerEvent): void => { const r = line.getBoundingClientRect(); to(((e.clientX - r.left) / r.width) * T) }
  line.addEventListener('pointerdown', e => { if ((e.target as HTMLElement).classList.contains('pin')) return; drag = true; try { line.setPointerCapture(e.pointerId) } catch { /* mouse left the page */ } note.classList.remove('in'); app.view.overlay(null); pull(e) })
  line.addEventListener('pointermove', e => { if (drag) pull(e) }); for (const n of ['pointerup', 'pointercancel'] as const) line.addEventListener(n, () => { drag = false })
  const keys = (e: KeyboardEvent): void => { if (e.key === ' ') { e.preventDefault(); e.stopPropagation(); play.click() } else if (e.key === 'ArrowRight') { e.stopPropagation(); to(head + E.DAY) } else if (e.key === 'ArrowLeft') { e.stopPropagation(); to(head - E.DAY) } else if (e.key === 'Escape') { e.stopPropagation(); end.done() } }
  addEventListener('keydown', keys, true)
  let last = performance.now(), drew = 0
  const tick = (n: number): void => {
    if (gone) return
    requestAnimationFrame(tick)
    const dt = Math.min(100, n - last); last = n
    if (app.mode !== 'watch') { end.done(); return }
    if (hold > 0 && !drag) { hold -= dt; if (hold <= 0) { note.classList.remove('in'); app.view.overlay(null) } }
    if (on && !drag && head < T) {
      const slow = hold > 0 && guide ? 0.3 : 1 // the film slows where something happened
      head = Math.min(T, head + (dt / 1000) * rate * slow); seek()
      if (next < marks.length && head >= marks[next].t) { visit(marks[next]); app.sound(marks[next].w >= 60 ? 'take' : 'tick'); next++ }
      if (head >= T) { on = false; app.view.flyOver({ ms: 1200 }) }
    }
    if (n - drew > 90) { drew = n; draw() }
  }
  app.view.flyOver({ ms: 0 }); await paint(); L.el.classList.add('s1'); draw(); requestAnimationFrame(tick)
  await end.p
  gone = true; removeEventListener('keydown', keys, true); document.documentElement.classList.remove('watching'); app.view.overlay(null)
  if (app.mode === 'watch') app.stopWatching()
  await L.close(350)
  void curve; void inout; void fig; void say; void district; void nameOf
}

// ---------- the Club ----------
export type ClubChoice = { sit: string } | { watch: string } | null
/** Everybody who will sit down with you, and the evenings you have had. The caller opens invitation(app, sit) or replayDeck(app, watch). */
export async function theClub(app: App): Promise<ClubChoice> {
  const L = new Layer('club', { label: 'The Club' }), end = later<ClubChoice>(), shut = (): void => end.done(null)
  L.onescape = shut
  const met = (id: string): Duel[] => app.duels.filter(d => d.rival === id), list = app.rivals as readonly Rival[]
  const record = (id: string): string => { const d = met(id), w = d.filter(x => x.won === 0).length; return d.length ? `${cap(many(d.length, 'evening'))}, ${w === d.length ? (d.length === 1 ? 'yours' : 'all yours') : w ? count(w) + ' yours' : 'none yours'}` : 'You have not met' }
  const when = (t: number): string => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
  const page = el('article.act.paper.members', shutMark(shut), el('p.kick', 'Members and their guests'), el('h1', 'The Club'), el('p.prose', 'Every seat plays sixty days, by the same rules, against anybody.'),
    el('ul.seats', list.map((r, i) => el('li', el('button', { onclick: () => end.done({ sit: r.id }) }, el('div.oval', markup(portrait(seatOf(r.id), 'small'))), el('span', el('b', r.name), el('em', r.style || 'Keeps their own counsel.'), el('small', i === 0 ? 'Head of the table. ' + record(r.id) : record(r.id))))))),
    list.length ? null : el('p.prose', 'Nobody has come yet.'),
    app.duels.length ? el('div.evenings', el('h2', 'Evenings on record'), el('ul', app.duels.slice(0, 8).map(d => el('li', el('button', { onclick: () => end.done({ watch: d.id }) }, el('span', d.rivalName, el('small', `${when(d.when)}, ${d.won === 0 ? 'won' : d.won === 1 ? 'lost' : 'drawn'} on day ${d.day}`)), el('span.num', `${money(d.score[0])} to ${money(d.score[1])}`)))))) : null,
    el('footer', el('button.btn.plain', { onclick: shut }, 'Good night')))
  L.el.append(el('div.veil', { onclick: shut }), el('div.table', { onclick: (e: Event) => { if (e.target === e.currentTarget) shut() } }, page))
  app.sound('page'); await paint(); page.classList.add('leaf', 'down')
  const x = await end.p; app.sound('close'); await L.close(380)
  return x
}
