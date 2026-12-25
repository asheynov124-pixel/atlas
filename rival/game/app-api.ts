// What the interface may ask of the app, and what the app calls on the interface. Types only. Owner: app lead.
import type { Game, Frame, Report, CityView, Burst } from './types.ts'
import type { Say, Event } from '../core/solo.ts'
import type { Card } from '../core/engine.ts'
import type { Rival } from './champions.ts'
export type { Rival, Say, Event, Card }

/** Things that happened. The app finds them by watching the core; the interface decides how to show them. */
export type Happening =
  | { kind: 'begin' }                                   // a brand-new city: play the opening
  | { kind: 'return'; report: Report }                  // back after more than three minutes away
  | { kind: 'say'; say: Say }                           // a new line in g.say (who, key, a, b). Text comes from voices.ts
  | { kind: 'event'; event: Event }                     // a question is open (g.event); answer with app.do.answer
  | { kind: 'unlock'; type: number }                    // a new kind of business can be built
  | { kind: 'runners'; count: number }                  // one more runner may walk
  | { kind: 'canTurn' }                                 // the era can be turned: offer it
  | { kind: 'era'; era: number }                        // the era has just been turned
  | { kind: 'defeat'; mogul: number; how: number }      // the rival fell (MOGULS index)
  | { kind: 'canFinale' }
  | { kind: 'finaleOver'; record: Duel }
/** One finished (or running) last duel. watch() plays it again exactly. */
export interface Duel { id: string; rival: string; rivalName: string; seed: number; when: number; day: number; won: number; score: [number, number]; moves: number; exact?: boolean }
export interface Settings { sound: number; music: number; quality: 'auto' | 'low' | 'high'; calm: boolean; haptics: boolean }
/** Player commands. Each runs the core rule and returns null, or the core's reason why not.
 *  On success the app also does the burst of light, the sound, the save and (in the finale) the recording. */
export interface Commands {
  tap(p: number): number                                // money collected
  tapAll(): number                                      // every till of yours, one after another (keyboard: C)
  build(p: number, k: number): string | null
  upgrade(p: number, n?: number): string | null         // n <= 0: as many as he can afford
  calm(p: number): string | null
  renovate(p: number, k: number): string | null
  bid(p: number): string | null
  buySale(): string | null                              // the place the bank makes him sell (g.sale, solo.salePrice)
  setRunner(i: number, stops: number[], cards: Card[]): string | null
  drawRail(line: number, stops: number[]): string | null
  turnEra(landmark: number, charter: number): string | null
  setCharter(c: number): string | null
  answer(choice: number): string | null
}
export interface Playback { duel: Duel | null; frame: number; frames: number; t: number; to: number; playing: boolean }
export interface App {
  readonly game: Game                                   // what is on screen: the long game, or the finale, or a finale being watched
  readonly mode: 'city' | 'finale' | 'watch' | 'time'   // watch: a duel again. time: the city through time
  readonly view: CityView
  readonly settings: Settings
  readonly now: number                                  // game seconds with fraction; use it with peekTill
  readonly rivals: Rival[]                              // who can be met in the finale, strongest first
  wake(): Promise<void>                                // the first evening: put out the lights of the city the title was dreaming of
  readonly across: string                               // the name of whoever sits across the table in a duel, or ''
  readonly duels: Duel[]                                // finished finales, newest first
  readonly paused: boolean                              // only the finale can be paused
  readonly speed: number                                // 1 in the city; the finale runs at 6 unless changed
  readonly saved: { at: number; ok: boolean; note: string }
  do: Commands
  set(s: Partial<Settings>): void
  sound(name: string, amount?: number): void            // passes to audio.ts, silent if it has no such sound
  startFinale(rival?: string): string | null            // null when the duel is on the table
  leaveFinale(): void                                   // back to the city (a running duel is given up)
  pause(on: boolean): void
  setSpeed(x: number): void
  watch(id: string): void                               // play a finished duel again, 60x
  throughTime(): Frame[]                                // the long game, a few hundred frames at most
  watchTime(): void                                     // plays throughTime() on the city itself
  readonly playback: Playback | null
  seek(f: number): void                                 // 0..1 in watch and time
  stopWatching(): void
  exportText(): Promise<string>
  importText(text: string): Promise<string | null>      // null when it worked, else a sentence to show
  restart(): void                                       // throws this city away; ask first
}
/** ui/ui.ts exports: createUI(app: App, root: HTMLElement): UI */
export interface UI {
  frame(dt: number, now: number): void                  // every animation frame, dt in ms
  happen(h: Happening): void
  /** 0..1 while a long absence is being worked out (the city is already showing it); null when done */
  away?(f: number | null, seconds: number): void
  mode?(m: App['mode']): void
  note?(text: string): void                             // one quiet sentence (saving trouble, other tab)
  resize?(): void
  dispose?(): void
}
export type { Burst }
