// The one place that says which rules the league plays. Swap this line to change arena.
export * from '../arena/index.ts';
import * as C from '../arena/index.ts';
export const ACTION_LEN = 4;
export const DECISIONS = C.DAYS;
export const CORE_VERSION: string = C.VERSION;
