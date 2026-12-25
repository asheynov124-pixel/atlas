// One list of every perk and pact. Add nothing here: write in the backer's own file.
import brack from './brack.js';
import lees from './lees.js';
import pimodd from './pimodd.js';
import crake from './crake.js';
import tam from './tam.js';
import oriel from './oriel.js';
import hare from './hare.js';
import pacts from './pacts.js';

export const PERKS = [...brack, ...lees, ...pimodd, ...crake, ...tam, ...oriel, ...hare];
export const PACTS = [...pacts];
export const PERK_BY_ID = Object.fromEntries([...PERKS, ...PACTS].map(p => [p.id, p]));
