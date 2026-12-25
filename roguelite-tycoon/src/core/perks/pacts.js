// PACTS: one for every pair of the seven. Two ways to get rich, welded into one machine.
// A pact joins the cards once you own something from each of its two backers. Shape: docs/CONTRACT.md section 6.
// They lean on the WAYS (pour, shelf, crowd, breaking, debt, hands, wagers), never on a particular perk.
import { digitsOf, fmt } from '../fmt.js';

const thumb = e => e.src === 'thumb';
const good = e => e.verdict === 'honest' || e.verdict === 'true';
const pastBrim = (c, e) => Math.max(0, e.ringN - c.s.rings);
const hands = s => s.wares.map((w, i) => (w.hand && w.n ? i : -1)).filter(i => i >= 0);
const digits = s => (s.debt.owed >= 1 ? digitsOf(s.debt.owed) : 0);
const bottles = s => s.shelf.slots.map((b, i) => (b ? i : -1)).filter(i => i >= 0);

// How many rings past the brim the crowd can stack up for: 3 people, then 9 more, then 27 more. Gilded, the first is free.
const stacked = c => { let n = 0, need = 3; while (need <= c.s.crowd && n < 30) { n++; need += Math.pow(3, n + 1); } return n + (c.g ? 1 : 0); };
// How many rings past the brim the Moon will hold: the debt doubles for each, and starts at a tenth of a toll.
const onTab = c => Math.max(c.s.debt.owed, c.h.tollBase() * 0.1);
const tabMax = c => c.h.tollBase() * (c.g ? 40 : 10);
const tabRings = c => (c.s.leg ? Math.max(0, Math.floor(Math.log2(tabMax(c) / onTab(c)) + 1e-9)) : 0);
// The bottles that go into the House Special: all of them, or all but the oldest when gilded.
const inTheGlass = c => { const l = bottles(c.s).sort((a, b) => c.s.shelf.slots[a].age - c.s.shelf.slots[b].age); return c.g && l.length > 1 ? l.slice(0, -1) : l; };

export default [
  // ------------------------------------------------------------------ Brack and somebody
  {
    id: 'pact.house_special', backers: ['brack', 'lees'], name: 'The House Special', rarity: 2, opens: 'shelf',
    text: 'Let go at the brim with a full shelf and it all goes into the glass: every year on it doubles that pour, up to eight years.',
    gild: 'The oldest bottle is only waved over the glass: it counts, and goes back on the shelf.',
    counter: c => ({ n: Math.min(8, bottles(c.s).reduce((a, i) => a + c.s.shelf.slots[i].age, 0)), max: 8, label: c.h.cellar().full ? 'years, ready' : 'years' }),
    hooks: {
      saleMult(c, e) {
        if (!thumb(e) || e.ringN < c.s.rings || e.msToCrack == null || !c.h.cellar().full) return;   // no msToCrack: a broken glass being priced
        const y = Math.min(8, bottles(c.s).reduce((a, i) => a + c.s.shelf.slots[i].age, 0));
        if (y > 0) { e.data.special = Math.pow(2, y); e.mult(e.data.special, 'House Special'); }
      },
      afterSale(c, e) {
        if (!thumb(e) || !e.data.special) return;
        for (const i of inTheGlass(c)) c.h.lose(i);
        c.h.fire('all in the glass', e.data.special);
      },
    },
  },
  {
    id: 'pact.human_pyramid', backers: ['brack', 'pimodd'], name: 'Human Pyramid', rarity: 2,
    text: 'Past the brim the crowd stacks up to hold the glass, 3 for one ring, 9 more for the next, then 27: nobody leaves, unless it breaks.',
    gild: 'The first ring holds itself: 3 for the second, 9 for the third, then 27.',
    counter: c => ({ n: stacked(c), label: 'storeys' }),
    hooks: {
      crackAt(c, e) { const n = stacked(c); if (n && e.at >= e.rings) e.at = Math.max(e.at, e.rings + n + 0.7); },
      saleAdd(c, e) { const n = thumb(e) ? pastBrim(c, e) : 0; if (n && n <= stacked(c)) e.crowd = Math.max(e.crowd, c.s.crowd); },
      crowdLoss(c, e) { const n = e.sale && thumb(e.sale) ? pastBrim(c, e.sale) : 0; if (n && n <= stacked(c)) e.n = 0; },   // they are holding it up
      afterSale(c, e) { const n = thumb(e) ? pastBrim(c, e) : 0; if (n) c.h.fire(n + (n > 1 ? ' storeys' : ' storey')); },
      onCrack(c, e) { if (!e.fell && !e.free && e.pos >= c.s.rings + 1) { e.share = 1; c.h.fire('it all comes down'); } },
    },
  },
  {
    id: 'pact.no_glass', backers: ['brack', 'crake'], name: 'Look, No Glass', rarity: 2,
    text: 'When the glass breaks, keep your thumb down: the pour hangs in the air and triples for each of three more rings, then falls, and only then they run.',
    gild: 'It bounces once, and climbs three more.',
    init: { n: 0, from: 0 },
    counter: c => (c.s.pour && c.s.pour.air ? { n: c.me.n, max: c.g ? 2 : 1, label: 'in the air' } : null),
    hooks: {
      onPress(c) { c.me.n = 0; },
      onCrack(c, e) {
        if (e.fell) return;
        if (!e.held || c.me.n >= (c.g ? 2 : 1)) { if (c.me.n) c.h.fire('splash'); c.me.n = 0; return; }
        if (!c.me.n++) c.me.from = Math.floor(e.pos + 0.1);
        e.free = true;
        c.h.hang(e.pos, Math.floor(e.pos + 0.1) + 3.8, e.ware);
        c.h.fire('look, no glass');
      },
      saleMult(c, e) {      // three for every ring in the air, whatever a ring is worth in this vessel
        const k = thumb(e) && c.me.n && e.msToCrack != null ? e.ringN - c.me.from : 0;
        if (k > 0) e.mult(Math.max(1, Math.pow(3, k) * c.h.ringValue(c.me.from) / c.h.ringValue(e.ringN)), 'No Glass');
      },
      afterSale(c, e) { if (thumb(e)) c.me.n = 0; },
    },
  },
  {
    id: 'pact.moon_holds', backers: ['brack', 'tam'], name: 'She Can Hold It', rarity: 2, opens: 'debt',
    text: 'The Moon holds the glass past the brim, and doubles what you owe for every ring, until you owe ten tolls.',
    gild: 'Until you owe forty.',
    counter: c => ({ n: tabRings(c), label: 'rings she will hold' }),
    hooks: {
      crackAt(c, e) { const n = tabRings(c); if (n && e.at >= e.rings) e.at = Math.max(e.at, e.rings + n + 0.7); },
      afterSale(c, e) {
        const n = thumb(e) ? Math.min(pastBrim(c, e), tabRings(c)) : 0;
        if (!n) return;
        c.h.debt(onTab(c) * Math.pow(2, n) - c.s.debt.owed);
        c.h.fire('owe x' + Math.pow(2, n));
      },
    },
  },
  {
    id: 'pact.puppet_strings', backers: ['brack', 'oriel'], name: 'Puppet Strings', rarity: 2,
    text: 'Hands move only when you pour: each sells at every ring you climb past, paid x1 at the first, x2 at the second, up to x10.',
    gild: 'They sell with both hands: twice at every ring.',
    needs: s => s.wares.some(w => w.hand) && !s.perks.some(p => p.id === 'pact.frightened_hands'),
    counter: c => ({ n: hands(c.s).length, label: 'on strings' }),
    hooks: {
      handCycle(c, e) { e.ms *= 1e6; },
      onRing(c, e) {
        const l = hands(c.s); if (e.ring > 10 || !l.length) return;
        for (const i of l) c.h.handSell(i, { ringN: e.ring, x: e.ring * (c.g ? 2 : 1), label: 'Strings' });
        c.h.fire('ring ' + e.ring);
      },
    },
  },
  {
    id: 'pact.heads_or_thunder', backers: ['brack', 'hare'], name: 'Heads or Thunder', rarity: 2,
    text: 'At the brim, slide sideways to toss a coin, up to three times: heads the pour pays x4, tails it breaks and nobody blames you.',
    gild: 'The first toss is always heads.',
    init: { n: 0 },
    counter: c => (c.me.n > 0 ? { n: Math.pow(4, c.me.n), max: 64, label: 'riding on it' } : null),
    hooks: {
      onPress(c) { c.me.n = 0; },
      onGesture(c, e) {
        const p = c.s.pour;
        if (e.kind !== 'side' || !p || e.ring < c.s.rings || c.me.n >= 3 || c.me.n < 0) return;
        const won = c.h.chance(0.5) || (c.g && !c.me.n);
        c.h.emit('gamble', { won, odds: c.g && !c.me.n ? 1 : 0.5, stake: 'pour' });
        if (!won) { c.me.n = -1; c.h.smash(); return c.h.fire('tails'); }
        c.me.n++;
        p.start = c.s.rings; p.t0 = c.s.t; p.lastRing = c.s.rings; p.told = false;   // it settles back to the brim: time to think again
        c.h.fire('heads', Math.pow(4, c.me.n));
      },
      saleMult(c, e) { if (thumb(e) && c.me.n > 0 && e.msToCrack != null) e.mult(Math.pow(4, c.me.n), 'Heads'); },
      afterSale(c, e) { if (thumb(e)) c.me.n = 0; },
      onCrack(c, e) { if (!e.fell) { if (c.me.n < 0) e.free = true; c.me.n = 0; } },
    },
  },

  // ------------------------------------------------------------------ Grandmother Lees and somebody
  {
    id: 'pact.free_tasting', backers: ['lees', 'pimodd'], name: 'Free Tasting', rarity: 2, opens: 'shelf',
    text: 'Sell an old bottle and the next customers taste it, one per year in it, up to twelve: each also pays for the whole bottle again.',
    gild: 'Every taster brings a cousin for each year in the bottle.',
    init: { q: [] },
    counter: c => ({ n: c.me.q.length, max: 12, label: 'tasters' }),
    hooks: {
      onShelfSell(c, e) {
        const b = e.bottle; if (b.age < 1) return;
        for (let i = 0; i < b.age && c.me.q.length < 12; i++) c.me.q.push({ ware: b.ware, ringN: b.ringN, stall: b.stall, age: b.age });
        c.h.fire('a queue of tasters');
      },
      afterSale(c, e) {
        if (!thumb(e) || !c.me.q.length) return;
        const b = c.me.q.shift();
        c.h.sell({ ware: b.ware, ringN: b.ringN, stall: b.stall, x: Math.pow(2, b.age), label: 'Tasting' });
        if (c.g) c.h.crowd(b.age);
        c.h.fire('mmm');
      },
    },
  },
  {
    id: 'pact.sea_glass', backers: ['lees', 'crake'], name: 'Sea Glass', rarity: 2, opens: 'shelf',
    text: 'A broken glass washes up on your shelf as a brim of sea glass, and sea glass grows to six years old.',
    gild: 'It washes up already three years old.',
    counter: c => ({ n: c.s.shelf.slots.filter(b => b && b.sea).length, label: 'sea glass' }),
    hooks: {
      onCrack(c, e) {
        const i = c.h.shelve({ ware: e.ware, ringN: c.s.rings, age: c.g ? 3 : 0 });
        if (i < 0 || !c.s.shelf.slots[i]) return;
        c.s.shelf.slots[i].sea = true; c.h.fire('washed up');
      },
      onTick(c, e) {      // the shelf's own clock stops at its cap; sea glass keeps going
        const l = bottles(c.s).filter(i => c.s.shelf.slots[i].sea && c.s.shelf.slots[i].age < 6); if (!l.length) return;
        const { cap, ms } = c.h.cellar();
        for (const i of l) {
          const b = c.s.shelf.slots[i]; if (b.age < cap) continue;
          b.ms += e.ms; if (b.ms >= ms) { b.ms = 0; c.h.age(1, 6 - cap, i); c.h.fire(b.age + ' years'); }
        }
      },
    },
  },
  {
    id: 'pact.old_debts', backers: ['lees', 'tam'], name: 'Old Debts', rarity: 2, opens: 'shelf',
    text: 'Your bottles can grow as many years old as your debt has digits, up to eight, and every loan ages the shelf a year.',
    gild: 'Up to twelve.',
    counter: c => ({ n: Math.min(c.g ? 12 : 8, digits(c.s)), max: c.g ? 12 : 8, label: 'years allowed' }),
    hooks: {
      onTake(c) { c.s.debt.open = true; },
      shelfCap(c, e) { e.cap = Math.max(e.cap, Math.min(c.g ? 12 : 8, digits(c.s))); },
      onBorrow(c) { const n = c.h.age(1); if (n) c.h.fire('aged ' + n); },
    },
  },
  {
    id: 'pact.night_deposit', backers: ['lees', 'oriel'], name: 'Night Deposit', rarity: 2, opens: 'shelf',
    text: 'Hands stop paying you: they drop the same takings into every bottle on your shelf, where money doubles every year like the rest.',
    gild: 'They drop in double.',
    needs: s => s.wares.some(w => w.hand),
    hooks: {
      salePrice(c, e) { if (e.src === 'hand' && !e.preview && bottles(c.s).length) { e.data.bank = e.total; e.total = 0; } },
      afterSale(c, e) {
        if (!(e.data.bank > 0)) return;
        const l = bottles(c.s); if (!l.length) return c.h.money(e.data.bank, 'hand');
        for (const i of l) {
          const b = c.s.shelf.slots[i];
          b.stall = Math.min(1e300, b.stall + e.data.bank * (c.g ? 2 : 1) / (c.h.ringValue(b.ringN) * Math.pow(2, b.age) * c.s.crowd));
        }
        c.h.fire('clink');
      },
    },
  },
  {
    id: 'pact.angels_share', backers: ['lees', 'hare'], name: "Angels' Share", rarity: 2, opens: 'shelf',
    text: 'Past its oldest a bottle tosses a coin every year, up to three times: heads its price goes x4, tails the angels drink it.',
    gild: 'It tosses two coins and needs only one head.',
    counter(c) {
      const l = c.s.shelf.slots.filter(b => b && b.tms > 0 && (b.toss || 0) < 3); if (!l.length) return null;
      return { n: Math.ceil((c.h.cellar().ms - Math.max(...l.map(b => b.tms))) / 1000), label: 'seconds to the toss' };
    },
    hooks: {
      onTick(c, e) {
        const l = bottles(c.s); if (!l.length) return;
        const { cap, ms } = c.h.cellar(), odds = c.g ? 0.75 : 0.5;
        for (const i of l) {
          const b = c.s.shelf.slots[i], old = b.sea && c.h.has('pact.sea_glass') ? Math.max(cap, 6) : cap;
          if ((b.toss || 0) >= 3 || b.age < old) continue;
          b.tms = (b.tms || 0) + e.ms;
          if (b.tms < ms) continue;
          b.tms = 0;
          const won = c.h.chance(odds);
          c.h.emit('gamble', { won, odds, stake: 'bottle' });
          if (won) { b.toss = (b.toss || 0) + 1; c.h.age(2, b.age + 2 - cap, i); c.h.fire('heads', 4); }
          else { c.h.lose(i); c.h.fire('angels'); }
        }
      },
    },
  },

  // ------------------------------------------------------------------ Pim and Odd and somebody
  {
    id: 'pact.encore', backers: ['pimodd', 'crake'], name: 'Encore', rarity: 2,
    text: 'Break a glass and the crowd doubles to see it again, up to three times over, but ten pours without a break and the extra ones go home.',
    gild: 'Up to five times over.',
    init: { n: 0, extra: 0, wait: 0 },
    counter: c => (c.me.n ? { n: c.me.wait, max: 10, label: 'pours of patience' } : null),
    hooks: {
      onCrack(c, e) {
        e.free = true; c.me.wait = 10;
        if (c.me.n >= (c.g ? 5 : 3)) return c.h.fire('again!');
        const was = c.s.crowd; c.h.crowd(was);
        c.me.n++; c.me.extra += Math.max(0, c.s.crowd - was); c.h.fire('encore!', 2);
      },
      afterSale(c, e) {
        if (!thumb(e) || !c.me.n || --c.me.wait > 0) return;
        const x = c.me.extra; c.me.n = 0; c.me.extra = 0; c.h.crowd(-Math.min(x, c.s.crowd - 1)); c.h.fire('they got bored');
      },
      onLegEnd(c) { const x = c.me.extra; c.me.n = 0; c.me.extra = 0; c.me.wait = 0; if (x) c.h.crowd(-Math.min(x, c.s.crowd - 1)); },
    },
  },
  {
    id: 'pact.split_the_bill', backers: ['pimodd', 'tam'], name: 'Split the Bill', rarity: 2, opens: 'debt',
    text: 'Everyone in the crowd carries a share of your debt: whoever leaves takes it with them and leaves the same in your till.',
    gild: 'They leave double, out of guilt.',
    counter: c => (c.s.debt.owed > 0 ? { n: c.s.crowd, label: 'sharing it' } : null),
    hooks: {
      onCrowd(c, e) {
        if (e.to >= e.from || !(c.s.debt.owed > 0)) return;
        const x = c.s.debt.owed * (e.from - e.to) / e.from;
        c.h.debt(-x); c.h.money(c.g ? x * 2 : x);
        c.h.fire(fmt(x, { short: true }) + ' walked off');
      },
    },
  },
  {
    id: 'pact.ovation', backers: ['pimodd', 'oriel'], name: 'Standing Ovation', rarity: 2,
    text: 'The Hands applaud: each time the crowd grows, every Hand sells a brim at once for each new face, up to five.',
    gild: 'For up to fifteen.',
    needs: s => s.wares.some(w => w.hand),
    init: { busy: false },
    hooks: {
      onCrowd(c, e) {
        if (e.to <= e.from || e.why === 'back' || c.me.busy || c.s.phase !== 'stall') return;
        const l = hands(c.s); if (!l.length) return;
        const n = Math.min(c.g ? 15 : 5, e.to - e.from);
        c.me.busy = true;                                  // applause does not applaud itself
        for (const i of l) c.h.handSell(i, { ringN: Math.max(c.s.rings, c.s.copy ? c.s.copy.ring : 1), x: n, label: 'Ovation' });
        c.me.busy = false;
        c.h.fire('clap', n);
      },
    },
  },
  {
    id: 'pact.money_on_you', backers: ['pimodd', 'hare'], name: 'Money on You', rarity: 2,
    text: 'The crowd bets on every seventh customer: hit the line and it doubles, by up to 100 people, miss and half of it leaves.',
    gild: 'It doubles by up to 250.',
    init: { won: 0 },
    counter: c => ({ n: c.s.cust ? (13 - c.s.cust.seq % 7) % 7 : 0, label: 'until the bet' }),
    hooks: {
      lineFor(c, e) { if (e.seq % 7 === 6) { e.kind = 'bettor'; if (e.line == null) e.line = Math.min(3, c.s.rings); } },
      afterSale(c, e) {
        if (!thumb(e) || c.s.cust.kind !== 'bettor' || e.verdict === 'dare') return;
        const n = good(e) ? Math.min(c.g ? 250 : 100, c.s.crowd) : -Math.floor(c.s.crowd / 2);
        c.s.cust.kind = 'plain'; if (n) c.h.crowd(n);
        c.h.fire(n > 0 ? 'they all won' : 'they all lost');
      },
      onCrack(c, e) { if (!e.fell && c.s.cust.kind === 'bettor') { e.share = Math.max(e.share, 0.5); c.h.fire('they all lost'); } },
    },
  },

  // ------------------------------------------------------------------ Crake and somebody
  {
    id: 'pact.insurance_job', backers: ['crake', 'tam'], name: 'Insurance Job', rarity: 2, opens: 'debt',
    text: 'Every glass is insured: break it and you are paid five times what was in it, and owe the Moon for one.',
    gild: 'You are paid twelve times.',
    hooks: {
      onCrack(c, e) {
        if (!(e.value > 0)) return;
        const x = c.g ? 12 : 5;
        c.h.money(e.value * x); c.h.debt(e.value); c.h.fire('what a shame', x);
      },
    },
  },
  {
    id: 'pact.glass_hands', backers: ['crake', 'oriel'], name: 'Glass Hands', rarity: 2,
    text: 'Break a glass and it becomes a glass Hand and scares nobody: up to seven, each repeating every Hand sale until the toll.',
    gild: 'Glass Hands survive the toll.',
    needs: s => s.wares.some(w => w.hand),
    init: { n: 0 },
    counter: c => ({ n: c.me.n, max: 7, label: 'glass Hands' }),
    hooks: {
      onCrack(c, e) { if (c.me.n < 7) { c.me.n++; e.free = true; c.h.fire('a glass Hand'); } },
      saleMult(c, e) { if (e.src === 'hand' && c.me.n) e.mult(1 + c.me.n, 'Glass Hands'); },
      onLegEnd(c) { if (!c.g) c.me.n = 0; },
    },
  },
  {
    id: 'pact.heads_it_holds', backers: ['crake', 'hare'], name: 'Heads, It Held', rarity: 2,
    text: 'Every break is a coin toss: heads it pays x6 what was in the glass and nobody minds, tails the next toss pays double, up to x48.',
    gild: 'It starts at x12, up to x96.',
    init: { k: 0 },
    counter: c => ({ n: (c.g ? 12 : 6) * Math.pow(2, c.me.k), max: c.g ? 96 : 48, label: 'on heads' }),
    hooks: {
      onCrack(c, e) {
        const won = c.h.chance(0.5), x = (c.g ? 12 : 6) * Math.pow(2, c.me.k);
        c.h.emit('gamble', { won, odds: 0.5, stake: 'glass' });
        if (won) { e.free = true; c.me.k = 0; c.h.money(e.value * x); c.h.fire('heads, it held', x); }
        else { c.me.k = Math.min(3, c.me.k + 1); c.h.fire('tails'); }
      },
    },
  },

  // ------------------------------------------------------------------ Tam, Oriel, the Hare
  {
    id: 'pact.frightened_hands', backers: ['tam', 'oriel'], name: 'Frightened Hands', rarity: 2, opens: 'debt',
    text: 'Hands work one time faster for every digit in what you owe, up to ten, and sit down when you owe nothing.',
    gild: 'Up to twenty.',
    needs: s => s.wares.some(w => w.hand) && !s.perks.some(p => p.id === 'pact.puppet_strings'),
    init: { d: 0 },
    counter: c => ({ n: Math.min(c.g ? 20 : 10, digits(c.s)), max: c.g ? 20 : 10, label: 'times as fast' }),
    hooks: {
      handCycle(c, e) { const d = Math.min(c.g ? 20 : 10, digits(c.s)); e.ms = d ? e.ms / d : e.ms * 1e6; },
      onTick(c) {
        const d = Math.min(c.g ? 20 : 10, digits(c.s)); if (d === c.me.d) return;
        c.h.fire(d > c.me.d ? 'faster!' : d ? 'phew' : 'they sit down', d); c.me.d = d;
      },
    },
  },
  {
    id: 'pact.toss_the_moon', backers: ['tam', 'hare'], name: 'Toss the Moon for It', rarity: 2, opens: 'debt',
    text: 'Once a stretch, toss a coin for your whole debt: heads the Moon pays you twice as much instead, tails you owe double.',
    gild: 'Best of two: tails lets you toss once more.',
    init: { n: 1 },
    button: c => ({ label: c.me.n && c.s.debt.owed > 0 ? 'Toss for ' + fmt(c.s.debt.owed, { short: true }) : 'Toss', ready: c.s.phase === 'stall' && c.me.n > 0 && c.s.debt.owed > 0 }),
    hooks: {
      onLegStart(c) { c.me.n = 1; c.me.again = false; },
      onAct(c) {
        const owed = c.s.debt.owed, won = c.h.chance(0.5);
        c.h.emit('gamble', { won, odds: 0.5, stake: 'debt' });
        c.me.n--;
        if (won) { c.h.debt(-owed); c.h.money(owed * 2); c.h.fire('heads, she pays'); }
        else { c.h.debt(owed); c.h.fire('tails, double', 2); if (c.g && !c.me.again) { c.me.again = true; c.me.n = 1; } }
      },
    },
  },
  {
    id: 'pact.one_armed_bandits', backers: ['oriel', 'hare'], name: 'One-Armed Bandits', rarity: 2,
    text: 'Every Hand sale spins a wheel with three pictures: three the same in a row and every Hand sells three brims at once.',
    gild: 'The wheel has only two pictures.',
    needs: s => s.wares.some(w => w.hand),
    init: { pic: -1, n: 0 },
    counter: c => ({ n: c.me.n, max: 3, label: ['shells', 'moons', 'ears'][c.me.pic] || 'in a row' }),
    hooks: {
      onHandSale(c, e) {
        if (e.data.jackpot) return;
        const p = c.h.int(0, c.g ? 1 : 2);
        c.me.n = p === c.me.pic ? c.me.n + 1 : 1; c.me.pic = p;
        if (c.me.n < 3) return;
        c.me.n = 0; c.me.pic = -1;
        c.h.fire('three in a row');
        for (const i of hands(c.s)) c.h.handSell(i, { ringN: Math.max(c.s.rings, c.s.copy ? c.s.copy.ring : 1), x: 3, label: 'Jackpot', data: { jackpot: true } });
      },
    },
  },
];
