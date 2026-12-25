import { VERSION } from './engine.js';
import { WARES } from './content.js';
import { PERK_BY_ID } from './perks/index.js';

export function serialize(s) { return JSON.stringify({ ...s, ev: [], pour: null }); }
export function deserialize(text) {
  let s; try { s = typeof text === 'string' ? JSON.parse(text) : null; } catch { return null; }
  if (!s || typeof s !== 'object' || !s.rng || !Array.isArray(s.wares) || !(s.v <= VERSION)) return null;
  // Room for growth: a content update may add wares or retire perks.
  while (s.wares.length < WARES.length) s.wares.push({ n: 0, x: 1, hand: false, cyc: 0 });
  s.perks = s.perks.filter(p => PERK_BY_ID[p.id]);
  if (s.draft && s.draft.cards.some(c => !c.startsWith('house.') && !PERK_BY_ID[c])) s.draft.cards = s.draft.cards.filter(c => c.startsWith('house.') || PERK_BY_ID[c]);
  s.ev = []; s.pour = null;
  return s;
}
