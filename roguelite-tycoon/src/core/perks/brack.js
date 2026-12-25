// BRACK, the storm-catcher. Way to get rich: a few terrifying, enormous pours.
// This is the example file. Each perk: one plain sentence, one rule, small hooks, `h.fire` when it happens.

// What is left of a crowd after `n` rings past the brim, when 1/part of it leaves for each.
const leftAfter = (crowd, n, part) => {
  for (let i = 0; i < n; i++) crowd -= Math.max(1, Math.ceil(crowd / part));
  return Math.max(1, crowd);
};
const pastBrim = (c, e) => Math.max(0, e.ringN - c.s.rings);

export default [
  {
    id: 'brack.no_stopper', backer: 'brack', name: 'No Stopper', rarity: 0,
    text: 'The brim no longer cracks the glass: it keeps doubling, a third of the crowd leaves for every ring past it, and it bursts when you are alone.',
    gild: 'Only a quarter of the crowd leaves for every ring past the brim.',
    hooks: {
      crackAt(c, e) {
        // Count the rings until only you are left. The burst is as visible as any crack.
        const part = c.g ? 4 : 3;
        let n = 0, crowd = c.s.crowd;
        while (crowd > 1 && n < 40) { crowd -= Math.max(1, Math.ceil(crowd / part)); n++; }
        e.at = Math.max(e.at, e.rings + n + 0.6);
      },
      saleAdd(c, e) {
        if (e.src !== 'thumb') return;
        const n = pastBrim(c, e);
        if (n > 0) e.crowd = leftAfter(e.crowd, n, c.g ? 4 : 3);   // they leave before they pay
      },
      crowdLoss(c, e) {
        if (!e.sale || e.sale.src !== 'thumb') return;
        const n = pastBrim(c, e.sale);
        if (n > 0) e.n = Math.max(e.n, c.s.crowd - leftAfter(c.s.crowd, n, c.g ? 4 : 3));
      },
      afterSale(c, e) { if (e.src === 'thumb' && pastBrim(c, e) > 0) c.h.fire(pastBrim(c, e) + ' past the brim'); },
    },
  },
  {
    id: 'brack.forked', backer: 'brack', name: 'Forked', rarity: 1, opens: 'shelf',
    text: 'Let go at the brim and lightning also sells every bottle on your shelf, each paid three times.',
    gild: 'The struck bottles stay on the shelf and start again from young.',
    hooks: {
      afterSale(c, e) {
        if (e.src !== 'thumb' || e.ringN < c.s.rings) return;
        const slots = c.s.shelf.slots.map((b, i) => (b ? { i, b: { ...b } } : null)).filter(Boolean);
        for (const { i, b } of slots) {
          c.h.sellShelf(i, { x: 3, label: 'Forked' });
          if (c.g) c.h.shelve({ ware: b.ware, ringN: b.ringN, stall: b.stall });
        }
        if (slots.length) c.h.fire('struck ' + slots.length);
      },
    },
  },
  {
    id: 'brack.second_neck', backer: 'brack', name: 'Second Neck', rarity: 1,
    text: 'At the brim, slide your thumb sideways to start a second fill: the brim is then paid once for every ring in it.',
    gild: 'You can slide again at the second brim for a third fill.',
    init: { fills: 0, rings: 0 },
    counter: c => (c.me.fills ? { n: c.me.fills, max: c.g ? 2 : 1, label: 'necks' } : null),
    hooks: {
      onPress(c) { c.me.fills = 0; c.me.rings = 0; },
      onGesture(c, e) {
        if (e.kind !== 'side' || e.ring < c.s.rings || c.me.fills >= (c.g ? 2 : 1)) return;
        if (c.me.fills) c.me.rings += c.s.rings;
        c.me.fills++;
        c.s.pour.t0 = c.s.t;             // the overflow runs into a fresh neck
        c.s.pour.lastRing = 0; c.s.pour.told = false;
        c.s.pour.free = true;            // the measure was already met: nobody leaves over the second fill
        c.h.fire('second neck');
      },
      saleRings(c, e) { if (e.src === 'thumb' && c.me.fills) { e.data.neck = e.ringN; e.ringN = c.s.rings; } },
      saleMult(c, e) { if (e.src === 'thumb' && c.me.fills) e.mult(c.me.rings + Math.min(e.data.neck, c.s.rings), 'Second Neck'); },
      afterSale(c, e) { if (e.src === 'thumb') { c.me.fills = 0; c.me.rings = 0; } },
      onCrack(c) { c.me.fills = 0; c.me.rings = 0; },
    },
  },
  {
    id: 'brack.loaded_weather', backer: 'brack', name: 'Loaded Weather', rarity: 0,
    text: 'Every honest pour loads the next greedy one with x1 more, up to x10.',
    gild: 'Up to x25, and a dead-centre pour loads two.',
    init: { n: 0 },
    counter: c => ({ n: c.me.n, max: c.g ? 25 : 10, label: 'loaded' }),
    hooks: {
      saleMult(c, e) { if (e.src === 'thumb' && e.verdict === 'greedy' && c.me.n > 0) e.mult(1 + c.me.n, 'Loaded Weather'); },
      afterSale(c, e) {
        if (e.src !== 'thumb') return;
        if (e.verdict === 'greedy') { if (c.me.n) c.h.fire('discharged', 1 + c.me.n); c.me.n = 0; }
        else if (e.verdict === 'honest' || e.verdict === 'true') c.me.n = Math.min(c.g ? 25 : 10, c.me.n + (c.g && e.verdict === 'true' ? 2 : 1));
      },
    },
  },
  {
    id: 'brack.last_gasp', backer: 'brack', name: 'Last Gasp', rarity: 0,
    text: 'Let go in the last tenth of a second before the glass would break and the sale pays x4.',
    gild: 'It pays x9.',
    hooks: {
      saleMult(c, e) { if (e.src === 'thumb' && e.msToCrack != null && e.msToCrack <= 110) e.mult(c.g ? 9 : 4, 'Last Gasp'); },
      afterSale(c, e) { if (e.src === 'thumb' && e.msToCrack != null && e.msToCrack <= 110) c.h.fire('last gasp', c.g ? 9 : 4); },
    },
  },
  {
    id: 'brack.thunder_follows', backer: 'brack', name: 'Thunder Follows', rarity: 0,
    text: 'After a brim sale the next two customers pay the brim price for whatever you pour them.',
    gild: 'The next four.',
    init: { n: 0 },
    counter: c => ({ n: c.me.n, max: c.g ? 4 : 2, label: 'still ringing' }),
    hooks: {
      saleRings(c, e) { if (e.src === 'thumb' && c.me.n > 0 && e.ringN < c.s.rings) { e.data.echoed = true; e.ringN = c.s.rings; } },
      afterSale(c, e) {
        if (e.src !== 'thumb') return;
        if (e.data.echoed) { c.me.n--; c.h.fire('brim price'); }
        else if (e.ringN >= c.s.rings) c.me.n = c.g ? 4 : 2;
        else if (c.me.n > 0) c.me.n--;
      },
      onCrack(c) { c.me.n = 0; },
    },
  },
  {
    id: 'brack.half_full', backer: 'brack', name: 'Half Full', rarity: 1,
    text: 'Every bottle arrives already filled to the third ring, so small orders are now your problem.',
    gild: 'Nobody asks for less than three rings any more.',
    needs: s => s.rings >= 5,
    hooks: {
      ringRate(c, e) { e.start = Math.max(e.start, 3); },
      lineFor(c, e) { if (c.g && e.line && e.line < 3) e.line = 3 + (e.seq % 3); },
    },
  },
  {
    id: 'brack.storm_sits', backer: 'brack', name: 'The Storm Sits Down', rarity: 2,
    text: 'Three brims in a row and the storm sits on your stall: for eight seconds nothing cracks, nobody leaves and all pours pay the brim.',
    gild: 'It stays for fourteen seconds.',
    init: { n: 0, until: 0 },
    counter: c => (c.me.until > c.s.t ? { n: Math.ceil((c.me.until - c.s.t) / 1000), label: 'seconds of storm' } : { n: c.me.n, max: 3, label: 'brims' }),
    hooks: {
      crackAt(c, e) { if (c.me.until > c.s.t) e.at = Math.max(e.at, e.rings + 30); },
      saleRings(c, e) { if (e.src === 'thumb' && c.me.until > c.s.t) { e.data.storm = true; e.ringN = c.s.rings; } },
      crowdLoss(c, e) { if (c.me.until > c.s.t && e.sale) e.n = 0; },
      afterSale(c, e) {
        if (e.src !== 'thumb' || e.data.storm) return;
        c.me.n = e.ringN >= c.s.rings ? c.me.n + 1 : 0;
        if (c.me.n >= 3) { c.me.n = 0; c.me.until = c.s.t + (c.g ? 14000 : 8000); c.h.fire('the storm sits down'); }
      },
      onCrack(c) { c.me.n = 0; },
      onLegEnd(c) { c.me.until = 0; c.me.n = 0; },
    },
  },
];
