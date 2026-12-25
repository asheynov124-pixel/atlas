// Between runs: what is kept, what sand buys, who remembers what. Pure functions, new objects out.
import { BACKERS, VESSELS } from './content.js';
import { sandFor } from './engine.js';
import { PERK_BY_ID } from './perks/index.js';

export const PROFILE_VERSION = 1;
export const UNLOCKS = [
  { id: 'backer.crake', kind: 'backer', name: 'Crake\'s card', text: 'He has seen you drop things. He would like to see more.', cost: 20 },
  { id: 'backer.tam', kind: 'backer', name: 'A blank card', text: 'Tam Nobody will find you now. You may owe the Moon.', cost: 40 },
  { id: 'backer.hare', kind: 'backer', name: 'A bent card', text: 'The Hare agrees to be seen with you.', cost: 60 },
  { id: 'vessel.thimble', kind: 'vessel', name: 'The Thimble Boy', text: VESSELS[1].text, cost: VESSELS[1].sand },
  { id: 'vessel.clerk', kind: 'vessel', name: 'The Drowned Clerk', text: VESSELS[2].text, cost: VESSELS[2].sand },
  { id: 'vessel.diver', kind: 'vessel', name: 'The Bell-Diver', text: VESSELS[3].text, cost: VESSELS[3].sand },
  { id: 'vessel.glass', kind: 'vessel', name: 'The Glass-Eater', text: VESSELS[4].text, cost: VESSELS[4].sand },
  { id: 'rule.pearl', kind: 'rule', name: 'A Pocket', text: 'Begin each night with two pearls.', cost: 50 },
  { id: 'rule.lamp', kind: 'rule', name: 'A Fourth Hook', text: 'Hang a fourth lamp.', cost: 160 },
  { id: 'rule.lost', kind: 'rule', name: 'A Long Rope', text: 'The perk in your lost stall comes back gilded.', cost: 70 },
  { id: 'clue.1', kind: 'clue', name: 'A receipt', text: 'One whistle, slightly used. Sold.', cost: 15 },
  { id: 'clue.2', kind: 'clue', name: 'A second receipt', text: 'One temper, hot. Buyer to collect.', cost: 30 },
  { id: 'clue.3', kind: 'clue', name: 'A torn receipt', text: 'Paid in full: one coin.', cost: 60 },
];
// One lot of her comes back with each win, in this order.
export const LOTS = ['a tapping foot', 'her whistle', 'her temper', 'the smell of her coat', 'her left hand', 'the name she called you', 'her memory of you'];

export function newProfile() {
  return { v: PROFILE_VERSION, sand: 0, runs: 0, wins: 0, best: 0, bestLeg: 0, vessels: ['errand'], backers: ['brack', 'pimodd', 'oriel'], tide: 0, lots: 0, rules: [], owned: [], flags: {}, pawn: [], lost: null, seen: { perks: {}, stops: {}, bosses: {} }, memory: [] };
}
export function forRun(p) {
  return { first: p.runs === 0, runs: p.runs, backers: p.backers.slice(), rules: p.rules.slice(), lost: p.lost, pawn: p.pawn.slice(), knowsCoin: !!p.flags.knowsCoin };
}
const copy = x => JSON.parse(JSON.stringify(x));
export function finishRun(profile, s) {
  const p = copy(profile), news = [], won = !!(s.over && s.over.won), sand = sandFor(s);
  p.runs++; p.sand += sand; p.best = Math.max(p.best, s.best); p.bestLeg = Math.max(p.bestLeg, s.leg ? s.leg.i + 1 : 0);
  for (const id of s.stats.offers.flat()) if (PERK_BY_ID[id]) p.seen.perks[id] = 1;
  if (!p.backers.includes('lees') && s.shelf.open) { p.backers.push('lees'); news.push({ kind: 'backer', id: 'lees', text: 'Grandmother Lees saw you put a bottle by. She approves.' }); }
  if (won) {
    p.wins++; p.lost = null;
    if (p.lots < LOTS.length - 1) { p.lots++; news.push({ kind: 'lot', id: String(p.lots), text: 'You bought back ' + LOTS[p.lots - 1] + '.' }); }
    else if (!p.flags.knowsCoin) { p.flags.knowsCoin = true; news.push({ kind: 'story', id: 'coin', text: 'Oriel is looking at your coin.' }); }
    if (s.refused && !p.flags.ended) { p.flags.ended = true; p.lots = LOTS.length; news.push({ kind: 'story', id: 'ending', text: 'She knows you.' }); }
    if (p.flags.ended && s.tide >= p.tide && p.tide < 12) { p.tide++; news.push({ kind: 'tide', id: String(p.tide), text: 'A higher tide is possible.' }); }
  } else {
    const last = s.perks[s.perks.length - 1];
    p.lost = last ? { perk: last.id, leg: s.leg ? s.leg.i : 0 } : null;
  }
  if (s.lostFound && !won && p.lost) p.lost = { ...p.lost };
  p.pawn = p.pawn.filter(id => !(s.redeemed || []).includes(id)).concat(s.pawned || []).slice(-6);
  const by = {}; for (const q of s.perks) { const b = PERK_BY_ID[q.id] && PERK_BY_ID[q.id].backer; if (b) by[b] = (by[b] || 0) + 1; }
  const top = Object.entries(by).sort((a, b) => b[1] - a[1])[0];
  const memory = { won, why: s.over ? s.over.why : 'sea', leg: s.leg ? s.leg.i : 0, boss: s.firstBoss || null, build: top ? top[0] : null, snubbed: Object.keys(s.snubbed), crackedLast: !!(s.sum && s.stats.crack && s.streak === 0), pawned: s.pawned || [], topPerk: s.perks.length ? s.perks[0].id : null };
  p.memory = p.memory.concat(memory).slice(-8);
  return { profile: p, sand, news, memory };
}
export function shop(p) {
  return UNLOCKS.map(u => { const owned = p.owned.includes(u.id); return { ...u, owned, can: !owned && p.sand >= u.cost }; });
}
export function buyUnlock(profile, id) {
  const u = UNLOCKS.find(x => x.id === id);
  if (!u || profile.owned.includes(id) || profile.sand < u.cost) return { ok: false, profile };
  const p = copy(profile); p.sand -= u.cost; p.owned.push(id);
  const [kind, what] = id.split('.');
  if (kind === 'backer') p.backers.push(what);
  if (kind === 'vessel') p.vessels.push(what);
  if (kind === 'rule') p.rules.push(what);
  if (kind === 'clue') p.flags['clue' + what] = true;
  return { ok: true, profile: p };
}
export const serializeProfile = p => JSON.stringify(p);
export function parseProfile(text) {
  try {
    const p = JSON.parse(text), d = newProfile();
    if (!p || typeof p !== 'object' || !(p.v <= PROFILE_VERSION)) return d;
    return { ...d, ...p, seen: { ...d.seen, ...p.seen }, flags: { ...p.flags } };
  } catch { return newProfile(); }
}
export { BACKERS };
