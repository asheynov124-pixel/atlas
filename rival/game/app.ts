// The loop, the clock, the saving and the wiring. Rules live in core/, light in city/, paper in ui/.
import * as S from '../core/solo.ts'
import { DAY, BEAT, peekTill, income } from '../core/engine.ts'
import { N, HOME } from '../core/map.ts'
import { createFinale, advanceFinale, type Brain } from '../core/finale.ts'
import { City } from './city/city.ts'
import { createUI } from './ui/ui.ts'
import { conduct, type Stage } from './ui/moments/index.ts'
import { CityAudio, type Mood } from './audio.ts'
import { gather, type Rival } from './champions.ts'
import { league, STAND_IN_AFTER } from './league.ts'
import fallback from './fallback-champion.json'
import * as V from './save.ts'
import { Diary, Player, resume, seal, newTape, write, type Tape, DO, counts } from './replay.ts'
import type { Game, Frame, Report, CityView, Burst } from './types.ts'
import type { App, UI, Commands, Settings, Happening, Duel, Playback } from './app-api.ts'
export type * from './app-api.ts'

const LONGEST = 60 * 86400 // seconds of absence the city lives through
const STORY = 180          // away longer than this and there is a story to tell
const FINALE_SPEED = 6, WATCH_SPEED = 240
const dev = /(^|[#&,])dev\b/.test(location.hash)
let warp = dev ? +(/ahead=(-?\d+)/.exec(location.hash)?.[1] || 0) : 0 // test clock, seconds
const wall = (): number => Date.now() + warp * 1000

const dom = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const veil = (f: number): void => { const w = (window as any).__veil; if (w) w(f) }
const breathe = (): Promise<void> => new Promise(r => { let done = false; const go = () => { if (!done) { done = true; r() } }; requestAnimationFrame(() => setTimeout(go, 0)); setTimeout(go, 120) })

const rivals: Rival[] = gather(league, fallback as any, STAND_IN_AFTER)
const rivalBy = (id: string): Rival => rivals.find(r => r.id === id) || rivals[0]

// ---------- state ----------
const shelf = V.localShelf()
const cityVault = new V.Vault('city', shelf, 3, 30000), albumVault = new V.Vault('album', shelf, 2, 5000)
let begun = 0
let long: Game                       // the persistent city
let clock = 0                        // its time with the fraction
let at = 0                           // wall clock that belongs to `clock`
let game: Game                       // what is on screen
let mode: App['mode'] = 'city'
let tape: Tape | null = null         // the running duel
let mind: Brain = () => []            // who is across the table right now, with what it has seen of you so far
let duelClock = 0, paused = false, speed = 1
let tapes: Tape[] = []
let diary = new Diary()
const tame = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const DEFAULTS: Settings = { sound: 0.8, music: 0.6, quality: 'auto', calm: tame, haptics: true }
let settings: Settings = { ...DEFAULTS }
let view: CityView, ui: UI, audio: CityAudio | null = null
let saved = { at: 0, ok: true, note: '' }
let asleep = false                   // another tab has the city

// ---------- saving ----------
const album = (): string => JSON.stringify({ format: V.FORMAT, settings, diary, tapes })
function readAlbum(text: string): void {
  const o = JSON.parse(text)
  if (!o || typeof o !== 'object') throw new Error('empty')
  settings = { ...DEFAULTS, ...o.settings }; diary = Diary.from(o.diary); tapes = Array.isArray(o.tapes) ? o.tapes.filter((x: any) => x && Array.isArray(x.steps)) : []
}
let albumAt = 0, albumDue = false, warned = ''
const cityBody = (): string => V.cityText({ format: V.FORMAT, at: Math.round(at), begun, game: long, duel: tape && mode !== 'watch' ? tape : tape })
function save(hurry = false): void {
  if (asleep || !long || !door.check()) { if (long && !asleep && !door.owner) sleep(); return }
  due = 0
  if (tape && mode === 'finale') tape.to = game.s.t
  const ok = cityVault.save(cityBody(), hurry)
  if (albumDue || hurry || performance.now() - albumAt > 120000) { albumVault.save(album(), hurry); albumAt = performance.now(); albumDue = false }
  saved = { at: Date.now(), ok, note: ok ? '' : cityVault.note }
  if (!ok && warned !== cityVault.note) { warned = cityVault.note; ui?.note?.(cityVault.note) }
}
let due = 0 // performance time of a wanted save, 0 none
const soon = (): void => { if (!due) due = performance.now() + 400 }
let asked = false
const door = new V.Door(shelf, () => { save(true); asleep = true; sleep() })
function sleep(): void {
  asleep = true
  audio?.suspend()
  const n = dom('elsewhere'); if (n) n.hidden = false
}

// ---------- what happened ----------
const tell = (h: Happening): void => { try { ui?.happen(h) } catch (e) { report(e) } }
let seenSay: S.Say | undefined, seenLog: any, seenMem = 0, seenKinds = 0, seenRunners = 0, seenTurn = false, seenFinale = false, seenEvent: S.Event | null = null
const kinds = (g: Game): number => { let m = 0; for (let k = 0; k < 9; k++) if (S.unlocked(g, k)) m |= 1 << k; return m }
/** Take everything up to now as known, without telling it. */
function catchUp(g: Game): void {
  seenSay = g.say[g.say.length - 1]; seenLog = g.s.log[g.s.log.length - 1]; seenMem = g.mem.length; seenKinds = kinds(g); seenRunners = S.runners(g)
  seenTurn = false; seenFinale = false; seenEvent = null
}
const flash = (k: Burst, p: number, n?: number): void => { if (p >= 0 && p < N) view.burst(k, p, n) }
function watchLog(g: Game): void {
  const log = g.s.log
  if (log[log.length - 1] === seenLog) return
  let i = log.length
  while (i > 0 && log[i - 1] !== seenLog && log.length - i < 24) i--
  seenLog = log[log.length - 1]
  for (; i < log.length; i++) {
    const l = log[i]
    if (l.kind === 0) flash('build', l.p, l.amount); else if (l.kind === 1) flash('tier', l.p, l.type)
    else if (l.kind === 2) { flash(l.side === 0 ? 'take' : 'lost', l.p, l.amount); app.sound(l.side === 0 ? 'take' : 'lost') }
    else if (l.kind === 3) { flash('fire', l.p); if (l.side === 0) app.sound('fire') } else if (l.kind === 4) flash('renovate', l.p)
  }
}
const SPOT: Record<string, Burst> = { lamp: 'lamp', square: 'square', tunnel: 'tunnel' }
function look(g: Game): void {
  watchLog(g)
  if (g !== long) return
  const sy = g.say
  if (sy.length && sy[sy.length - 1] !== seenSay) {
    let i = sy.length
    while (i > 0 && sy[i - 1] !== seenSay) i--
    seenSay = sy[sy.length - 1]
    for (; i < sy.length; i++) { if (SPOT[sy[i].key]) { flash(SPOT[sy[i].key], sy[i].a); app.sound(sy[i].key) } if (sy[i].key === 'he-bids') app.sound('he-bids'); else if (sy[i].key.startsWith('arrive')) app.sound('arrive'); else if (sy[i].key === 'letter') app.sound('letter'); tell({ kind: 'say', say: sy[i] }) }
  }
  if (g.mem.length > seenMem) { const m = g.mem[g.mem.length - 1]; seenMem = g.mem.length; flash('defeat', HOME[1]); app.sound('defeat'); tell({ kind: 'defeat', mogul: m.mogul, how: m.how }) }
  const k = kinds(g)
  if (k !== seenKinds) { const fresh = k & ~seenKinds; seenKinds = k; for (let t = 0; t < 9; t++) if (fresh & (1 << t)) { app.sound('unlock'); tell({ kind: 'unlock', type: t }) } }
  const r = S.runners(g)
  if (r !== seenRunners) { if (r > seenRunners) tell({ kind: 'runners', count: r }); seenRunners = r }
  const e = g.event
  if (e !== seenEvent) { seenEvent = e; if (e && e.choice < 0 && !e.done) { app.sound('event'); tell({ kind: 'event', event: e }) } }
  const t = S.canTurn(g); if (t !== seenTurn) { seenTurn = t; if (t) tell({ kind: 'canTurn' }) }
  const f = S.canFinale(g); if (f !== seenFinale) { seenFinale = f; if (f) tell({ kind: 'canFinale' }) }
}

// ---------- commands ----------
/** Run a core command on whatever is on the table; write it down if it is the last duel. */
function run(what: string, ...args: any[]): any {
  if (asleep || job) return 'one moment'
  if (mode === 'watch' || mode === 'time') return 'this has already happened'
  if (mode === 'finale' && (paused || game.s.over)) return paused ? 'the clock is stopped' : 'it is over'
  settle()
  const r = (S as any)[what](game, ...args), good = what === 'tap' ? r > 0 : r === null
  if (mode === 'finale' && tape && counts(game, what, args, r)) write(tape, game, what as (typeof DO)[number], args)
  if (good) { soon(); if (!asked) { asked = true; V.persist() } }
  return r
}
const commands: Commands = {
  tap(p) { const x = run('tap', p); if (typeof x !== 'number' || !(x > 0)) return 0; flash('collect', p, x); app.sound('collect', x); return x },
  tapAll() { let x = 0; const a: [number, number][] = []; for (let p = 0; p < N; p++) if (game.s.own[p] === 0) { const v = peekTill(game.s, p, game.s.t); if (v > 0 || p === game.guest) a.push([p, v]) } a.sort((u, v) => v[1] - u[1]); a.forEach(([p], i) => { const y = run('tap', p); if (y > 0) { x += y; if (i < 12) flash('collect', p, y) } }); if (x > 0) app.sound('collect', x); return x },
  build(p, k) { const e = run('build', p, k); if (!e) { flash('build', p, k); app.sound('build', k); seenLog = game.s.log[game.s.log.length - 1] } return e },
  upgrade(p, n = 1) {
    const t = Math.floor(game.s.lv[p] / 10), l = game.s.lv[p], e = run('upgrade', p, n)
    if (!e) { const up = Math.floor(game.s.lv[p] / 10) > t; flash(up ? 'tier' : 'upgrade', p, game.s.lv[p] - l); app.sound(up ? 'tier' : 'upgrade', game.s.lv[p]); seenLog = game.s.log[game.s.log.length - 1] }
    return e
  },
  calm(p) { const e = run('calm', p); if (!e) { flash('calm', p); app.sound('calm') } return e },
  renovate(p, k) { const e = run('renovate', p, k); if (!e) { flash('renovate', p, k); app.sound('renovate'); seenLog = game.s.log[game.s.log.length - 1] } return e },
  buySale() { const p = game.sale, e = run('buySale'); if (!e) { flash('take', p); app.sound('take'); seenLog = game.s.log[game.s.log.length - 1] } return e },
  bid(p) { const e = run('bid', p); if (!e) app.sound('bid'); return e },
  setRunner(i, stops, cards) { const e = run('setRunner', i, stops, cards); if (!e) app.sound('route'); return e },
  drawRail(line, stops) { const e = run('drawRail', line, stops); if (!e) app.sound('rail'); return e },
  turnEra(landmark, charter) {
    if (mode !== 'city') return 'not now'
    const e = run('turnEra', landmark, charter)
    if (!e) { save(true); flash('era', landmark); app.sound('era'); const s = long.say[long.say.length - 1]; catchUp(long); seenSay = s; hush(); tell({ kind: 'era', era: long.era }) }
    return e
  },
  setCharter(c) { return run('setCharter', c) },
  answer(c) { const e = run('answer', c); if (!e) app.sound('answer'); return e },
}
/** Bring the core up to this very second before a command, so a tap counts from the moment of the tap. */
function settle(): void {
  if (mode === 'city') { const t = Math.floor(clock); if (t > long.s.t && t - long.s.t < 30) S.advance(long, t) }
  else if (mode === 'finale' && tape) advanceFinale(game, Math.floor(duelClock), mind)
}

// ---------- time away ----------
interface Job { from: number; to: number; marks: number; i: number; slice: number; r: S.Report; own0: number[]; cards0: number[]; log0: any; say0: number; quiet: boolean; begun: number; last: number }
let job: Job | null = null
/** Let a long stretch pass a few milliseconds at a time, with the city showing it. */
function depart(seconds: number): void {
  if (mode === 'watch' || mode === 'time') stopWatching()
  const from = long.s.t, to = Math.floor(clock + Math.min(LONGEST, seconds)), quiet = seconds < STORY
  clock = to; at = wall()
  if (to <= from) return
  const f = S.frameOf(long.s)
  job = { from, to, marks: quiet ? 1 : 48, i: 0, slice: 4 * DAY, own0: f.own, cards0: long.cardUse.slice(), log0: long.s.log[long.s.log.length - 1], say0: long.say.length ? long.say[long.say.length - 1].t : -1, quiet, begun: performance.now(), last: 0,
    r: { from, to, earned: 0, wasted: 0, fires: 0, lost: [], won: [], built: 0, upgrades: 0, bestIncome: 0, cards: [], says: [], frames: [f] } }
  if (!quiet) ui?.away?.(0, seconds)
}
const BUDGET = 22 // ms of simulation in one frame; a slice never runs past 50
function work(): void {
  const j = job!, g = long, t0 = performance.now()
  do {
    const mark = j.from + Math.floor(((j.to - j.from) * (j.i + 1)) / j.marks), to = Math.min(mark, g.s.t + j.slice), a = performance.now(), n0 = g.s.log.length ? g.s.log[g.s.log.length - 1] : null
    // the core's own report for each stretch, added up; advance(a) then advance(b) is advance(b)
    const r = S.fastForward(g, to, 1)
    diary.look(g)
    j.r.earned += r.earned; j.r.wasted += r.wasted; j.r.fires += r.fires; j.r.bestIncome = Math.max(j.r.bestIncome, r.bestIncome)
    { const log = g.s.log; for (let i = log.length - 1; i >= 0 && log[i] !== n0; i--) if (log[i].side === 0 && log[i].kind === 1) j.r.upgrades++ }
    if (to >= mark) { j.i++; j.r.frames.push(r.frames[r.frames.length - 1]) }
    const ms = performance.now() - a
    longest = Math.max(longest, ms)
    j.slice = Math.max(BEAT, Math.min(400 * DAY, Math.floor(j.slice * Math.max(0.25, Math.min(1.7, 7 / Math.max(0.5, ms))))))
  } while (j.i < j.marks && performance.now() - t0 < BUDGET)
  if (j.i < j.marks) return
  const r = j.r, s = g.s
  for (let p = 0; p < N; p++) { if (j.own0[p] === 0 && s.own[p] === 1) r.lost.push(p); if (j.own0[p] === 1 && s.own[p] === 0) r.won.push(p); if (j.own0[p] < 0 && s.own[p] === 0) r.built++ }
  r.cards = g.cardUse.map((x, i) => x - (j.cards0[i] || 0)); r.says = g.say.filter(x => x.t > j.say0)
  job = null
  if (j.quiet) { S.touch(g); look(g); return }
  const m = g.mem.length
  catchUp(g); seenMem = m
  view.replay(null)
  worked = { seconds: j.to - j.from, ms: Math.round(performance.now() - j.begun), slice: +longest.toFixed(1) }
  ui?.away?.(null, j.to - j.from)
  S.touch(g) // you are back: your people feel your eye on them again
  save(true)
  tell({ kind: 'return', report: r })
  look(g)
}
let worked = { seconds: 0, ms: 0, slice: 0 }, longest = 0

// ---------- the last duel ----------
const duelOf = (t: Tape): Duel => ({ id: t.id, rival: t.rival, rivalName: t.rivalName, seed: t.seed, when: t.when, day: t.day, won: t.won, score: t.score, moves: t.steps.length })
function setMode(m: App['mode']): void { if (m === mode) return; mode = m; document.documentElement.dataset.mode = m; ui?.mode?.(m) }
function startFinale(id?: string): string | null {
  if (mode !== 'city' || asleep) return 'not now'
  while (job) work()
  if (!S.canFinale(long) && !dev) return 'the last table is not set yet'
  const r = id ? rivals.find(x => x.id === id) : rivals[0]
  if (!r) return 'nobody has come'
  settle()
  // the seed comes from the city and the number of duels so far, so nobody can fish for an easy one by asking twice
  const seed = (Math.imul(long.s.seed, 7919) + 104729 * (long.flags.duels = (long.flags.duels || 0) + 1)) >>> 0
  tape = newTape(seed, r.id, r.name, Date.now())
  mind = r.sit(); game = createFinale(seed, mind); duelClock = 0; paused = false; speed = FINALE_SPEED
  at = wall() - (clock - Math.floor(clock)) * 1000
  catchUp(game); setMode('finale'); view.select(-1); view.overlay(null); save(true)
  return null
}
function finaleEnds(): void {
  const t = tape!
  seal(t, game); tapes.unshift(t); tapes = keep(tapes); albumDue = true
  if (t.won === 0) { long.champion++; long.flags.won = 1 }
  tape = null
  save(true)
  app.sound(t.won === 0 ? 'win' : 'lose')
  tell({ kind: 'finaleOver', record: duelOf(t) })
}
/** The eight newest, and always the best win. */
function keep(a: Tape[]): Tape[] { const b = a.slice(0, 8), best = a.filter(t => t.won === 0).sort((x, y) => y.score[0] / (y.score[1] + 1) - x.score[0] / (x.score[1] + 1))[0]; if (best && !b.includes(best)) b.push(best); return b }
function backToCity(): void {
  game = long; tape = null; paused = false; speed = 1
  setMode('city'); view.select(-1); view.overlay(null)
  catchUp(long); seenEvent = null
  const gone = (wall() - at) / 1000
  if (gone > 1.5) depart(gone)
  save(true)
}

// ---------- looking back ----------
let player: Player | null = null, reel: Frame[] = [], head = 0, playing = false, playDuel: Duel | null = null
function watch(id: string): void {
  const t = tapes.find(x => x.id === id)
  if (!t || (mode !== 'city' && mode !== 'watch')) return
  while (job) work() // straight from the table: the city outside first lives through the evening it missed
  if (mode === 'city') { settle(); at = wall() - (clock - Math.floor(clock)) * 1000; save() }
  player = new Player(t, rivalBy(t.rival).sit); game = player.g; head = 0; playing = true; playDuel = duelOf(t)
  catchUp(game); setMode('watch'); view.select(-1); view.overlay(null)
}
function watchTime(): void {
  if (mode !== 'city') return
  while (job) work()
  settle(); at = wall() - (clock - Math.floor(clock)) * 1000; save()
  reel = diary.frames(long); head = 0; playing = true; playDuel = null
  setMode('time'); view.select(-1); view.overlay(null)
}
function stopWatching(): void {
  if (mode !== 'watch' && mode !== 'time') return
  player = null; reel = []; playing = false; view.replay(null)
  backToCity()
}
function seek(f: number): void {
  f = Math.max(0, Math.min(1, f))
  if (mode === 'watch' && player) { head = f * player.tape.to; const g = player.g; player.to(head); if (player.g !== g) { game = player.g; catchUp(game) } seenLog = game.s.log[game.s.log.length - 1] }
  else if (mode === 'time') head = f * (reel.length - 1)
}

// ---------- the app the interface sees ----------
const app: App = {
  get game() { return game }, get mode() { return mode }, get view() { return view }, get settings() { return settings },
  get now() { return mode === 'city' ? (job ? long.s.t : clock) : mode === 'finale' ? duelClock : mode === 'watch' ? head : reel.length ? reel[Math.min(reel.length - 1, Math.floor(head))].t : clock },
  rivals, wake, get across() { const t = mode === 'watch' && player ? player.tape : tape; return t ? t.rivalName : '' }, get duels() { return tapes.map(duelOf) }, get paused() { return paused }, get speed() { return speed }, get saved() { return saved },
  do: commands,
  set(s) { settings = { ...settings, ...s }; albumDue = true; apply(); soon() },
  sound(name, amount) { try { ring(name, amount) } catch (e) { report(e) } },
  startFinale, leaveFinale() { if (mode === 'finale') backToCity() },
  pause(on) { if (mode === 'finale') { paused = on; if (on) save() } else if (mode === 'watch' || mode === 'time') playing = !on },
  setSpeed(x) { if (mode === 'finale') speed = Math.max(1, Math.min(60, x)) },
  watch, watchTime, throughTime: () => diary.frames(long),
  get playback(): Playback | null { return mode === 'watch' && player ? { duel: playDuel, frame: head, frames: player.tape.to, t: head, to: player.tape.to, playing } : mode === 'time' && reel.length ? { duel: null, frame: head, frames: reel.length - 1, t: reel[Math.min(reel.length - 1, Math.floor(head))].t, to: long.s.t, playing } : null },
  seek, stopWatching,
  async exportText() { save(true); return V.exportText(cityBody(), album()) },
  async importText(text) {
    let x
    try { x = await V.importText(text) } catch (e: any) { return (e && e.message) || 'That is not a city.' }
    if (mode !== 'city') { if (mode === 'finale') backToCity(); else stopWatching() }
    job = null
    try { shelf?.set('hc.before', V.wrap(1, cityBody())) } catch { /* no room for a spare */ }
    if (x.album) { try { readAlbum(x.album) } catch { /* the city matters more than its album */ } }
    seat(x.city); apply(); albumDue = true
    save(true)
    return null
  },
  restart() { try { shelf?.set('hc.before', V.wrap(1, cityBody())) } catch { /* no room for a spare */ } job = null; if (mode !== 'city') { game = long; setMode('city') } diary = new Diary(); fresh(); save(true); tell({ kind: 'begin' }) },
}
function apply(): void {
  document.documentElement.classList.toggle('calm', settings.calm)
  if (settings.quality !== 'auto') { quality = settings.quality === 'low' ? 0.55 : 1; view?.setQuality(quality) }
  if (!audio) return
  try { audio.volume(Math.max(settings.sound, settings.music)); audio.music(settings.music > 0); audio.effects(settings.sound > 0) } catch (e) { report(e) }
}
function fresh(): void {
  // a new city needs a number nobody chose; the core never sees where it came from
  const a = new Uint32Array(1)
  try { crypto.getRandomValues(a) } catch { a[0] = Date.now() }
  begun = Date.now(); long = S.createGame(((a[0] % 999983) + 1) | 0); game = long; clock = 0; at = wall(); tape = null; mode = 'city'; speed = 1
  diary.look(long); catchUp(long)
}
/** Sit down in a loaded city. */
function seat(c: V.City): void {
  begun = c.begun; long = c.game; game = long; tape = c.duel; mode = 'city'; speed = 1; clock = long.s.t; paused = false
  // a clock turned back gives nothing and takes nothing
  const now = wall(), gone = Math.max(0, (now - c.at) / 1000)
  at = now; catchUp(long)
  if (tape) {
    try { const r = rivalBy(tape.rival), p = resume(tape, r.sit); game = p.g; mind = p.brain; duelClock = game.s.t; at = Math.min(now, c.at); paused = true; speed = FINALE_SPEED; mode = 'finale'; document.documentElement.dataset.mode = 'finale'; seenLog = game.s.log[game.s.log.length - 1]; ui?.mode?.('finale'); return } catch (e) { report(e); tape = null; game = long; mode = 'city' }
  }
  ui?.mode?.('city')
  if (gone > 1) depart(gone); else S.touch(long)
}

// ---------- the loop ----------
let prev = 0, lastSave = 0, slow = 0, frames = 0, spent = 0, quality = 1, faults = 0, soundAt = 0, quietUntil = 0
let audioState: Mood = { era: 1, mogul: 0, lead: 0, heat: 0, wealth: 0, night: 0, duel: false, title: true }
const hush = (): void => { quietUntil = performance.now() + 400 }
const seenFaults = new Set<string>()
function report(e: any): void {
  faults++
  const m = String((e && e.stack) || e)
  if (seenFaults.has(m)) return
  seenFaults.add(m); console.error(e)
}
function tick(now: number): void {
  requestAnimationFrame(tick)
  if (asleep) return
  let dt = prev ? now - prev : 16
  prev = now
  if (dt < 0) dt = 0
  try {
    if (dt > 4000) { resumeFrom(); dt = 16 }
    advance(dt / 1000)
    if (job) { work(); if (job && !job.quiet && now - job.last > 90) { job.last = now; view.replay(job.r.frames[job.r.frames.length - 1]) } }
    view.sync(game, app.now)
    if (mode === 'time' && reel.length) view.replay(reel[Math.min(reel.length - 1, Math.floor(head))])
  } catch (e) { report(e) }
  const a = performance.now()
  try { view.frame(dt) } catch (e) { report(e) }
  try { ui.frame(dt, app.now) } catch (e) { report(e) }
  spent += performance.now() - a
  try { listen(now) } catch (e) { report(e) }
  pace(dt)
  const t = performance.now()
  if ((due && t > due) || t - lastSave > 10000) { lastSave = t; save() }
}
function advance(sec: number): void {
  if (job) return
  if (mode === 'city') {
    clock += sec; at = wall()
    const t = Math.floor(clock)
    if (t > long.s.t) { S.advance(long, t); diary.look(long); look(long) } else if (long.event !== seenEvent || long.say[long.say.length - 1] !== seenSay) look(long)
  } else if (mode === 'finale') {
    if (paused || !tape) return
    duelClock += sec * speed
    advanceFinale(game, Math.floor(duelClock), mind); look(game)
    if (game.s.over) { duelClock = game.s.t; finaleEnds() }
  } else if (mode === 'watch' && player) {
    if (!playing) return
    head = Math.min(player.tape.to, head + sec * WATCH_SPEED); player.to(head); game = player.g; look(game)
    if (head >= player.tape.to) { playing = false; if (playDuel) playDuel.exact = player.exact; if (!player.exact) console.warn('this duel was played under older rules') }
  } else if (mode === 'time' && playing) { head = Math.min(reel.length - 1, head + sec * Math.max(6, reel.length / 24)); if (head >= reel.length - 1) playing = false }
}
/** Coming back to a page that was hidden or a phone that slept. */
function resumeFrom(): void {
  prev = 0
  if (!door.check()) { sleep(); return }
  if (job || mode !== 'city') return
  const gone = (wall() - at) / 1000
  if (gone > 1) depart(gone); else at = wall()
}
/** Once a second or so: what the music should know. */
function listen(now: number): void {
  if (!audio || now - soundAt < 500) return
  soundAt = now
  const s = game.s, a = income(s, 0), b = income(s, 1)
  let hot = 0
  for (let p = 0; p < N; p++) if (s.own[p] === 0 && s.trb[p] >= 10) hot += s.trb[p] >= 20 ? 2 : 1
  audioState = { era: long.era, mogul: game.phase === 1 ? game.mogul : 0, lead: a + b > 0 && s.cnt[1] ? (a - b) / (a + b) : 0, heat: Math.min(1, hot / 8), wealth: Math.min(1, Math.log10(1 + a) / 12), night: s.night && s.phase === 1 ? 1 : 0, duel: mode === 'finale' || mode === 'watch', title: false }
  audio.set(audioState)
}
/** Give up a little sharpness before giving up smoothness. */
function pace(dt: number): void {
  if (view.dead !== undefined && !!view.dead !== dark) { dark = !!view.dead; trouble(dark ? SHORT : '') }
  frames++; slow += dt
  if (frames < 90) return
  const avg = slow / frames
  if (settings.quality === 'auto' && !job && !document.hidden) {
    // A phone saving its battery draws thirty frames a second whatever is asked of it: giving up sharpness then buys nothing.
    const thrift = avg > 31 && avg < 36 && spent / frames < 12
    if (avg > 22 && quality > 0.45 && !(thrift && downs > 1)) { downs++; ups = 9; quality = Math.max(0.45, quality * 0.85); view.setQuality(quality) }
    else if (thrift && downs > 1 && quality < 0.8) { quality = 0.8; view.setQuality(quality) }
    else if (avg < 17.2 && spent / frames < 7 && quality < 1 && ups < 3 && performance.now() - upAt > 5000) { ups++; upAt = performance.now(); step(quality < 0.75 ? 0.8 : 1) }
  }
  meter = { ms: +avg.toFixed(1), work: +(spent / frames).toFixed(1), quality: +quality.toFixed(2) }
  frames = 0; slow = 0; spent = 0
}
let stage: Stage | null = null
let downs = 0, upAt = 0, dark = false
/** A sharper picture asks for more memory, and a phone that has none closes the page without a word. So write down what is about to be tried. */
const BRAVE = 'hc.sharp'
function step(q: number): void {
  let bad = 9; try { bad = +(localStorage.getItem(BRAVE) || 9) } catch { /* no shelf, no memory of it */ }
  if (q >= bad) { ups = 9; return }
  try { localStorage.setItem(BRAVE, String(q)) } catch { /* the same */ }
  quality = q; view.setQuality(q)
  setTimeout(() => { try { if (!view.dead) localStorage.removeItem(BRAVE) } catch { /* the same */ } }, 6000)
}
const SHORT = 'There was not enough free memory to draw the city just now. Your city is safe. Close a few other apps or tabs, then try again.'
/** A plain sentence in place of an empty screen. */
function trouble(text: string): void {
  const m = dom('trouble'); if (!m) return
  m.hidden = !text; const p = m.querySelector('p'); if (p && text) p.textContent = text
  const b = m.querySelector('button'); if (b && text) b.onclick = () => { if (view?.again && ui) { m.hidden = true; dark = false; view.again() } else location.reload() }
}
let ups = 0, meter = { ms: 0, work: 0, quality: 1 }

/** The composer's names for things. Coins climb while the taps keep coming. */
const CALLED: Record<string, string> = { route: 'runner', rail: 'tunnel', square: 'lamp', renovate: 'build', answer: 'card', triumph: 'win' }
let climb = 0, climbAt = 0
function ring(name: string, x = 0): void {
  if (!audio || settings.sound <= 0) return
  let pitch: number | undefined
  if (name === 'collect') { const t = performance.now(); climb = t - climbAt < 700 ? Math.min(1, climb + 0.09) : 0.15; climbAt = t; pitch = climb }
  else if (name === 'upgrade') pitch = (x % 10) / 10
  else if (name === 'he-bids') { name = 'bid'; pitch = -1 }
  audio.sfx(CALLED[name] || name, pitch === undefined ? undefined : { pitch })
}

// ---------- opening the doors ----------
/** What it is all for: before the first evening, the title shows the city some years on, one bank amber and the other blue. Then the lights go out. */
let dreaming = false
function dream(): Frame {
  const own: number[] = [], ty: number[] = [], tier: number[] = [], h = (p: number, k: number): number => { const x = Math.sin((p + 1) * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x) }
  for (let p = 0; p < N; p++) { const let_ = h(p, 1) < 0.2, a = h(p, 2); own.push(let_ ? -1 : p < N / 2 ? 0 : 1); ty.push(let_ ? -1 : [1, 1, 2, 3, 4, 5, 5, 7, 8, 8][Math.floor(h(p, 3) * 10)]); tier.push(let_ ? 0 : 2 + Math.floor(a * a * 15)) }
  return { t: 0, own, ty, tier, inc: [1, 1] }
}
/** The first evening begins: down go the lights, and under the dark the city is its old small self again. */
async function wake(): Promise<void> {
  if (!dreaming) return; dreaming = false
  view.overlay({ dim: 1 }); await new Promise(r => setTimeout(r, 420)); view.replay(null)
  await view.finish(1500)
  view.overlay(null)
}
async function start(): Promise<void> {
  veil(0.05)
  await breathe()
  await door.enter()
  const city = await cityVault.load(V.cityFrom)
  await albumVault.load(b => { readAlbum(b); return true })
  veil(0.2)
  await breathe()
  view = new City() as CityView
  const first = !city
  if (city) { begun = city.begun; long = city.game } else fresh()
  game = long
  const canvas = dom<HTMLCanvasElement>('city')
  // a phone starts light and sharpens once the picture is up
  if (settings.quality === 'auto' && matchMedia('(pointer: coarse)').matches) { quality = 0.6; view.setQuality(quality) }
  else if (settings.quality === 'low') { quality = 0.55; view.setQuality(quality) }
  await view.start(canvas, long, f => veil(0.2 + 0.7 * f))
  veil(0.92)
  await breathe()
  try { audio = new CityAudio() } catch (e) { report(e) }
  ui = createUI(app, dom('ui'))
  const made = ui as any
  apply()
  if (city) seat(city)
  // the big moments: title, first lessons, homecoming, eras, the last table. A duel that was interrupted opens straight onto the table.
  if (made.ui) stage = conduct(app, made.ui, { title: mode === 'city' })
  if (cityVault.note && city) setTimeout(() => ui.note?.(cityVault.note), 2500)
  wire()
  view.resize()
  view.sync(game, app.now); view.frame(16)
  // a slow machine goes without the dream rather than wait for it
  if (first) { dreaming = true; view.replay(dream()); if (!(await view.finish(1600))) { dreaming = false; view.replay(null); await view.finish(4000) } view.frame(16) }
  veil(1)
  save(true)
  requestAnimationFrame(tick)
  if (first) tell({ kind: 'begin' }); else if (!job) look(long)
}
function wire(): void {
  const hide = () => { if (mode === 'finale') paused = true; if (mode === 'city' && !job) { settle(); at = wall() - (clock - Math.floor(clock)) * 1000 } save(true); audio?.suspend(); try { localStorage.removeItem(BRAVE) } catch { /* no shelf */ } }
  const show = () => { if (asleep) return; resumeFrom(); if (!asleep) audio?.resume() }
  document.addEventListener('visibilitychange', () => (document.hidden ? hide() : show()))
  addEventListener('pagehide', hide)
  addEventListener('pageshow', e => { if ((e as PageTransitionEvent).persisted) show() })
  document.addEventListener('freeze', hide); document.addEventListener('resume', show)
  let r = 0
  const fit = () => { cancelAnimationFrame(r); r = requestAnimationFrame(() => { view.resize(); ui.resize?.() }) }
  addEventListener('resize', fit); addEventListener('orientationchange', fit); window.visualViewport?.addEventListener('resize', fit)
  if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(document.body)
  // sound may only begin with a touch
  const wake = () => { try { audio?.unlock() } catch (e) { report(e) } }
  addEventListener('pointerdown', wake, { capture: true }); addEventListener('keydown', wake, { capture: true })
  // one thumb, no accidental zooming or rubber bands
  for (const g of ['gesturestart', 'gesturechange']) document.addEventListener(g, e => e.preventDefault(), { passive: false })
  document.addEventListener('dblclick', e => e.preventDefault())
  const back = dom('here'); if (back) back.onclick = () => location.reload()
}
addEventListener('error', e => { faults++; if (dev) seenFaults.add(String(e.message)) })
start().catch(e => {
  console.error(e)
  const why = String(e && e.message)
  trouble(/not offered/.test(why) ? 'This city is drawn with WebGL 2, and this browser does not offer it. Any iPhone from iOS 15.4 or a recent Mac browser does.' : /surface|interrupted/.test(why) ? SHORT : 'Something went wrong while opening the city. Your save is untouched. Try again.')
})

// ---------- for tests, only with #dev in the address ----------
if (dev) (window as any).__hc = {
  app, S, get long() { return long }, get game() { return game }, get view() { return view }, get ui() { return ui }, get stage() { return stage }, get audio() { return audioState },
  get stats() { return { ...meter, faults, saved, worked, mode, job: !!job, ...(view ? view.stats() : {}) } }, faults: seenFaults,
  /** As if the phone had been in a pocket for this long. */
  away(sec: number) { warp += sec; resumeFrom() },
  /** Turn the clock without telling anyone (reload afterwards, or go back). */
  warp(sec: number) { warp += sec },
  jump(sec: number) { if (mode === 'finale') { duelClock += sec } else { clock += sec; S.advance(long, Math.floor(clock)) } },
  money(x: number) { long.s.cash[0] += x; long.s.earn[0] += x },
  /** Everything the next era asks for. */
  ripe() { long.s.earn[0] = S.GATES[long.era - 1] * 31; long.s.cash[0] += S.GATES[long.era - 1] / 1000 },
  seat(text: string) { seat({ format: 1, at: wall(), begun: Date.now(), game: S.unpack(text), duel: null }); save(true) },
  save, vaults: { city: cityVault, album: albumVault }, get tape() { return tape }, get tapes() { return tapes }, peekTill,
}
