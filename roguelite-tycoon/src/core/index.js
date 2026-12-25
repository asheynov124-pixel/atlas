// The only door into the core. See docs/CONTRACT.md.
import './engine.js';
export { newRun, step, act } from './engine.js';
export { view } from './view.js';
export { serialize, deserialize } from './save.js';
export { fmt } from './fmt.js';
export { WARES, BACKERS, WEATHERS, VESSELS, TIDES, LEGS, TUNE, CLIMBS } from './content.js';
export { PERKS, PACTS, PERK_BY_ID } from './perks/index.js';
export { BOSSES } from './bosses.js';
export { STOPS } from './stops.js';
export { UNLOCKS, LOTS } from './meta.js';
export * as meta from './meta.js';
export function drainEvents(s) { const e = s.ev; s.ev = []; return e; }
