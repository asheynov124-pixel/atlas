// A sensible player: checks in often, taps what has no crew, buys the best payback, sells up when investors would at least double.
const C = require('./core.js'), days = +process.argv[2] || 7, wake = 16; if (process.argv[3]) C.WORLDS[3].open = +process.argv[3]; if (process.argv[4]) C.WORLDS[3].div = +process.argv[4]; const S = C.fresh(0), log = [], seen = {}; const note = (k, t) => { if (!seen[k]) { seen[k] = 1; log.push(C.clock(t).padStart(9) + '  ' + k) } };
let t = 0; while (t < days * 86400) {
  const awake = (t / 3600) % 24 < wake, idle = t > 7200 && (t % 3600) > 600; const d = !awake ? 1800 : idle ? 300 : t < 600 ? .5 : 5; t += d; C.advance(S, t * 1000); if (!awake || idle) continue;
  if (S.boost <= S.now && t > 1800) C.boost(S);
  for (let wi = 0; wi < C.FEST; wi++) { const s = S.worlds[wi], w = C.WORLDS[wi]; if (!s.open) { if (C.openWorld(S, wi)) note('OPEN ' + w.name, t); continue }
    s.own.forEach((o, i) => C.start(S, wi, i)); w.biz.forEach((b, i) => { if (C.hire(S, wi, i)) note(w.name + ' crew ' + b.who, t) }); for (const u of w.ups) if (!s.up[u.id] && (u.kind === 'cash' ? u.cost < s.cash * .7 : u.cost < s.inv * .05)) { C.upgrade(S, wi, u.id); note(w.name + ' first upgrade', t) }
    for (let k = 0; k < 40; k++) { const q = C.stats(S, wi).list; let best = -1, bv = 1/0; w.biz.forEach((b, i) => { const c = C.costOf(b, s.own[i], 1); if (c > s.cash) return; const nx = C.nextStep(s.own[i]), r = s.own[i] ? q[i].rate / s.own[i] * (nx && nx.n - s.own[i] < 10 ? 3 : 1) : b.rev / b.time * 50; if (c / r < bv) { bv = c / r; best = i } }); if (best < 0) break; S.buy = '1'; const f = !s.own[best]; C.buy(S, wi, best); if (f) note(w.name + ' business ' + w.biz[best].name, t) }
    if (C.waiting(S, wi) > Math.max(100, s.inv * 1.5)) { const n = C.reset(S, wi); note(w.name + ' sell-up ' + s.resets + ' (+' + C.say(n) + ' investors)', t) } }
  C.erupt(S); C.claim(S);
}
console.log(log.join('\n')); S.worlds.slice(0, C.FEST).forEach((s, i) => console.log(C.WORLDS[i].name, 'life', C.say(s.life), 'inv', C.say(s.inv), 'min own', C.minOwn(s))); console.log('pearls', S.gold);
