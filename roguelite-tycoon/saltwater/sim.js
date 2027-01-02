// Pacing check. node sim.js <keen|steady|casual> <days> [full]
// keen: 10 minutes every waking hour. steady: 8 minutes, six times a day. casual: 6 minutes, three times a day. Everyone starts with a longer first sitting.
// The player is sensible, not perfect: buys the best payback, spends pearls, listens to stories, visits festivals and sells up when investors would double.
const C = require('./core.js'), T = require('./tales.js'), kind = process.argv[2] || 'steady', days = +process.argv[3] || 10, full = process.argv[4] === 'full';
const [first, times, len] = { keen: [120, [...Array(16).keys()], 10], steady: [45, [0, 2.5, 5, 8, 11, 14], 8], casual: [20, [0, 5, 12], 6] }[kind];
const T0 = C.festAt(1.8e12).from - 2 * 864e5 - 4 * 36e5, S = C.fresh(T0), log = [], news = [], count = {}; S.told = 0; const seen = {}; let got = 0, z = 7; const rnd = () => (z = z * 16807 % 2147483647) / 2147483647; let t = 0, active = 0, visit = 0; // starts on a Tuesday, 8 in the morning
const note = (k, big) => { news.push({ t, active, k }); if (big || full) log.push(`day ${(t / 86400 + 1).toFixed(1).padStart(4)}  ${C.clock(t).padStart(9)}  played ${C.clock(active).padStart(8)}  ${k}`) };
const opensAt = d => { const h = d % 86400 / 3600; return times.findIndex(x => h >= x && h < x + (d < 86400 && x === 0 ? first : len) / 60) >= 0 };
function play(wi) {
  const s = S.worlds[wi], w = C.WORLDS[wi]; if (!s.open) { if (wi < C.FEST && C.openWorld(S, wi)) note('OPEN ' + w.name, 1); return } S.cur = wi;
  for (let k = 0; k < (wi === 0 ? 6 : 1); k++) if (C.tap(S)) note('beach party', !seen.party && (seen.party = 1)); s.own.forEach((_, i) => C.start(S, wi, i));
  if (wi < C.FEST) { C.MARKS.forEach((m, k) => { if (C.markCost(wi, k) < s.cash * .5 && C.build(S, wi, k)) note('LANDMARK ' + C.MARK_NAMES[wi][k], 1) }); s.own.forEach((n, i) => { if (n >= 100 && !s.style[i]) C.setStyle(S, wi, i, w.biz[i].time > 300 ? 'express' : 'lucky') }) }
  if (wi === 1) { const keep = S.flow, r = s.own.map((n, i) => { S.flow = i; return C.stats(S, 1).list[i].rate }), j = r.indexOf(Math.max(...r)); S.flow = keep; C.steer(S, j) } if (wi === 2) C.spin(S, rnd()); w.biz.forEach((b, i) => { if (C.hire(S, wi, i) && !s.resets) note(`hire ${b.who}`) });
  for (const u of w.ups) if (!s.up[u.id] && (u.kind === 'cash' ? u.cost < s.cash * .7 : u.cost < s.inv * .05) && C.upgrade(S, wi, u.id)) if (!s.resets) note(u.name); else if (u.kind !== 'cash') note(u.name);
  for (let k = 0; k < 40; k++) {
    const q = C.stats(S, wi).list; let best = -1, bv = 1 / 0; w.biz.forEach((b, i) => { const c = C.costOf(b, s.own[i], 1); if (c > s.cash) return; const nx = C.nextStep(s.own[i]), r = s.own[i] ? q[i].rate / s.own[i] * (nx && nx.n - s.own[i] < 10 ? 3 : 1) : b.rev / b.time * 50; if (c / r < bv) { bv = c / r; best = i } });
    if (best < 0) break; const o = s.own[best], b = w.biz[best]; S.buy = o && C.costOf(b, o, 100) < s.cash * .1 ? '100' : o && C.costOf(b, o, 10) < s.cash * .15 ? '10' : '1'; const r = C.buy(S, wi, best); if (!r) break; if (!o && !s.resets) note('open ' + b.name); for (const m of r.steps) if (m.n > (count[wi + '.' + best] || 0)) { count[wi + '.' + best] = m.n; note(`${m.n} ${b.name}`) } for (const n of r.all) if (n > (count['all' + wi] || 0)) { count['all' + wi] = n; note(`${n} OF EVERYTHING on ${w.name}`, 1) }
  }
  const n = C.waiting(S, wi); if (n >= 25 && n >= s.inv * (s.resets ? 1.2 : 2) && n > (s.resets ? 0 : 60)) { C.reset(S, wi); note(`sell-up ${s.resets} on ${w.name} (+${C.say(n, 1)}, now ${C.say(s.inv, 1)})`, s.resets < 4 || full) }
}
const fairs = {}; let gold = 0, bottle = 120;
while (t < days * 86400) {
  const on = opensAt(t); let d = 5; if (!on) { d = 30; while (!opensAt(t + d) && t + d < days * 86400) d += 60 } t += d; C.advance(S, T0 + t * 1e3); if (!on) { visit = t; continue } active += d; if (t % 10 && active > 1800) continue;
  if (S.boost - S.now < 16 * 36e5 && active > 300) C.boost(S); C.gift(S); C.freeSkip(S); if (active > bottle) { bottle = active + 110 / (1 + .25 * C.chart(S, 'lure')); C.snatch(S, rnd()) } C.orders(S).forEach((o, i) => { if (o.done) C.fill(S, i) });
  { const n = C.shells(S); if (n >= Math.max(12, got * .3) && S.now - S.heat > 12e5) { got += C.sail(S); note(`VOYAGE ${S.trips} (+${n} shells)`, 1); for (let k = 0; k < 40; k++) { const c = C.CHARTS.filter(c => C.chart(S, c.id) < c.max).sort((a, b) => C.chartCost(S, a.id) - C.chartCost(S, b.id))[0]; if (!c || !C.learn(S, c.id)) break } } }
  for (let wi = 0; wi < C.FEST; wi++) play(wi); if (S.worlds[C.FEST] && S.worlds[C.FEST].open) play(C.FEST); C.erupt(S);
  for (const p of C.prizes(S)) { (fairs[S.fest] = fairs[S.fest] || []).push(((S.now - C.festAt(S.now).from) / 36e5).toFixed(1) + 'h'); if (p.last) note('KEEPSAKE', 1) } for (const g of C.claim(S)) note('goal ' + g.name); for (const x of T.unlock(S)) { note('story ' + x.name); T.finish(S, x.id) }
  for (const id of ['visor', 'blazer', 'sandals']) if (!S.have[id] && S.gold >= C.OUTFITS.find(o => o.id === id).cost && C.wear(S, id)) note('wears ' + id, 1); if (S.have.blazer && S.wear !== 'blazer') C.wear(S, 'blazer'); if (S.have.visor && C.multCost(S) <= S.gold) { C.buyMult(S); note('multiplier ×' + (S.mult + 1), 1) }
}
console.log(`== ${kind}, ${days} days, ${C.clock(active)} played`); console.log(log.join('\n'));
// Dry spells: played time with nothing new.
let last = 0; const dry = []; for (const n of news) { if (n.active - last > (last < 3600 ? 180 : 900)) dry.push(`${C.clock(n.active - last)} of play before "${n.k}" (day ${(n.t / 86400 + 1).toFixed(1)})`); last = n.active } console.log('dry spells:', dry.length ? '\n  ' + dry.slice(0, 14).join('\n  ') : 'none');
const per = Array(days).fill(0); for (const n of news) per[Math.min(days - 1, Math.floor(n.t / 86400))]++; console.log('new things a day:', per.join(' ')); console.log('festival prizes:', Object.values(fairs).map(a => a.length + ' of ' + C.PRIZES.length + ' [' + a.join(' ') + ']').join('  '));
S.worlds.slice(0, C.FEST).forEach((s, i) => console.log(C.WORLDS[i].name.padEnd(12), 'life', C.say(s.life, 1), '| investors', C.say(s.inv, 1), '| sell-ups', s.resets, '| lowest', C.minOwn(s)));
