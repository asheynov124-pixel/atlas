// Two memories. The last duel as seed + rival + the player's timestamped moves, played again exactly;
// and the long city as a few hundred small pictures, thinned as it ages.
import * as S from '../core/solo.ts'
import { createFinale, advanceFinale, type Brain } from '../core/finale.ts'
import { hashState, result } from '../core/duel.ts'
import { DAY } from '../core/engine.ts'
import { N } from '../core/map.ts'
import type { Game, Frame } from '../core/solo.ts'

// ---------- the duel ----------
/** [time, what, ...numbers]. what: 0 tap 1 build 2 upgrade 3 calm 4 renovate 5 bid 6 runner 7 buySale */
export type Step = [number, number, ...any[]]
export interface Tape { id: string; seed: number; rival: string; rivalName: string; when: number; steps: Step[]; to: number; end: string; won: number; score: [number, number]; day: number }
export const DO = ['tap', 'build', 'upgrade', 'calm', 'renovate', 'bid', 'setRunner', 'buySale'] as const
export const newTape = (seed: number, rival: string, rivalName: string, when: number): Tape => ({ id: when.toString(36) + '-' + (seed >>> 0).toString(36), seed, rival, rivalName, when, steps: [], to: 0, end: '', won: -1, score: [0, 0], day: 0 })
export function write(tape: Tape, g: Game, what: (typeof DO)[number], args: any[]): void { tape.steps.push([g.s.t, DO.indexOf(what), ...args]) }
/** Does a command that gave r belong on the tape? A tap that finds an empty till still counts as a visit in the core. */
export const counts = (g: Game, what: string, args: any[], r: any): boolean => (what === 'tap' ? g.s.own[args[0]] === 0 : r === null)
function act(g: Game, m: Step): void { const f = (S as any)[DO[m[1]]]; if (typeof f === 'function') f(g, ...structured(m.slice(2))) }
const structured = (a: any[]): any[] => a.map(x => (x && typeof x === 'object' ? JSON.parse(JSON.stringify(x)) : x))
/** Close the tape when the sixty days are over. */
export function seal(tape: Tape, g: Game): void { const r = result(g.s); tape.to = g.s.t; tape.end = hashState(g.s); tape.won = r.winner; tape.score = [r.score[0], r.score[1]]; tape.day = r.day }

/** A duel that can be stood in front of and walked through, forwards or back. */
export class Player {
  g: Game; i = 0
  readonly tape: Tape; brain: Brain; private sit: () => Brain
  /** sit gives a fresh opponent, so one that remembers starts every showing knowing nothing. */
  constructor(tape: Tape, sit: () => Brain) { this.tape = tape; this.sit = sit; this.brain = sit(); this.g = createFinale(tape.seed, this.brain) }
  to(t: number): void {
    t = Math.min(Math.floor(t), Math.max(this.tape.to, this.g.s.t))
    if (t < this.g.s.t) { this.brain = this.sit(); this.g = createFinale(this.tape.seed, this.brain); this.i = 0 }
    const st = this.tape.steps
    while (this.i < st.length && st[this.i][0] <= t) { const m = st[this.i++]; advanceFinale(this.g, m[0], this.brain); act(this.g, m) }
    advanceFinale(this.g, t, this.brain)
  }
  get exact(): boolean { return this.g.s.over && hashState(this.g.s) === this.tape.end }
}
/** Pick a running duel up where it was put down (the page was closed). */
export function resume(tape: Tape, sit: () => Brain): { g: Game; brain: Brain } { const p = new Player(tape, sit); p.to(tape.to); return p }

// ---------- the city through time ----------
const A = '0123456789abcdefghijklmnopqrstuvwxyz'
const short = (x: number): number => (isFinite(x) ? +x.toPrecision(4) : 0)
/** 120 places in 360 letters: whose and what (one), how many storeys (two). */
export function pressFrame(f: Frame): [number, number, number, string] {
  let s = ''
  for (let p = 0; p < N; p++) { const t = Math.max(0, Math.min(1295, f.tier[p] | 0)); s += A[(f.own[p] + 1) * 10 + (f.ty[p] + 1)] + A[(t / 36) | 0] + A[t % 36] }
  return [f.t, short(f.inc[0]), short(f.inc[1]), s]
}
export function openFrame(a: [number, number, number, string]): Frame {
  const own: number[] = [], ty: number[] = [], tier: number[] = []
  for (let p = 0; p < N; p++) { const c = A.indexOf(a[3][p * 3]); own.push(((c / 10) | 0) - 1); ty.push((c % 10) - 1); tier.push(A.indexOf(a[3][p * 3 + 1]) * 36 + A.indexOf(a[3][p * 3 + 2])) }
  return { t: a[0], own, ty, tier, inc: [a[1], a[2]] }
}
/** One picture a game day at first. When the drawer is full every other one goes, so weeks fit in a few dozen kilobytes. */
export class Diary {
  every = 1; next = 0; shots: [number, number, number, string][] = []
  static readonly FULL = 180
  look(g: Game): void {
    const d = Math.floor(g.s.t / DAY)
    if (d < this.next && this.shots.length) return
    const last = this.shots[this.shots.length - 1]
    if (last && last[0] >= g.s.t) return
    this.shots.push(pressFrame(S.frameOf(g.s)))
    if (this.shots.length > Diary.FULL) { this.shots = this.shots.filter((_, i) => i % 2 === 0); this.every *= 2 }
    this.next = d + this.every
  }
  frames(g: Game): Frame[] { const f = this.shots.map(openFrame); if (!f.length || f[f.length - 1].t < g.s.t) f.push(S.frameOf(g.s)); return f }
  toJSON(): unknown { return { every: this.every, next: this.next, shots: this.shots } }
  static from(o: any): Diary { const d = new Diary(); if (o && Array.isArray(o.shots)) { d.shots = o.shots.filter((x: any) => Array.isArray(x) && typeof x[3] === 'string' && x[3].length === N * 3); d.every = Math.max(1, o.every | 0); d.next = o.next | 0 } return d }
}
