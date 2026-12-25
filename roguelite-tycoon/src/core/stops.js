// Stops along the lane, and the lane itself. Shape: docs/CONTRACT.md section 8.
import { rnd, rpick, rweighted } from './rng.js';
import { WEATHERS, BACKERS, LEGS, WARES } from './content.js';
import { PERKS, PERK_BY_ID } from './perks/index.js';
import * as E from './engine.js';

const name = id => (BACKERS.find(b => b.id === id) || { name: 'Somebody' }).name;
const perkName = id => (PERK_BY_ID[id] ? PERK_BY_ID[id].name : 'something');
const table = (s, want) => { const l = E.tablesOpen(s); return l.includes(want) ? want : rpick(s, l, 'lane'); };
const nextToll = s => LEGS[Math.min(LEGS.length - 1, s.leg.i + 1)].toll;
const opt = (id, label, sub, more = {}) => ({ id, label, sub, odds: null, cost: null, can: true, ...more });
const spare = (s, b) => PERKS.filter(q => q.backer === b && !s.perks.some(x => x.id === q.id));
const topWare = s => { let b = 0; s.wares.forEach((w, i) => { if (w.n) b = i; }); return b; };
const noHand = s => { let b = -1; s.wares.forEach((w, i) => { if (w.n && !w.hand) b = i; }); return b; };

export const STOPS = [
  { id: 'table', name: 'A Table', text: 'Somebody has kept you a chair. A perk, now.', colour: 'amber', weight: (s, r) => (r === 0 ? 0 : 1.6),
    setup(s, node, h) { h.draft(table(s, node.backer2), { extra: true }); return null; } },

  { id: 'rivals', name: 'Two at One Table', text: 'They are pretending not to know each other. Take from one and the other will sulk.', colour: 'red', weight: (s, r) => (r > 1 && E.tablesOpen(s).length > 1 ? 1.2 : 0),
    setup(s, node) {
      const a = table(s, node.backer2), rest = E.tablesOpen(s).filter(x => x !== a), b = rest.length ? rpick(s, rest, 'lane') : null;
      if (!b) return { options: [opt(a, name(a), 'Hear them out')] };
      return { options: [opt(a, name(a), name(b) + ' will not forget it'), opt(b, name(b), name(a) + ' will not forget it')] };
    },
    // The one you turn down cools by a whole level and will not come to your next toll.
    choose(s, id, h) {
      for (const o of s.stop.options) if (o.id !== id) { s.snubbed[o.id] = (s.snubbed[o.id] || 0) + 1; s.favour[o.id] = Math.max(0, (s.favour[o.id] || 0) - 2); if (s.visitor === o.id) s.visitor = id; }
      s.favour[id] = (s.favour[id] || 0) + 1;
      h.draft(id, { extra: true }); return { result: name(id) + ' pulls out a chair.' };
    } },

  { id: 'weather', name: 'Strange Weather', text: 'The sky has an idea. There is a pearl in it for you.', colour: 'green', weight: () => 3,
    setup(s, node, h) { h.next({ weather: node.weather }); h.pearls(1, 'stop'); return null; } },

  { id: 'crooked', name: 'The Crooked Path', text: 'The toll ahead is doubled. So is the table after it.', colour: 'violet', weight: (s, r) => (r > 0 && !LEGS[r + 1].boss ? 1.5 : 0),
    setup(s, node, h) { h.next({ tollX: 2, perks: 1 }); return null; } },

  { id: 'pawn', name: 'The Pawn-Stall', text: 'He weighs your perks in one hand and breathes on them.', colour: 'brown', weight: (s, r) => (r > 2 ? 1 : 0),
    setup(s) {
      const old = s.meta.pawn.filter(id => PERK_BY_ID[id] && !s.perks.some(p => p.id === id)).slice(-2);
      return { options: s.perks.slice(-3).map(p => opt(p.id, 'Pawn ' + perkName(p.id), 'Half the next toll, now'))
        .concat(old.map(id => opt('buy:' + id, 'Redeem ' + perkName(id), 'Your own ticket, from another night', { cost: 3, can: s.pearls >= 3 })))
        .concat(opt('no', 'Keep walking', 'He shrugs')) };
    },
    choose(s, id, h) {
      if (id === 'no') return { result: 'He puts the scales away.' };
      if (id.startsWith('buy:')) { const p = id.slice(4); h.pearls(-3, 'stop'); h.givePerk(p); (s.redeemed = s.redeemed || []).push(p); return { result: perkName(p) + ' has missed you.' }; }
      h.losePerk(id); (s.pawned = s.pawned || []).push(id); h.money(nextToll(s) * 0.5, 'perk'); return { result: 'Your ticket says: some other night.' };
    } },

  { id: 'swap', name: 'The Swap', text: 'One of yours for one of theirs. Same maker, wrapped in newspaper.', colour: 'teal', weight: (s, r) => (r > 1 ? 1 : 0),
    setup(s) {
      const l = s.perks.filter(p => PERK_BY_ID[p.id].backer && spare(s, PERK_BY_ID[p.id].backer).length);
      return { options: l.slice(-3).map(p => opt(p.id, 'Swap ' + perkName(p.id), 'For a mystery of ' + name(PERK_BY_ID[p.id].backer) + '\'s, already gilded')).concat(opt('no', 'Keep what I have', 'Sensible')) };
    },
    choose(s, id, h) {
      if (id === 'no') return { result: 'The parcel sighs.' };
      const pool = spare(s, PERK_BY_ID[id].backer);
      h.losePerk(id); const got = rpick(s, pool, 'lane'); h.givePerk(got.id); h.gild(got.id); return { result: 'Inside: ' + got.name + '.' };
    } },

  { id: 'crisis', name: 'The Drowned Bell', text: 'Everyone runs. You can carry one thing. The rest stays here.', colour: 'white', weight: (s, r) => (r > 3 ? 1 : 0),
    setup(s) {
      const o = [opt('crowd', 'The crowd', 'It doubles. Your shelf breaks and your pearls roll away'), opt('pearls', 'The pearls', 'And four more. Most of the crowd is gone, and the shelf')];
      if (s.wares.some(w => w.hand)) o.push(opt('hands', 'The Hands', 'They work double all next stretch. Most of the crowd is gone, and your pearls'));
      return { options: o.concat(opt('perk', 'A stranger', 'They leave you a perk. You lose crowd, shelf and pearls')) };
    },
    choose(s, id, h) {
      const crowd = () => h.crowd(-Math.ceil(s.crowd * 0.8), 'stop'), pearls = () => { if (s.pearls) h.pearls(-s.pearls, 'stop'); }, shelf = () => { s.shelf.slots = s.shelf.slots.map(() => null); };
      if (id === 'crowd') { shelf(); pearls(); h.crowd(s.crowd, 'stop'); return { result: 'They will tell this story for years.' }; }
      if (id === 'pearls') { crowd(); shelf(); h.pearls(4, 'stop'); return { result: 'Your pockets rattle as you run.' }; }
      if (id === 'hands') { crowd(); pearls(); h.next({ handX: 2 }); return { result: 'They cling to your sleeves, and they are grateful.' }; }
      crowd(); shelf(); pearls(); h.draft(table(s), { extra: true }); return { result: 'The stranger was not a stranger.' };
    } },

  { id: 'gamble', name: 'Two Waves', text: 'Which reaches the post first? He tells you the odds. They are real.', colour: 'silver', who: 'hare', weight: () => 1.5,
    setup(s) { return { options: [
      opt('safe', 'Bet on the big one', 'Win 3 pearls. Lose 1', { odds: 0.6 }),
      opt('wild', 'Bet on the small one', 'Win a perk. Lose half your crowd', { odds: 0.4 }),
      opt('mad', 'Bet it hits neither', 'Win a perk, gilded, and 4 pearls. Lose a lamp', { odds: 0.25, can: s.lamps > 1 }),
      opt('no', 'Only watch', 'Free')] }; },
    choose(s, id, h) {
      if (id === 'no') return { result: 'The big one. It is always the big one, except when it is not.' };
      const o = s.stop.options.find(x => x.id === id), won = rnd(s, 'misc') < o.odds;
      h.emit('gamble', { won, odds: o.odds, stake: id });
      if (id === 'safe') { if (won) h.pearls(3, 'gamble'); else if (s.pearls) h.pearls(-1, 'gamble'); }
      else if (id === 'wild') { if (won) h.draft(table(s), { extra: true }); else h.crowd(-Math.ceil(s.crowd / 2), 'stop'); }
      else if (won) { const p = rpick(s, spare(s, table(s)), 'lane'); if (p) { h.givePerk(p.id); h.gild(p.id); } h.pearls(4, 'gamble'); }
      else h.lamp(-1);
      return { result: won ? 'It hits the post and winks at you.' : 'So close that it hurts.' };
    } },

  { id: 'pool', name: 'The Rock Pool', text: 'Quiet. Something small is living its whole life in here.', colour: 'blue', weight: (s, r) => (LEGS[r].boss ? 6 : 0.8),
    setup(s) { return { options: [opt('lamp', 'Dry a lamp', s.lamps < s.lampsMax ? 'Relight one' : 'They are all lit', { can: s.lamps < s.lampsMax }), opt('gild', 'Rinse a perk', 'The pool picks one of yours and gilds it', { can: s.perks.some(p => !p.gilded) }), opt('rest', 'Look for pearls', 'Find three')] }; },
    choose(s, id, h) {
      if (id === 'lamp') { h.lamp(1); return { result: 'It catches on the second try.' }; }
      if (id === 'gild') { const p = rpick(s, s.perks.filter(x => !x.gilded), 'misc'); h.gild(p.id); return { result: perkName(p.id) + ' shines.' }; }
      h.pearls(3, 'stop'); return { result: 'The crab did not want them.' };
    } },

  { id: 'gilder', name: 'The Gilder', text: 'She does teeth, frames and perks. Pearls only.', colour: 'gold', weight: (s, r) => (r > 1 ? 1.4 : 0),
    setup(s) { return { options: s.perks.filter(p => !p.gilded).slice(-5).map(p => opt(p.id, 'Gild ' + perkName(p.id), PERK_BY_ID[p.id].gild, { cost: 3, can: s.pearls >= 3 })).concat(opt('no', 'Not tonight', 'She is already asleep')) }; },
    choose(s, id, h) { if (id === 'no') return { result: 'Snoring.' }; h.pearls(-3, 'stop'); h.gild(id); return { result: 'It looks expensive now.' }; } },

  { id: 'black', name: 'Under the Plank', text: 'A smaller market, under the market. They have your size.', colour: 'black', weight: (s, r) => (r > 0 ? 1.4 : 0),
    setup(s) {
      const h = noHand(s), w = topWare(s), m = E.nextMilestone(s.wares[w].n) - s.wares[w].n;
      const o = [];
      if (h >= 0) o.push(opt('hand', 'A Hand, no questions', 'It already knows how to sell ' + WARES[h].name, { cost: 2, can: s.pearls >= 2 }));
      o.push(opt('crate', 'A crate that fell off something', m + ' more of ' + WARES[w].name + ', to the next doubling', { cost: 3, can: s.pearls >= 3 }));
      if (!s.sight) o.push(opt('map', 'A map of the lane', 'Every lantern, as far as the water', { cost: 1, can: s.pearls >= 1 }));
      return { options: o.concat(opt('no', 'Touch nothing', 'Wise. Wipe your hands anyway')), data: { hand: h, ware: w, n: m } };
    },
    choose(s, id, h) {
      const d = s.stop.data;
      if (id === 'hand') { h.pearls(-2, 'stop'); s.wares[d.hand].hand = true; return { result: 'It waves. You wish it had not.' }; }
      if (id === 'crate') { h.pearls(-3, 'stop'); E.gain(s, d.ware, d.n); return { result: 'Something in it is still ticking.' }; }
      if (id === 'map') { h.pearls(-1, 'stop'); s.sight = 99; return { result: 'It is drawn on the back of a fish.' }; }
      return { result: 'You were never here.' };
    } },

  { id: 'lost', name: 'A Lost Stall', text: 'It is yours. From another night. The lamp is still lit.', colour: 'lamp', weight: () => 0,
    setup(s) { const id = s.meta.lost && s.meta.lost.perk, has = PERK_BY_ID[id] && !s.perks.some(p => p.id === id); return { options: [opt('perk', has ? 'Take ' + perkName(id) : 'Search the drawers', has ? 'It was yours' : 'Four pearls, under the lining'), opt('lamp', 'Take the lamp', s.lamps < s.lampsMax ? 'Relight one' : 'They are all lit', { can: s.lamps < s.lampsMax })] }; },
    choose(s, id, h) {
      const p = s.meta.lost && s.meta.lost.perk; s.lostFound = true;
      if (id === 'lamp') { h.lamp(1); return { result: 'You do not look back at it.' }; }
      if (p && h.givePerk(p)) { if (s.meta.rules.includes('lost')) h.gild(p); return { result: 'Still warm.' }; }
      h.pearls(4, 'stop'); return { result: 'You always did hide things there.' };
    } },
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
  if (s.meta.lost && s.meta.lost.perk) { const row = rows[2 + Math.floor(rnd(s, 'lane') * 5)]; row[0].kind = 'lost'; row[0].weather = null; }
  for (let r = 0; r + 1 < rows.length; r++) for (const a of rows[r]) {
    let to = rows[r + 1].filter(b => Math.abs(b.col - a.col) <= 1);
    if (to.length < 2) to = rows[r + 1].slice();
    a.to = to.map(b => b.id);
  }
  return { row: 0, rows, at: null };
}
