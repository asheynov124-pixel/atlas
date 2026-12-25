// Stops along the lane, and the lane itself. Shape: docs/CONTRACT.md section 8.
import { rnd, rpick, rweighted } from './rng.js';
import { WEATHERS, BACKERS, LEGS } from './content.js';
import { PERKS, PERK_BY_ID } from './perks/index.js';
import * as E from './engine.js';

const name = id => (BACKERS.find(b => b.id === id) || { name: 'Somebody' }).name;
const other = (s, b) => { const l = E.tablesOpen(s).filter(x => x !== b); return l.length ? rpick(s, l, 'lane') : b; };
const perkName = id => PERK_BY_ID[id].name;
const nextToll = s => LEGS[Math.min(LEGS.length - 1, s.leg.i + 1)].toll;
const opt = (id, label, sub, more = {}) => ({ id, label, sub, odds: null, cost: null, can: true, ...more });

export const STOPS = [
  { id: 'table', name: 'A Table', text: 'Somebody has kept you a chair.', colour: 'amber', weight: (s, r) => (r === 0 ? 0 : 2),
    setup(s, node, h) { h.draft(E.tablesOpen(s).includes(node.backer2) ? node.backer2 : rpick(s, E.tablesOpen(s), 'lane'), { extra: true }); return null; } },
  { id: 'rivals', name: 'Two at One Table', text: 'They are pretending not to know each other. Take from one and the other will sulk.', colour: 'red', weight: (s, r) => (r > 1 ? 1.2 : 0),
    setup(s, node) { const a = node.backer2 || rpick(s, E.tablesOpen(s), 'lane'), b = other(s, a); return a === b ? { options: [opt(a, name(a), 'Hear them out')] } : { options: [opt(a, name(a), 'Offend ' + name(b)), opt(b, name(b), 'Offend ' + name(a))] }; },
    choose(s, id, h) { for (const o of s.stop.options) if (o.id !== id) { s.snubbed[o.id] = (s.snubbed[o.id] || 0) + 1; s.favour[o.id] = Math.max(0, (s.favour[o.id] || 0) - 1); } h.draft(id, { extra: true }); return { result: name(id) + ' pulls out a chair.' }; } },
  { id: 'weather', name: 'Strange Weather', text: 'The sky has an idea.', colour: 'green', weight: () => 3,
    setup(s, node, h) { h.next({ weather: node.weather }); h.pearls(1, 'stop'); return null; } },
  { id: 'crooked', name: 'The Crooked Path', text: 'The toll ahead is doubled. So is the table after it.', colour: 'violet', weight: (s, r) => (r > 0 && !LEGS[r + 1].boss ? 1.6 : 0),
    setup(s, node, h) { h.next({ tollX: 2, perks: 1 }); return null; } },
  { id: 'pawn', name: 'The Pawn-Stall', text: 'He weighs your perks in one hand and breathes on them.', colour: 'brown', weight: (s, r) => (r > 2 ? 1 : 0),
    setup(s) { const l = s.perks.slice(-4); return { options: l.map(p => opt(p.id, 'Pawn ' + perkName(p.id), 'Half the next toll, now')).concat(opt('no', 'Keep walking', 'He shrugs')) }; },
    choose(s, id, h) { if (id === 'no') return { result: 'He puts the scales away.' }; h.losePerk(id); (s.pawned = s.pawned || []).push(id); h.money(nextToll(s) * 0.5, 'perk'); return { result: 'Your ticket says: some other night.' }; } },
  { id: 'swap', name: 'The Swap', text: 'One of yours for one of theirs. Same maker, wrapped in newspaper.', colour: 'teal', weight: (s, r) => (r > 1 ? 1 : 0),
    setup(s) {
      const l = s.perks.filter(p => PERK_BY_ID[p.id].backer && PERKS.some(q => q.backer === PERK_BY_ID[p.id].backer && !s.perks.some(x => x.id === q.id))).slice(-3);
      return { options: l.map(p => opt(p.id, 'Swap ' + perkName(p.id), 'For something else of ' + name(PERK_BY_ID[p.id].backer) + '\'s')).concat(opt('no', 'Keep what I have', 'Sensible')) };
    },
    choose(s, id, h) {
      if (id === 'no') return { result: 'The parcel sighs.' };
      const b = PERK_BY_ID[id].backer, pool = PERKS.filter(q => q.backer === b && !s.perks.some(x => x.id === q.id));
      h.losePerk(id); const got = rpick(s, pool, 'lane'); h.givePerk(got.id); return { result: 'Inside: ' + got.name + '.' };
    } },
  { id: 'crisis', name: 'The Drowned Bell', text: 'Everyone runs. You can carry one thing.', colour: 'white', weight: (s, r) => (r > 3 ? 1 : 0),
    setup(s) { return { options: [opt('crowd', 'The crowd', 'They follow you, and bring as many again. Your shelf breaks and your pearls roll away'), opt('pearls', 'The pearls', 'And four more. Most of the crowd is gone'), opt('perk', 'A stranger', 'They leave you a perk. You lose the crowd and all your pearls')] }; },
    choose(s, id, h) {
      const drop = () => h.crowd(-Math.ceil(s.crowd * 0.8), 'stop');
      if (id === 'crowd') { s.shelf.slots = s.shelf.slots.map(() => null); h.pearls(-s.pearls, 'stop'); h.crowd(s.crowd, 'stop'); return { result: 'They will tell this story for years.' }; }
      if (id === 'pearls') { drop(); h.pearls(4, 'stop'); return { result: 'Your pockets rattle as you run.' }; }
      drop(); h.pearls(-s.pearls, 'stop'); h.draft(rpick(s, E.tablesOpen(s), 'lane'), { extra: true }); return { result: 'The stranger was not a stranger.' };
    } },
  { id: 'gamble', name: 'Two Waves', text: 'Which reaches the post first? He tells you the odds. They are real.', colour: 'silver', who: 'hare', weight: () => 1.6,
    setup(s) { return { options: [opt('safe', 'Bet on the big one', 'Win: 3 pearls. Lose: 1 pearl', { odds: 0.6 }), opt('wild', 'Bet on the small one', 'Win: a perk. Lose: half your crowd', { odds: 0.4 }), opt('no', 'Only watch', 'Free')] }; },
    choose(s, id, h) {
      if (id === 'no') return { result: 'The big one. It is always the big one, except when it is not.' };
      const o = s.stop.options.find(x => x.id === id), won = rnd(s, 'misc') < o.odds;
      h.emit('gamble', { won, odds: o.odds, stake: id });
      if (id === 'safe') h.pearls(won ? 3 : -1, 'gamble');
      else if (won) h.draft(rpick(s, E.tablesOpen(s), 'lane'), { extra: true }); else h.crowd(-Math.ceil(s.crowd / 2), 'stop');
      return { result: won ? 'It hits the post and winks at you.' : 'So close that it hurts.' };
    } },
  { id: 'pool', name: 'The Rock Pool', text: 'Quiet. Something small is living its whole life in here.', colour: 'blue', weight: (s, r) => (LEGS[r].boss ? 6 : 0.8),
    setup(s) { return { options: [opt('lamp', 'Dry a lamp', s.lamps < s.lampsMax ? 'Relight one' : 'They are all lit', { can: s.lamps < s.lampsMax }), opt('gild', 'Rinse a perk', 'One of yours comes up gold', { can: s.perks.some(p => !p.gilded) }), opt('rest', 'Look for pearls', 'Find three')] }; },
    choose(s, id, h) {
      if (id === 'lamp') { h.lamp(1); return { result: 'It catches on the second try.' }; }
      if (id === 'gild') { const p = rpick(s, s.perks.filter(x => !x.gilded), 'misc'); h.gild(p.id); return { result: perkName(p.id) + ' shines.' }; }
      h.pearls(3, 'stop'); return { result: 'The crab did not want them.' };
    } },
  { id: 'gilder', name: 'The Gilder', text: 'She does teeth, frames and perks. Pearls only.', colour: 'gold', weight: (s, r) => (r > 1 ? 1.4 : 0),
    setup(s) { return { options: s.perks.filter(p => !p.gilded).slice(-5).map(p => opt(p.id, 'Gild ' + perkName(p.id), PERK_BY_ID[p.id].gild, { cost: 3, can: s.pearls >= 3 })).concat(opt('no', 'Not tonight', 'She is already asleep')) }; },
    choose(s, id, h) { if (id === 'no') return { result: 'Snoring.' }; h.pearls(-3, 'stop'); h.gild(id); return { result: 'It looks expensive now.' }; } },
  { id: 'lost', name: 'A Lost Stall', text: 'It is yours. From another night. The lamp is still lit.', colour: 'lamp', weight: () => 0,
    setup(s) { const id = s.meta.lost && s.meta.lost.perk; return { options: [opt('perk', id && PERK_BY_ID[id] ? 'Take ' + perkName(id) : 'Take the lamp', 'It was yours'), opt('lamp', 'Leave it, take the lamp', 'Relight one')] }; },
    choose(s, id, h) { const p = s.meta.lost && s.meta.lost.perk; s.lostFound = true; if (id === 'perk' && p && h.givePerk(p)) return { result: 'Still warm.' }; h.lamp(1); return { result: 'You do not look back at it.' }; } },
];
export const STOP_BY_ID = Object.fromEntries(STOPS.map(x => [x.id, x]));

export function makeLane(s) {
  const rows = [], tables = E.tablesOpen(s);
  for (let r = 0; r < LEGS.length - 1; r++) {
    const n = r === 0 ? 2 : 2 + (rnd(s, 'lane') < 0.6 ? 1 : 0);
    const cols = n === 3 ? [0, 1, 2] : rnd(s, 'lane') < 0.5 ? [0, 2] : rnd(s, 'lane') < 0.5 ? [0, 1] : [1, 2];
    const used = new Set(), row = [];
    let bag = [];
    for (const col of cols) {
      const def = rweighted(s, STOPS, d => (used.has(d.id) ? 0 : d.weight(s, r)), 'lane');
      used.add(def.id);
      if (!bag.length) bag = tables.slice();
      const backer = bag.splice(Math.floor(rnd(s, 'lane') * bag.length), 1)[0];
      row.push({ id: r + '.' + col, row: r, col, kind: def.id, backer, backer2: rpick(s, tables, 'lane'), weather: def.id === 'weather' ? rpick(s, WEATHERS, 'lane').id : null, to: [] });
    }
    rows.push(row);
  }
  if (s.meta.lost && s.meta.lost.perk) { const row = rows[Math.min(rows.length - 1, 2 + Math.floor(rnd(s, 'lane') * 5))]; row[0].kind = 'lost'; row[0].weather = null; }
  for (let r = 0; r + 1 < rows.length; r++) for (const a of rows[r]) {
    let to = rows[r + 1].filter(b => Math.abs(b.col - a.col) <= 1);
    if (to.length < 2) to = rows[r + 1].slice();
    a.to = to.map(b => b.id);
  }
  return { row: 0, rows, at: null };
}
