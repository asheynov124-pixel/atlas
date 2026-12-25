// Plays many nights very fast.  node tools/sim.mjs [--n 200] [--bots average,expert] [--tide 0] [--vessel errand] [--seed a] [--perks] [--policy honest|brim|mix] [--jobs 4] [--hold] [--noperks]
// --give a,b starts every run with those perks (with --noperks: only those).
// --hold never pays early (shows the natural money curve). --noperks skips every draft.
// A bot is TIMING (how well the thumb lets go) x CHOICE (what it buys, picks, and where it walks).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { newRun, step, act, drainEvents, fmt, WARES, LEGS, PERK_BY_ID, TUNE } from '../src/core/index.js';
import * as E from '../src/core/engine.js';
import { run as hook, ctxOf } from '../src/core/sys.js';
import { BOSS_BY_ID } from '../src/core/bosses.js';

export const TIMING = {
  clumsy:  { sd: 120, react: 420, tap: 700 },
  human:   { sd: 62,  react: 240, tap: 520 },
  sharp:   { sd: 34,  react: 150, tap: 360 },
  perfect: { sd: 6,   react: 60,  tap: 200 },
};
export const BOTS = {
  random:   { timing: 'clumsy', choice: 'random' },
  greedy:   { timing: 'human',  choice: 'greedy' },
  novice:   { timing: 'clumsy', choice: 'sensible' },
  average:  { timing: 'human',  choice: 'sensible' },
  thumb:    { timing: 'sharp',  choice: 'sensible' },   // good hands, ordinary head
  head:     { timing: 'human',  choice: 'expert' },     // ordinary hands, good head
  expert:   { timing: 'sharp',  choice: 'expert' },
};
// Rough worth of perks for the expert's drafting. Unlisted perks count 5. Update from the --perks table.
const LIKES = { 'brack.no_stopper': 9, 'brack.thunder_follows': 8, 'brack.loaded_weather': 7, 'brack.last_gasp': 6, 'brack.storm_sits': 8, 'house.polish': 5, 'house.guests': 4, 'house.pearls': 3 };

// ---- bot's own dice, apart from the run's
function dice(seed) { let a = 0; for (const ch of String(seed)) a = Math.imul(a ^ ch.charCodeAt(0), 2654435761) >>> 0; const r = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  r.gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185307 * r()); r.pick = l => l[Math.floor(r() * l.length)]; return r; }

const rateNow = s => { const l = s.recent.filter(r => r[0] >= s.t / 1000 - 6); return l.reduce((a, r) => a + r[1], 0) / Math.max(1, Math.min(6, s.t / 1000)); };

// What letting go at time t would be worth, counting what it does to the crowd.
function worthAt(s, p, t, perHead) {
  const j = E.judge(s, p, t);
  if (j.verdict === 'cracked') return -s.crowd * TUNE.crackShare * perHead;
  const o = { src: 'thumb', ware: p.ware, ringN: j.ring, verdict: j.verdict, over: j.over, line: j.line, tap: j.tap, msToCrack: p.crackT - t };
  const q = E.quote(s, o); let d;
  if (j.verdict === 'honest' || j.verdict === 'true') d = hook(s, 'crowdGain', { n: j.line == null ? TUNE.gainDare : j.verdict === 'true' ? TUNE.gainTrue : TUNE.gainHonest, sale: q }).n;
  else d = -hook(s, 'crowdLoss', { n: j.verdict === 'greedy' ? Math.max(j.over, Math.ceil(s.crowd * (1 - Math.pow(1 - TUNE.lossPerRing, j.over)))) : 0, over: j.over, sale: q }).n * (j.verdict === 'greedy' && q.ringN <= s.rings ? 1.25 - TUNE.comeBack : 1);
  return q.total + d * perHead;
}
function aim(s, bot, r) {
  const p = s.pour, sd = bot.t.sd, left = E.timeLeft(s), line = s.cust.hidden ? null : s.cust.line;
  const mid = (a, b) => (E.timeTo(s, p, a) + E.timeTo(s, p, b)) / 2;
  const brim = () => Math.min(mid(s.rings, Math.min(p.crackAt, s.rings + 1)), p.crackT - 60);
  const onLine = () => E.timeTo(s, p, Math.max(p.start + 0.05, line));
  if (bot.choice === 'random') return p.t0 + r() * Math.min(2600, (p.crackT - p.t0) * 1.02);
  const pol = bot.policy;
  if (pol === 'brim') return brim();
  if (line == null) return s.cust.hidden && pol !== 'brim' ? (r() < 0.5 ? brim() : E.timeTo(s, p, 3)) : brim();
  if (pol === 'honest') return onLine();
  if (typeof pol === 'string' && pol.startsWith('spike')) {   // spike4: honest, but every 4th order of three rings or less is pushed to the brim. spike4b: only in the last 12 s
    const k = parseInt(pol.slice(5)); if (line <= 3 && (!pol.endsWith('b') || left < 12000) && ++bot.n % k === 0) return brim(); return onLine();
  }
  if (bot.choice === 'greedy') return r() < 0.6 ? brim() : onLine();
  if (bot.choice === 'sensible') {            // cash in when the bell is near or the order is nearly a brim anyway
    if (left < 12000 && s.crowd > 5) return brim();
    return onLine();
  }
  // expert: weigh every moment, blurred by its own hands
  const rate = rateNow(s), perHead = rate * Math.min(140, left / 1000 * 2 + 50) / Math.max(1, s.crowd);
  const end = Math.min(p.crackT + 40, p.t0 + 7000); let best = p.t0 + 100, bv = -Infinity;
  const over = bot.t.react + TUNE.slideMs, cache = new Map();
  const w = t => { const k = Math.round((t - p.t0) / 20); if (!cache.has(k)) cache.set(k, worthAt(s, p, p.t0 + Math.max(1, k * 20), perHead)); return cache.get(k); };
  for (let t = p.t0 + 80; t < end; t += 40) {
    const v = (w(t) * 2 + w(t - sd) * 1.5 + w(t + sd) * 1.5 + w(t - 2 * sd) * 0.35 + w(t + 2 * sd) * 0.35) / 5.7;
    const per = v / (t - p.t0 + over);
    if (per > bv) { bv = per; best = t; }
  }
  return best;
}

function shopping(s, bot, r) {      // returns an action or null
  const left = E.timeLeft(s) / 1000, due = E.tollDue(s), n = WARES.length, rate = rateNow(s);
  const opts = [];
  for (let i = 0; i < n; i++) {
    if (!E.canSee(s, i)) break;
    const w = s.wares[i];
    if (w.n && !w.hand && E.hireCost(s, i) <= s.money) opts.push({ a: { type: 'hire', ware: i }, cost: E.hireCost(s, i), gain: E.handStall(s, i) * (E.ringValue(s, s.copy ? s.copy.ring : 1)) * s.crowd / (WARES[i].cycle / 1000) });
    const perSec = rate / Math.max(1e-9, E.stallWorth(s));
    const add = (k, label) => { const cost = E.rawCost(s, i, k); if (cost > s.money) return; const m = E.nextMilestone(w.n), x = w.n + k >= m ? 2 : 1; opts.push({ a: { type: 'buy', ware: i, n: label }, cost, gain: (WARES[i].value * (w.n + k) * w.x * x - E.worthOf(s, i)) * perSec }); };
    add(1, 1); add(10, 10); add(E.nextMilestone(w.n) - w.n, 'next');
  }
  if (!opts.length) return null;
  if (bot.choice === 'random') return r() < 0.5 ? r.pick(opts).a : null;
  if (bot.choice === 'greedy') return r.pick(opts).a;          // always spends, never saves
  opts.sort((a, b) => b.gain / b.cost - a.gain / a.cost);
  // prefer big bites: a thumb is slow
  const top = opts[0].gain / opts[0].cost;
  const good = opts.filter(o => o.gain / o.cost > top * 0.6).sort((a, b) => b.cost - a.cost);
  const care = bot.choice === 'expert' ? 0.85 : 0.6;
  for (const o of good) {
    const pay = o.cost / Math.max(1e-9, o.gain);
    const after = s.money - o.cost + (rate + o.gain * 0.8) * left * care;
    if (after >= due && (pay < left * 0.9 || left > 25 || o.cost < (s.money - due))) { if (o.gain > rate * 0.01 || o.cost < s.money * 0.3) return o.a; }
    else if (pay < left * 0.3) return o.a;
  }
  return null;
}

function flow(s, bot, r, opt) {
  const smart = bot.choice === 'expert', pickBy = f => { const b = s.draft.cards.map((c, i) => [f(c), i]).sort((x, y) => y[0] - x[0])[0]; return b[1]; };
  if (s.phase === 'tollResult') bot.crowds.push(s.crowd * 2);
  if (s.phase === 'tollResult') return act(s, { type: 'next' });
  if (s.phase === 'draft') {
    bot.think += 11;
    if (opt.noPerks) return act(s, { type: 'skipDraft' });
    if (bot.choice === 'random' || bot.choice === 'greedy') return act(s, { type: 'pickPerk', i: Math.floor(r() * s.draft.cards.length) });
    if (smart && s.pearls >= TUNE.gildCost + 2 && s.perks.some(p => !p.gilded)) act(s, { type: 'gild', id: s.perks.filter(p => !p.gilded).sort((a, b) => (LIKES[b.id] || 5) - (LIKES[a.id] || 5))[0].id });
    const like = c => (LIKES[c] || 5) + (smart ? 0 : r() * 6) + (PERK_BY_ID[c] && s.perks.some(p => PERK_BY_ID[p.id].backer === PERK_BY_ID[c].backer) ? 1.5 : 0);
    return act(s, { type: 'pickPerk', i: pickBy(like) });
  }
  if (s.phase === 'lane') {
    bot.think += 7;
    const ids = E.laneChoices(s), nodes = ids.map(id => s.lane.rows.flat().find(n => n.id === id));
    const v = { table: 9, rivals: 8, gilder: s.pearls >= 3 ? 7 : 2, pool: s.lamps < s.lampsMax ? 10 : 6, crooked: 3, weather: 5, gamble: 6, pawn: 2, swap: 3, crisis: 4, lost: 10, black: s.pearls >= 2 ? 7 : 2 };
    const n = bot.choice === 'random' || bot.choice === 'greedy' ? r.pick(nodes) : nodes.sort((a, b) => v[b.kind] - v[a.kind])[0];
    return act(s, { type: 'chooseStop', node: n.id });
  }
  if (s.phase === 'stop') {
    bot.think += 8;
    const o = s.stop.options.filter(x => x.can !== false);
    if (bot.choice === 'random' || bot.choice === 'greedy') return act(s, { type: 'stopChoice', id: r.pick(o).id });
    const want = { pawn: 'no', swap: 'no', gamble: 'safe', crisis: 'crowd', black: s.pearls >= 3 ? 'crate' : 'hand', pool: s.lamps < s.lampsMax ? 'lamp' : 'gild' }[s.stop.kind];
    return act(s, { type: 'stopChoice', id: (o.find(x => x.id === want) || o[0]).id });
  }
}

export function play(seed, spec, opt = {}) {
  const bot = { ...spec, t: TIMING[spec.timing], think: 0, n: 0, crowds: [], policy: opt.policy }, r = dice(seed + spec.timing + spec.choice);
  const s = newRun({ seed, tide: opt.tide || 0, vessel: opt.vessel || 'errand' });
  step(s, 1500); act(s, { type: 'coin' });
  for (const id of opt.give || []) E.addPerk(s, id);
  const at60 = [0]; let guard = 0, lastShop = 0;
  while (s.phase !== 'over' && guard++ < 60000) {
    if (s.phase !== 'stall') { flow(s, bot, r, opt); s.ev.length = 0; continue; }
    if (s.t < 60000) at60[0] = s.earned;
    if (opt.trace && s.leg.i === 0) console.log((s.t / 1000).toFixed(1), Math.round(s.money), 'crowd', s.crowd, s.sum && s.sum.verdict, s.sum && 'r' + s.sum.ringN + ' x' + s.sum.stall + ' = ' + s.sum.total, s.wares.map(w => w.n + (w.hand ? 'h' : '')).slice(0, 3).join(' '));
    const left = E.timeLeft(s), due = E.tollDue(s);
    if (s.money >= due && !opt.hold) {
      const eager = bot.choice === 'expert' ? 16000 : bot.choice === 'sensible' ? 22000 : bot.choice === 'random' ? (r() < 0.1 ? 1e9 : 0) : 1e9;
      if (left < eager || s.money > due * (bot.choice === 'expert' ? 60 : 60)) { act(s, { type: 'payToll' }); continue; }
    }
    if (bot.choice === 'expert' && left < 1500 && !s.leg.mercy && s.pearls >= 3 && s.money < due && s.money + rateNow(s) * 15 > due) act(s, { type: 'mercy' });
    if (s.boss && bot.choice !== 'random') {
      if (s.boss.id === 'glut') { const i = s.boss.me.ware; if (i > 0 && s.fill === i && !s.boss.me.wanted) act(s, { type: 'fill', ware: i - 1 }); }
      if (s.boss.id === 'opposite' && bot.choice === 'expert' && !s.pour) { /* earns through it */ }
      for (const x of BOSS_BY_ID[s.boss.id].view(ctxOf(s, 'boss.' + s.boss.id)).actions) if (x.cost > 0 && x.can && x.cost < s.money * 0.25) { act(s, { type: 'bossAction', id: x.id }); break; }
    }
    if (!s.boss && !s.fillAuto) { s.fillAuto = true; s.fill = s.wares.reduce((b, w, i) => (w.n ? i : b), 0); }
    // buy between pours, a few taps at a time
    if (s.t - lastShop > (bot.choice === 'random' ? 2500 : 1600)) {
      lastShop = s.t;
      for (let k = 0; k < 3; k++) { const a = shopping(s, bot, r); if (!a || !act(s, a).ok) break; step(s, bot.t.tap); if (s.phase !== 'stall') break; }
      if (s.phase !== 'stall') continue;
    }
    if (s.shelf.open && bot.choice !== 'random') for (let i = 0; i < s.shelf.slots.length; i++) { const b = s.shelf.slots[i]; if (b && (b.age >= E.ageCap(s) || left < 4000)) { step(s, bot.t.tap * 0.6); act(s, { type: 'sellShelf', slot: i }); if (s.phase !== 'stall') break; } }
    if (s.phase !== 'stall') continue;
    step(s, bot.t.react + Math.max(0, s.readyAt - s.t)); if (s.phase !== 'stall') continue;
    if (!act(s, { type: 'press' }).ok) { step(s, 50); continue; }
    const by = bot.choice === 'random' ? r() < 0.15 : s.shelf.open && E.freePlace(s) >= 0 && left > E.agedMs(s) * 2 + 4000;
    const p = s.pour, goal = by && bot.choice !== 'random' ? Math.min((E.timeTo(s, p, s.rings) + p.crackT) / 2, p.crackT - 60) : aim(s, bot, r);
    const t = Math.max(p.t0 + 30, goal + r.gauss() * bot.t.sd);
    while (s.pour === p && s.t < t && s.phase === 'stall') step(s, Math.min(4000, t - s.t));
    if (s.pour === p) act(s, { type: by ? 'shelve' : 'release' });
    s.ev.length = 0;
  }
  return { won: !!(s.over && s.over.won), boss: s.firstBoss || null, leg: s.leg.i, min: (s.t / 1000 + bot.think + s.stats.legTimes.length * 5) / 60, at60: at60[0], moneyAt: s.stats.moneyAt, legT: s.stats.legTimes, missed: s.stats.missed, bySrc: s.stats.bySrc, best: s.best, picks: s.stats.picks, offers: s.stats.offers.flat(), pours: [s.stats.honest, s.stats.true, s.stats.greedy, s.stats.under, s.stats.crack], crowds: bot.crowds, wares: s.wares.map(w => w.n), stuck: s.phase !== 'over' };
}

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map(x => { const [k, ...v] = x.trim().split(' '); return [k, v.length ? v.join(' ') : true]; }));
if (!isMainThread) {
  const { name, from, to, opt, seed } = workerData, out = [];
  for (let i = from; i < to; i++) out.push(play(seed + i, BOTS[name], opt));
  parentPort.postMessage(out);
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const N = +(args.n || 200), names = args.bots ? args.bots.split(',') : Object.keys(BOTS), jobs = +(args.jobs || Math.max(1, cpus().length)), seed = args.seed || 'm';
  const opt = { tide: +(args.tide || 0), vessel: args.vessel || 'errand', policy: args.policy, hold: !!args.hold, noPerks: !!args.noperks, give: args.give ? args.give.split(',') : [] };
  const med = l => { const a = l.slice().sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; };
  const e = x => (x > 0 ? Math.log10(x).toFixed(1) : '-');
  console.log(`n=${N} tide=${opt.tide} vessel=${opt.vessel} policy=${opt.policy || 'own'}   (money as powers of ten, medians)`);
  console.log('tolls   ' + LEGS.map(l => e(l.toll).padStart(5)).join(''));
  const all = [];
  for (const name of names) {
    const per = Math.ceil(N / jobs), ws = [];
    for (let j = 0; j * per < N; j++) ws.push(new Promise((ok, bad) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: { name, from: j * per, to: Math.min(N, (j + 1) * per), opt, seed } }); w.on('message', ok); w.on('error', bad); }));
    const R = (await Promise.all(ws)).flat(); all.push(...R);
    const wins = R.filter(x => x.won).length, src = {}; for (const x of R) { const sum = Object.values(x.bySrc).reduce((a, b) => a + b, 0) || 1; for (const k in x.bySrc) src[k] = (src[k] || 0) + x.bySrc[k] / sum / R.length; }
    const legN = LEGS.map((_, i) => R.filter(x => x.moneyAt.length > i));
    const died = LEGS.map((_, i) => R.filter(x => !x.won && x.leg === i).length);
    const P = [0, 1, 2, 3, 4].map(i => R.reduce((a, x) => a + x.pours[i], 0)), pt = P.reduce((a, b) => a + b, 0);
    console.log(`\n${name.padEnd(8)} win ${(100 * wins / N).toFixed(0)}%  min ${med(R.filter(x => x.won).map(x => x.min)).toFixed(1)}  misses ${(R.reduce((a, x) => a + x.missed, 0) / N).toFixed(1)}  at60s ${fmt(med(R.map(x => x.at60)))}  best e${e(med(R.map(x => x.best)))}  stuck ${R.filter(x => x.stuck).length}`);
    console.log('  held  ' + legN.map((l, i) => e(med(l.map(x => x.moneyAt[i]))).padStart(5)).join(''));
    console.log('  low25 ' + legN.map((l, i) => { const a = l.map(x => x.moneyAt[i]).sort((x, y) => x - y); return e(a[a.length >> 2] || 0).padStart(5); }).join(''));
    console.log('  crowd ' + legN.map((l, i) => String(med(l.map(x => x.crowds[i]))).padStart(5)).join(''));
    console.log('  secs  ' + legN.map((l, i) => (med(l.map(x => x.legT[i])) / 1000).toFixed(0).padStart(5)).join(''));
    console.log('  died  ' + died.map(d => String(d).padStart(5)).join(''));
    console.log('  from  ' + Object.entries(src).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + (100 * v).toFixed(0) + '%').join('  ') + '   pours ' + ['honest', 'true', 'greedy', 'under', 'crack'].map((k, i) => k + ' ' + (100 * P[i] / pt).toFixed(0) + '%').join(' '));
  }
  if (args.perks) {
    const T = {}; for (const x of all) { for (const o of new Set(x.offers)) (T[o] = T[o] || { off: 0, got: 0, won: 0 }).off++; for (const p of x.picks) { (T[p] = T[p] || { off: 0, got: 0, won: 0 }).got++; if (x.won) T[p].won++; } }
    console.log('\nperk                         offered  picked  win when held');
    for (const [k, v] of Object.entries(T).sort((a, b) => b[1].won / (b[1].got || 1) - a[1].won / (a[1].got || 1))) console.log(k.padEnd(28), String(v.off).padStart(7), (100 * v.got / (v.off || 1)).toFixed(0).padStart(6) + '%', (v.got ? (100 * v.won / v.got).toFixed(0) + '%' : '-').padStart(8));
  }
}
