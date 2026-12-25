import type { State } from '../core/engine.ts'
import type { Game, Frame, Report } from '../core/solo.ts'
export type { State, Game, Frame, Report }

/** Everything drawn on top of the city while the player is deciding something. */
export interface Overlay {
  /** plots to mark, with a meaning the city turns into light */
  marks?: { p: number; as: 'can' | 'cannot' | 'yours' | 'his' | 'take' | 'stop' | 'station' | 'warn' }[]
  /** change per second at each plot if the player goes ahead (from solo.preview) */
  deltas?: number[][]
  /** loops being drawn or shown: plots in order, closed ones return to the start; colour 0-4 per runner, amber when it wastes money */
  loops?: { stops: number[]; closed: boolean; runner: number; bad?: boolean; active?: boolean }[]
  rails?: { stops: number[]; line: number; active?: boolean }[]
  /** building to ghost in on a plot */
  ghost?: { p: number; type: number } | null
  dim?: number // 0..1 how far the rest of the city goes dark
}
export type Burst = 'collect' | 'build' | 'upgrade' | 'tier' | 'take' | 'lost' | 'fire' | 'calm' | 'renovate' | 'lamp' | 'square' | 'tunnel' | 'era' | 'unlock' | 'defeat'
export interface Anchor { x: number; y: number; on: boolean; k: number } // CSS px above the roof; on = in view; k = scale (1 at the default zoom)

export interface CityView {
  /** Resolves when shaders and geometry are ready. progress 0..1 */
  start(canvas: HTMLCanvasElement, g: Game, progress?: (f: number) => void): Promise<void>
  /** Call every frame before frame(). now = fractional game seconds. Reads g only; rebuilds what changed (s.version, map, floors). */
  sync(g: Game, now: number): void
  frame(dt: number): void // dt in ms
  resize(): void
  pick(x: number, y: number): number // plot under a CSS pixel, or -1
  anchor(p: number, out?: Anchor): Anchor
  pan(dx: number, dy: number): void
  zoomAt(x: number, y: number, factor: number): void
  /** Move the camera. pad = CSS px covered by the interface on each side, so the place lands in the free part. */
  flyTo(p: number, o?: { zoom?: number; ms?: number; pad?: { t: number; r: number; b: number; l: number } }): void
  flyOver(o?: { ms?: number }): void // the whole city
  select(p: number): void // -1 none
  overlay(o: Overlay | null): void
  burst(kind: Burst, p: number, amount?: number): void
  /** Night photograph of a place, or of what would stand there, for cards. */
  photo(p: number, canvas: HTMLCanvasElement, as?: { type: number; level: number }): void
  /** Draw the city as it was in a frame of a Report (null = live again). blend 0..1 towards next. */
  replay(f: Frame | null): void
  quality(): number; setQuality(q: number): void
  /** counters for tests: draw calls, triangles, last frame ms */
  stats(): Record<string, number>
  /** Why there is no picture, once there is nothing more to try; and the button that tries all the same. */
  finish(ms: number): Promise<boolean>
  dead?: string; again?(): void
}
