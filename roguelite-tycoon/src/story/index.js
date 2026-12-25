// Everything anybody says in Moonwrack.
import { ARCS } from './arc.js';
import { GRAN } from './gran.js';
import { DAWN } from './dawn.js';
import { GREET } from './greet.js';
import { REACT } from './react.js';
import { BARKS, CROWD, TUTORIAL } from './barks.js';
import { BOSS_LINES } from './bosses.js';
import { STOP_LINES } from './stops.js';
import { EPITAPHS } from './epitaphs.js';

export const STORY = [...GRAN, ...ARCS, ...DAWN, ...GREET, ...REACT, ...BARKS, ...CROWD, ...TUTORIAL, ...BOSS_LINES, ...STOP_LINES, ...EPITAPHS];

export { LOTS, LOT_ORDER, ENDING } from './gran.js';
export * as NAMES from './names.js';
export * from './facts.js';
