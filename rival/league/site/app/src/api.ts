// What main.ts hands to every section: mount(el, data, api). Sections own `el` and nothing outside it.
import type { CityView, News } from '../../view.ts';
export interface CityOptions {
  news?: News[];            // that day's news from advance(): puts takeovers, fires and renovations on the map in their true order
  ms?: number;              // how long the change from the previous view takes on screen (default 900)
  reset?: boolean;          // a new match: forget what was there (also happens by itself when the day goes backwards)
  selected?: number;        // a plot to mark, -1 for none
  marked?: number[];        // plots to frame with a dashed line, for example legal places to build
  runners?: boolean;        // default true
  labels?: boolean;         // district names, default true
}
export interface CityCanvas {
  /** Show this picture; changes since the last one are animated. The canvas is drawn at its CSS size, so size it with CSS. */
  setView(view: CityView, options?: CityOptions): void;
  /** Plot under a point in CSS pixels measured from the canvas's top left corner, or -1. */
  pick(x: number, y: number): number;
  /** Where a plot is on the canvas, in the same pixels; height 0 is the ground. */
  where(plot: number, height?: number): [number, number];
  destroy(): void;
}
export interface Api {
  openMatch(id: string): void; openContender(id: string): void;
  makeCity(canvas: HTMLCanvasElement): CityCanvas;
  /** The contender's guilloche portrait, size in CSS pixels. */
  rosette(contender: any, size: number): HTMLCanvasElement;
  money(v: number): string;  // 9,400 / 412,000 / 4.1 million
  tint(contender: any): string; ink: { paper: string; ink: string; soft: string; red: string; blue: string };
}
