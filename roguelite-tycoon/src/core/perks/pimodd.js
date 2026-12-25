// PIM AND ODD, twin barkers. Way to get rich: quick, light pours in rhythm until the whole beach is queueing.
// Pim flatters (honest, many, together). Odd insults (elbows, bad manners). The crowd is the money.
const thumb = e => e.src === 'thumb';
const good = e => e.verdict === 'honest' || e.verdict === 'true';
const BEAT = 2000, NEAR = 140;            // the handbell, and how close to it counts
const beat = c => (c.g ? BEAT / 2 : BEAT);
const onBell = (c, e) => { const x = (e.at != null ? e.at : c.s.t) % beat(c); return Math.min(x, beat(c) - x) <= NEAR; };
const marching = c => c.me.until > c.s.t;
const elbow = (c, e) => (thumb(e) && e.tap ? Math.max(0, Math.min(Math.floor(c.s.crowd / 10), c.s.rings - e.ringN)) : 0);

export default [
  {
    id: 'pimodd.any_measure', backer: 'pimodd', name: 'Any Measure Is Honest', rarity: 0,
    text: 'A quick tap always counts as an honest pour, whatever the gold line asks.',
    gild: 'The tap also pays for the ring they asked for.',
    hooks: {
      judgeRelease(c, e) {
        if (!e.tap || e.free || e.verdict === 'true') return;
        e.verdict = 'honest'; e.over = 0;
        if (c.g && e.line) e.ring = Math.max(e.ring, e.line);
      },
      afterSale(c, e) { if (thumb(e) && e.tap && e.verdict === 'honest' && e.line !== 1) c.h.fire('honest enough'); },
    },
  },
  {
    id: 'pimodd.word_gets_round', backer: 'pimodd', name: 'Word Gets Round', rarity: 0,
    text: 'An honest pour brings as many people as the ring they asked for.',
    gild: 'It brings as many people as that ring is worth.',
    hooks: {
      crowdGain(c, e) { if (e.sale && e.sale.line) e.n += (c.g ? Math.max(e.sale.line, Math.round(c.h.ringValue(e.sale.line))) : e.sale.line) - 1; },
      afterSale(c, e) { if (thumb(e) && good(e) && e.line > 1) c.h.fire('+' + e.crowdDelta + ' people'); },
    },
  },
  {
    id: 'pimodd.pay_it_forward', backer: 'pimodd', name: 'Pay It Forward', rarity: 0,
    text: 'Each customer also pays for the pour before theirs, unless both stopped at the same ring.',
    gild: 'They pay for the last three pours.',
    init: { last: [] },
    counter: c => (c.me.last.length ? { n: c.me.last[0], label: 'ring owed' } : null),
    hooks: {
      saleAdd(c, e) {
        const l = c.me.last;
        if (!thumb(e) || !l.length || l[0] === e.ringN) return;
        for (const n of l.slice(0, c.g ? 3 : 1)) e.ring += c.h.ringValue(n);
      },
      afterSale(c, e) {
        if (!thumb(e)) return;
        if (c.me.last.length && c.me.last[0] !== e.ringN) c.h.fire('and the last one');
        c.me.last = [e.ringN, ...c.me.last].slice(0, 3);
      },
      onCrack(c, e) { if (!e.fell) c.me.last = []; },
    },
  },
  {
    id: 'pimodd.on_the_bell', backer: 'pimodd', name: 'On the Bell', rarity: 0,
    text: 'A handbell rings every two seconds: let go as it rings and the sale pays x5.',
    gild: 'It rings every second.',
    counter: c => ({ n: Math.ceil((beat(c) - (c.s.t % beat(c))) / 100) / 10, max: beat(c) / 1000, label: 'to the bell' }),
    hooks: {
      onTick(c) { if (c.s.t % beat(c) === 0) c.h.emit('bell', { every: beat(c) }); },
      saleMult(c, e) { if (thumb(e) && onBell(c, e)) e.mult(5, 'On the Bell'); },
      afterSale(c, e) { if (thumb(e) && onBell(c, e)) c.h.fire('ding', 5); },
    },
  },
  {
    id: 'pimodd.elbows', backer: 'pimodd', name: 'Elbows', rarity: 1,
    text: 'For every ten people in the crowd a quick tap pays one ring higher, up to the brim, and shoves one person out.',
    gild: 'Nobody is shoved out any more.',
    counter: c => ({ n: Math.min(c.s.rings - 1, Math.floor(c.s.crowd / 10)), max: c.s.rings - 1, label: 'rings a tap' }),
    hooks: {
      saleRings(c, e) { const n = elbow(c, e); if (n) { e.data.elbow = n; e.ringN += n; } },
      afterSale(c, e) {
        if (!thumb(e) || !e.data.elbow) return;
        c.h.fire('+' + e.data.elbow + ' rings');
        if (!c.g) c.h.crowd(-1);
      },
    },
  },
  {
    id: 'pimodd.one_breath', backer: 'pimodd', name: 'One Breath', rarity: 1,
    text: 'Slide your thumb sideways to serve without letting go: each honest customer in the same breath adds x1, up to x8.',
    gild: 'Up to x20.',
    init: { n: 0, slide: false },
    counter: c => ({ n: 1 + c.me.n, max: c.g ? 20 : 8, label: 'in one breath' }),
    hooks: {
      onPress(c) { if (!c.me.slide) c.me.n = 0; },
      onGesture(c, e) {
        const p = c.s.pour, brack = c.h.has('brack.second_neck') || c.h.has('pact.heads_or_thunder');
        if (e.kind !== 'side' || !p || e.t - p.t0 < 120 || p.free) return;     // a twitch is not a slide
        if (brack && e.ring >= c.s.rings) return;                             // at the brim that slide is his
        c.me.slide = true; c.h.serve(e.t); c.me.slide = false;
      },
      saleMult(c, e) { if (thumb(e) && c.me.n) e.mult(1 + c.me.n, 'One Breath'); },
      afterSale(c, e) {
        if (!thumb(e)) return;
        if (c.me.n) c.h.fire('still holding', 1 + c.me.n);
        c.me.n = c.me.slide && good(e) ? Math.min((c.g ? 20 : 8) - 1, c.me.n + 1) : 0;
      },
      onCrack(c, e) { if (!e.fell) c.me.n = 0; },
    },
  },
  {
    id: 'pimodd.bad_manners', backer: 'pimodd', name: 'Bad Manners', rarity: 1,
    text: 'They come to be insulted: a greedy pour brings five people, and an honest one sends five home.',
    gild: 'It brings three for every ring past the line, and never fewer than five.',
    hooks: {
      crowdGain(c, e) { if (e.sale) e.n = 0; },
      crowdLoss(c, e) { if (e.sale && e.why === 'greedy') e.n = 0; },
      afterSale(c, e) {
        if (!thumb(e)) return;
        if (e.verdict === 'greedy') { c.h.crowd(c.g ? Math.max(5, 3 * e.over) : 5); c.h.fire('how dare you'); }
        else if (good(e)) { c.h.crowd(-5); c.h.fire('how polite'); }
      },
    },
  },
  {
    id: 'pimodd.the_parade', backer: 'pimodd', name: 'The Parade', rarity: 2,
    text: 'With 40 in the crowd you may call a parade: for ten seconds every pour pays three brims, then everyone goes home.',
    gild: 'Each parade in the same stretch pays one ring higher than the last.',
    init: { until: 0, n: 0 },
    counter: c => (marching(c) ? { n: Math.ceil((c.me.until - c.s.t) / 1000), max: 10, label: 'seconds of parade' } : { n: Math.min(40, c.s.crowd), max: 40, label: 'for a parade' }),
    button: c => ({ label: marching(c) ? 'Marching' : 'March!', ready: c.s.phase === 'stall' && !marching(c) && c.s.crowd >= 40 }),
    hooks: {
      onAct(c) { c.me.n++; c.me.until = c.s.t + 10000; c.h.after(10000, {}); c.h.fire('here they come'); },
      saleRings(c, e) { if (thumb(e) && marching(c)) { e.data.parade = true; e.ringN = Math.max(e.ringN, c.s.rings + (c.g ? c.me.n - 1 : 0)); } },
      saleMult(c, e) { if (e.data.parade) e.mult(3, 'The Parade'); },
      afterSale(c, e) { if (e.data.parade) c.h.fire('brass band', 3); },
      onTimer(c) { c.me.until = 0; c.h.crowd(1 - c.s.crowd); c.h.fire('all gone home'); },
      onLegEnd(c) { if (marching(c)) c.h.crowd(1 - c.s.crowd); c.me.until = 0; c.me.n = 0; },
    },
  },
];
