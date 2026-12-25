// GRANDMOTHER LEES, the cellar-keeper. Way to get rich: pour, leave it alone, and sell something ancient at the right moment.
// Any of hers opens the shelf. A year is one doubling. `h.cap()` is how many years a bottle reaches by itself.

const slots = c => c.s.shelf.slots;
const oldest = (c, not = -1) => slots(c).reduce((b, x, i) => (x && i !== not && (b < 0 || x.age > slots(c)[b].age) ? i : b), -1);
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

export default [
  {
    id: 'lees.deep_drawers', backer: 'lees', name: 'Deep Drawers', rarity: 0, opens: 'shelf',
    text: 'Every milestone you buy adds a drawer to the shelf, up to eight places.',
    gild: 'Every milestone also leaves a brim-full bottle in an empty drawer.',
    init: { n: 0 },
    counter: c => ({ n: c.h.places(), max: 8, label: 'drawers' }),
    hooks: {
      shelfPlaces(c, e) { e.n = Math.max(e.n, Math.min(8, e.n + c.me.n)); },
      onMilestone(c, e) {
        const was = c.h.places(); c.me.n = Math.min(8, c.me.n + 1);
        const more = c.h.places() > was, put = c.g && c.h.shelve({ ware: e.ware, ringN: c.s.rings }) >= 0;
        if (more || put) c.h.fire(put ? 'a full drawer' : 'a new drawer');
      },
    },
  },
  {
    id: 'lees.do_not_disturb', backer: 'lees', name: 'Do Not Disturb', rarity: 0, opens: 'shelf',
    text: 'The shelf ages six times faster while you leave the glass alone, and not at all while you pour.',
    gild: 'Twelve times faster.',
    counter: c => ({ n: c.s.pour ? 0 : c.g ? 12 : 6, label: c.s.pour ? 'disturbed' : 'times faster' }),
    hooks: {
      shelfRate(c, e) { e.ms /= c.g ? 12 : 6; if (c.s.pour) e.stop = true; },
      onShelfTick(c, e) { c.h.fire('undisturbed: ' + plural(e.bottle.age, 'year')); },
    },
  },
  {
    id: 'lees.same_glass', backer: 'lees', name: 'Same Glass', rarity: 0, opens: 'shelf',
    text: 'The next pour after a shelf sale is as old as the bottle you just sold: x2 for every year, up to x64.',
    gild: 'The next three pours are all that old.',
    init: { y: 0, n: 0 },
    counter: c => (c.me.n && c.me.y ? { n: Math.pow(2, c.me.y), max: 64, label: 'times, next pour' } : null),
    hooks: {
      onShelfSell(c, e) { c.me.y = Math.min(6, e.bottle.age); c.me.n = c.me.y ? (c.g ? 3 : 1) : 0; },
      saleMult(c, e) { if (e.src === 'thumb' && c.me.n > 0) e.mult(Math.pow(2, c.me.y), 'Same Glass'); },
      afterSale(c, e) { if (e.src === 'thumb' && c.me.n > 0) { c.me.n--; c.h.fire('same glass', Math.pow(2, c.me.y)); } },
    },
  },
  {
    id: 'lees.pass_it_down', backer: 'lees', name: 'Pass It Down', rarity: 0, opens: 'shelf',
    text: 'Sell your oldest bottle and the next oldest inherits its years, less one for the funeral, up to three past the limit.',
    gild: 'The heirs may go five years past the limit.',
    init: { slot: -1, age: 0 },
    counter: c => { const i = oldest(c); return i < 0 ? null : { n: slots(c)[i].age, max: c.h.cap() + (c.g ? 5 : 3), label: 'years in the family' }; },
    hooks: {
      onShelfSell(c, e) {
        const next = oldest(c, e.slot);
        c.me.slot = next < 0 || slots(c)[next].age <= e.bottle.age ? e.slot : -1; c.me.age = e.bottle.age;
      },
      afterSale(c, e) {
        if (e.src !== 'shelf' || c.me.slot < 0) return;
        const gone = !slots(c)[c.me.slot], heir = oldest(c), room = c.h.cap() + (c.g ? 5 : 3); c.me.slot = -1;
        if (!gone || heir < 0 || c.me.age < 2) return;          // nobody died, nobody is left, or the funeral took it all
        const n = c.h.age(c.me.age - 1, room - c.h.cap(), heir);
        if (n) c.h.fire('inherits ' + plural(c.me.age - 1, 'year'));
      },
    },
  },
  {
    id: 'lees.all_in_one', backer: 'lees', name: 'All In One', rarity: 1, opens: 'shelf',
    text: 'When the shelf is full it melts into one bottle with all their years added together, up to nine.',
    gild: 'Up to twelve years.',
    counter: c => ({ n: slots(c).reduce((a, b) => a + (b ? b.age : 0), 0), max: c.g ? 12 : 9, label: 'years if it melts' }),
    hooks: {
      onShelve(c) {
        const all = slots(c).filter(Boolean);
        if (c.h.free() >= 0 || all.length < 2) return;
        const top = all.reduce((a, b) => (b.stall > a.stall ? b : a)), most = Math.max(...all.map(b => b.age));
        const age = Math.max(most, Math.min(c.g ? 12 : 9, all.reduce((a, b) => a + b.age, 0)));
        slots(c).forEach((b, i) => { if (b) c.h.lose(i); });
        const i = c.h.shelve({ ware: top.ware, ringN: Math.max(...all.map(b => b.ringN)), stall: top.stall, age });
        if (slots(c)[i] && all.some(b => b.sea)) slots(c)[i].sea = true;        // sea glass (a pact) stays sea glass
        c.h.fire('melted: ' + plural(age, 'year'));
      },
    },
  },
  {
    id: 'lees.vinegar', backer: 'lees', name: 'Vinegar', rarity: 1, opens: 'shelf',
    text: 'Bottles keep doubling up to five years, but ten seconds later they are vinegar and worth nothing.',
    gild: 'Up to seven years.',
    init: { k: {} },
    counter: c => { const l = Object.values(c.me.k); return l.length ? { n: Math.ceil((10000 - Math.max(...l)) / 1000), max: 10, label: 'seconds to vinegar' } : null; },
    hooks: {
      shelfCap(c, e) { e.cap = Math.max(e.cap, c.g ? 7 : 5); },
      onTick(c, e) {
        if (!slots(c).length) return;
        const cap = c.h.cap();
        for (let i = 0; i < slots(c).length; i++) {
          const b = slots(c)[i];
          if (!b || b.age < (b.sea ? Math.max(cap, 8) : cap)) { delete c.me.k[i]; continue; }
          const was = c.me.k[i] || 0; c.me.k[i] = was + e.ms;
          if (was < 7000 && was + e.ms >= 7000) c.h.fire('turning');
          if (was + e.ms >= 10000) { delete c.me.k[i]; c.h.lose(i); c.h.fire('vinegar'); }
        }
      },
      onShelve(c, e) { delete c.me.k[e.slot]; },
      onShelfSell(c, e) { delete c.me.k[e.slot]; },
    },
  },
  {
    id: 'lees.winter_stock', backer: 'lees', name: 'Winter Stock', rarity: 1, opens: 'shelf',
    text: 'Bottles still on the shelf when you pay the Moon come back three years older, up to ten, at today\'s prices.',
    gild: 'Five years older, up to twelve.',
    counter: c => ({ n: slots(c).filter(Boolean).length, max: c.h.places(), label: 'left for the winter' }),
    hooks: {
      onLegEnd(c, e) {
        if (!e.paid) return;
        const now = c.h.stall(); let n = 0;
        for (const b of slots(c)) if (b) { b.stall = Math.max(b.stall, now); n++; }
        if (!n) return;
        c.h.age(c.g ? 5 : 3, (c.g ? 12 : 10) - c.h.cap());
        c.h.fire(plural(n, 'bottle') + ' wintered');
      },
    },
  },
  {
    id: 'lees.bottomless', backer: 'lees', name: 'Bottomless', rarity: 2, opens: 'shelf',
    text: 'Selling a bottle only costs it a year: it stays on the shelf until it has none left.',
    gild: 'Every other sale costs it nothing.',
    init: { n: 0 },
    counter: c => ({ n: slots(c).reduce((a, b) => a + (b ? b.age : 0), 0), label: 'years left to sell' }),
    hooks: {
      onShelfSell(c, e) {
        const b = e.bottle; if (b.age < 1) return;
        c.me.n = (c.me.n + 1) % 2;
        const age = c.g && c.me.n === 0 ? b.age : b.age - 1;
        slots(c)[e.slot] = { ...b, age, ms: 0 };
        c.h.fire(age === b.age ? 'on the house' : plural(age, 'year') + ' left');
      },
    },
  },
];
