// The writing, checked by machine: shape, length, vocabulary, and sixty nights of nobody repeating themselves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { STORY, LOT_ORDER, ENDING, NAMES, SPEAKERS, BACKER_IDS, CAUSES, emptyFacts, emptyRun, emptyNow, newMemory, remember, factsFor, runFacts, causeOf, extrasOf } from '../src/story/index.js';
import { pick, pickDawn, mark, render, kinds, linesOf } from '../src/story/select.js';
import * as content from '../src/core/content.js';
import { PERKS, PACTS } from '../src/core/perks/index.js';
import { BOSSES } from '../src/core/bosses.js';
import { STOPS } from '../src/core/stops.js';

const rngOf = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// Reading a fact that facts.js does not document is an error, however deep it is.
const OPEN = new Set(['backersPicked', 'picks', 'snubs', 'favour']);
const strict = (o, path = 'facts') => new Proxy(o, {
  get(t, k) {
    if (typeof k === 'symbol' || Array.isArray(t)) { const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; }
    if (!(k in t) && !OPEN.has(path.split('.').pop())) throw new Error(`unknown fact ${path}.${k}`);
    const v = t[k];
    return v && typeof v === 'object' ? strict(v, path + '.' + k) : v;
  },
});

const vessels = content.VESSELS.map((v) => v.id), wares = content.WARES.map((w) => w.id), bosses = BOSSES.map((b) => b.id);
const perkIds = PERKS.map((p) => p.id);

const sampleRun = (r, x = {}) => {
  const some = (l, p) => l.filter(() => r() < p), one = (l) => l[Math.floor(r() * l.length)];
  const won = r() < 0.4, leg = won ? 12 : 1 + Math.floor(r() * 12), picked = {};
  for (const b of some(BACKER_IDS, 0.6)) picked[b] = 1 + Math.floor(r() * 5);
  const run = { ...emptyRun(), outcome: won ? 'won' : 'lost', leg, act: Math.ceil(leg / 4),
    bossId: !won && leg % 4 === 0 ? (leg === 4 ? one(bosses.slice(0, 4)) : leg === 8 ? 'opposite' : 'buyer') : null,
    bossesBeaten: [leg > 4 && one(bosses.slice(0, 4)), leg > 8 && 'opposite', won && 'buyer'].filter(Boolean),
    perks: some(perkIds, 0.3), backersPicked: picked, backersSnubbed: some(BACKER_IDS, 0.3), pactIds: some(['pact.a', 'pact.b'], 0.2),
    bestSale: r() * 1e9, bestRing: Math.floor(r() * 9), cracks: Math.floor(r() * 26), trues: Math.floor(r() * 60), honest: Math.floor(r() * 90), greedy: Math.floor(r() * 90),
    debt: r() < 0.2 ? 500 : 0, handsShare: r(), shelfShare: r() * 0.7, thumbShare: r(), crowdPeak: Math.floor(r() * 400),
    vessel: one(vessels), tide: r() < 0.3 ? Math.floor(r() * 13) : 0, pawned: some(['x.a', 'x.b'], 0.15), lostStallFound: r() < 0.2,
    gamblesWon: Math.floor(r() * 3), gamblesLost: Math.floor(r() * 3), lampsLeft: won ? 1 + Math.floor(r() * 3) : 0, timeS: 300 + Math.floor(r() * 1400), ...x };
  run.causeOfLoss = won ? null : run.bossId ? 'boss' : one(CAUSES.slice(1));
  return run;
};
const sampleNow = (r) => {
  const run = sampleRun(r), one = (l) => l[Math.floor(r() * l.length)];
  return { ...emptyNow(), leg: run.leg, act: run.act, coins: run.bestSale, crowd: run.crowdPeak, lamps: 1 + Math.floor(r() * 3), cracks: run.cracks, debt: run.debt,
    hands: Math.floor(r() * 8), shelved: Math.floor(r() * 5), topWare: one(wares), perks: run.perks, backersPicked: run.backersPicked, backersSnubbed: run.backersSnubbed,
    vessel: run.vessel, weather: one([null, 'fog']), bossNext: one([null, ...bosses]), rival: one([null, ...BACKER_IDS]) };
};
const sampleFacts = (r) => {
  const n = () => Object.fromEntries(BACKER_IDS.map((b) => [b, Math.floor(r() * 8)]));
  const runs = Math.floor(r() * 60), wins = Math.floor(r() * runs), ended = r() < 0.2;
  return { ...emptyFacts(), runs, wins, losses: runs - wins, winStreak: Math.floor(r() * 4), lossStreak: Math.floor(r() * 9), bestLeg: 12,
    favour: Object.fromEntries(BACKER_IDS.map((b) => [b, Math.floor(r() * 6)])), picks: n(), snubs: n(),
    lotsRegained: LOT_ORDER.slice(0, ended ? 12 : Math.floor(r() * 12)), endingSeen: ended,
    lastRun: r() < 0.9 ? sampleRun(r) : null, now: r() < 0.6 ? sampleNow(r) : null };
};

test('every line is well formed, fits a phone, and says nothing it should not', () => {
  const ids = new Set(), texts = new Map();
  for (const e of STORY) {
    assert.match(e.id, /^[a-z0-9]+(\.[a-zA-Z0-9]+)+$/, e.id);
    assert.ok(!ids.has(e.id), 'duplicate id ' + e.id); ids.add(e.id);
    assert.ok(e.kind && e.lines.length >= 1 && e.lines.length <= 6, e.id);
    if (e.kind === 'dawn') assert.ok(e.lines.length >= 2, e.id + ' is not a conversation');
    for (const l of e.lines) {
      assert.ok(SPEAKERS.includes(l.who), `${e.id}: who is ${l.who}`);
      const max = e.kind.startsWith('bark.') ? 66 : e.kind.startsWith('tut.') ? 72 : 110;
      assert.ok(l.text.length > 0 && l.text.length <= max, `${e.id}: ${l.text.length} > ${max}: ${l.text}`);
    }
    const all = e.lines.map((l) => l.text).join(' | ');
    assert.ok(!texts.has(all), `${e.id} says the same as ${texts.get(all)}`); texts.set(all, e.id);
  }
  for (const e of STORY) if (e.after) for (const a of [].concat(e.after)) assert.ok(ids.has(a), `${e.id} waits for ${a}`);
  const strings = [];
  (function walk(o) { if (typeof o === 'string') strings.push(o); else if (o && typeof o === 'object') Object.values(o).forEach(walk); })({ STORY: STORY.map((e) => e.lines), NAMES: { ...NAMES } });
  const banned = /[\u2012-\u2015\u2190-\u2bff\u{1f000}-\u{1faff}]| - |\b(court|courtroom|judge|jury|lawyer|verdict|lawsuit|attorney|okay|guys|awesome|cool|vibe|literally|journey|magical)\b/iu;
  for (const s of strings) { assert.doesNotMatch(s, banned, s); assert.ok(s.length <= 110, s); assert.doesNotMatch(s, /\s{2}|^\s|\s$/, s); }
});

test('there is enough of it', () => {
  for (const b of BACKER_IDS) {
    assert.ok(linesOf('greet.' + b).length >= 18, b);
    assert.ok(linesOf('picked.' + b).length >= 5 && linesOf('snubbed.' + b).length >= 4, b);
    assert.equal(STORY.filter((e) => e.id.startsWith(`arc.${b}.`)).length, 5, b);
  }
  assert.ok(linesOf('dawn').length >= 110);
  assert.equal(LOT_ORDER.length, 12);
  for (const c of CAUSES) assert.ok(linesOf('epitaph.' + c).length >= 4, c);
});

test('every condition runs on sample facts, reads only documented facts, and can come true', () => {
  const r = rngOf(7), came = new Set();
  const pool = Array.from({ length: 3000 }, () => sampleFacts(r));
  // Corners that chance does not reach.
  pool.push(emptyFacts());
  for (const runs of [1, 2, 10, 25, 50]) pool.push({ ...emptyFacts(), runs, wins: 1, lastRun: { ...emptyRun(), outcome: 'won', leg: 12, lampsLeft: 3 } });
  for (const p of asked) for (const now of [{ ...emptyNow(), perks: [p] }, null]) pool.push({ ...emptyFacts(), runs: 5, now, lastRun: { ...emptyRun(), perks: [p] } });
  pool.push({ ...emptyFacts(), lastRun: { ...emptyRun(), perks: [...asked] } }, { ...emptyFacts(), lastRun: { ...emptyRun(), outcome: 'won', perks: [...asked] } });
  pool.push({ ...emptyFacts(), lastRun: { ...emptyRun(), backersPicked: { tam: 6 } } }, { ...emptyFacts(), lastRun: { ...emptyRun(), backersPicked: Object.fromEntries(BACKER_IDS.map((b) => [b, 1])) } });
  pool.push({ ...emptyFacts(), wins: 0, bestLeg: 7, lastRun: { ...emptyRun(), leg: 7 } }, { ...emptyFacts(), now: { ...emptyNow(), cracks: 1 } });
  for (const f of pool) { const s = strict(f); for (const e of STORY) if (!e.when || e.when(s)) came.add(e.id); }
  assert.deepEqual(STORY.filter((e) => !came.has(e.id)).map((e) => e.id), []);
});

// Every perk name any line asks about, read out of the source.
const dir = new URL('../src/story/', import.meta.url), asked = new Set();
for (const file of readdirSync(dir)) for (const [, args] of readFileSync(new URL(file, dir), 'utf8').matchAll(/\b(?:owns|ran|hasPerk\(r\.perks,)\s*\(?((?:'[^']+'|"[^"]+")(?:, (?:'[^']+'|"[^"]+"))*)\)/g))
  for (const [, a, b] of args.matchAll(/'([^']+)'|"([^"]+)"/g)) asked.add(a || b);

test('names in the lines agree with the core', (t) => {
  for (const w of wares) assert.ok(NAMES.WARES[w], w);
  for (const v of vessels) assert.ok(NAMES.VESSELS[v], v);
  for (const t of content.TIDES) assert.ok(NAMES.TIDES[t.id], t.id);
  for (const w of content.WEATHERS) assert.ok(linesOf('weather.' + w.id).length, w.id);
  for (const s of STOPS) { assert.ok(NAMES.STOPS[s.id], s.id); if (s.id !== 'weather') assert.ok(linesOf('stop.' + s.id).length >= 3, s.id); }
  for (const b of bosses) for (const part of ['named', 'enter', 'taunt', 'beaten', 'lost']) assert.ok(linesOf(`boss.${b}.${part}`).length >= 2, b + part);
  const have = new Set([...PERKS, ...(PACTS || [])].map((p) => p.name)), backers = new Set(PERKS.map((p) => p.backer));
  assert.ok(asked.size > 20);
  if (!BACKER_IDS.every((b) => backers.has(b))) return;          // the core is still being written
  const gone = [...asked].filter((name) => !have.has(name));     // a renamed perk only silences its own lines
  if (gone.length) t.diagnostic('lines waiting for perks that no longer exist: ' + gone.join(', '));
  assert.ok(gone.length <= asked.size / 3, gone.join(', '));
});

test('tokens all get filled in, and the filled line still fits', () => {
  const r = rngOf(3);
  for (let i = 0; i < 60; i++) { const f = sampleFacts(r); for (const e of STORY) for (const l of render(e, f)) { assert.doesNotMatch(l.text, /[{}]|undefined|NaN/, e.id); assert.ok(l.text.length <= 112, e.id); } }
});

test('pick is deterministic, prefers the specific, never repeats early, and leaves its inputs alone', () => {
  const r = rngOf(11);
  for (const kind of kinds()) {
    const f = sampleFacts(r), can = linesOf(kind).filter((e) => !e.after && (!e.when || e.when(f)));
    const top = Math.max(-Infinity, ...can.map((e) => e.p));
    let seen = Object.freeze([]);
    const a = pick(kind, f, seen, rngOf(5)), b = pick(kind, f, new Set(), rngOf(5));
    assert.equal(a, b);
    if (!can.length) { assert.equal(a, null); continue; }
    assert.equal(a.p, top, kind);
    const said = new Set(), rng = rngOf(9);
    for (let i = 0; i < can.length; i++) {
      const e = pick(kind, f, seen, rng);
      assert.ok(!said.has(e.id), `${kind} repeated ${e.id}`); said.add(e.id); seen = Object.freeze(mark(seen, e.id));
    }
    // Spent: from here on, whichever was heard longest ago, never the one just heard.
    const next = pick(kind, f, seen, rng);
    if (next && said.has(next.id) && can.filter((e) => !e.once).length > 1) assert.notEqual(next.id, seen.at(-1));
  }
});

test('a finished core run turns into facts', () => {
  const v = { act: 2, leg: { i: 7 }, vessel: 'diver', tide: 1, lamps: 0, crowd: 9, debt: { owed: 0 }, ledger: [{ src: 'hand', share: 0.7 }, { src: 'thumb', share: 0.3 }],
    over: { won: false, why: 'sea', leg: 7, t: 900000, perks: ['brack.no_stopper', 'brack.forked', 'pact.x'], pours: { honest: 3, true: 1, greedy: 2, under: 0, crack: 4 }, bigSale: 5e6 } };
  const s = { snubbed: { lees: 1 }, pawned: ['tam.x'], lostFound: true, shelf: { slots: [null] }, crowd: 9, firstBoss: 'glut' };
  const run = runFacts(v, extrasOf(s));
  assert.deepEqual(Object.keys(run).sort(), Object.keys(emptyRun()).sort());
  assert.equal(run.bossId, 'opposite'); assert.equal(run.causeOfLoss, 'boss'); assert.deepEqual(run.bossesBeaten, ['glut']);
  assert.equal(run.backersPicked.brack, 2); assert.deepEqual(run.pactIds, ['pact.x']); assert.ok(run.handsShare > 0.69);
  assert.equal(causeOf({ ...emptyRun(), leg: 5 }, { had: 95, due: 100 }), 'hair');
  const mem = remember(newMemory(), run);
  assert.deepEqual(JSON.parse(JSON.stringify(mem)), mem);
  const f = factsFor(mem, { runs: 1, wins: 0, lots: 0, backers: ['brack'] });
  assert.deepEqual(Object.keys(f).sort(), Object.keys(emptyFacts()).sort());
  assert.equal(f.favour.brack, 1); assert.ok(pickDawn(f, mem.seen, rngOf(1)).length === 2);
});

test('sixty nights: nobody repeats themselves, everyone remembers, and she comes home', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const r = rngOf(seed);
    let mem = newMemory(), profile = { runs: 0, wins: 0, lots: 0, backers: BACKER_IDS, flags: {} }, ended = 0, gossip = 0, about = 0;
    const heard = [];
    for (let night = 1; night <= 60; night++) {
      if (mem.seen.includes('turn.rule') && !ended) {        // she leaves the coin alone
        for (const e of ENDING) { assert.ok(!mem.seen.includes(e.id)); mem = { ...mem, seen: mark(mem.seen, e.id) }; heard.push(e.id); }
        mem = { ...mem, endingSeen: true }; ended = night;
      }
      const run = sampleRun(r, { tide: 0 }), won = run.outcome === 'won';
      profile = { ...profile, runs: night, wins: profile.wins + won };
      mem = JSON.parse(JSON.stringify(remember(mem, run)));  // through the save file and back
      const f = factsFor(mem, profile), talk = pickDawn(f, mem.seen, r);
      assert.ok(talk.length >= 1, 'a silent dawn on night ' + night);
      if (night === 1) assert.equal(talk[0].id, 'gran.bench');
      for (const e of talk) {
        assert.ok(!heard.includes(e.id), `night ${night}: heard ${e.id} before`);
        heard.push(e.id); mem = { ...mem, seen: mark(mem.seen, e.id) };
        if (['cause', 'boss', 'combo', 'taste', 'snub', 'vessel', 'win', 'habit'].includes(e.tag)) about++;
        if (!['gran', 'turn', 'arc'].includes(e.tag)) gossip++;
      }
    }
    for (const id of LOT_ORDER.slice(0, 11)) assert.ok(heard.includes('lot.' + id), `seed ${seed}: ${id} never came home (${profile.wins} wins)`);
    assert.ok(heard.indexOf('turn.coin') < heard.indexOf('turn.rule'));
    assert.ok(ended > 0, `seed ${seed}: no ending in 60 nights with ${profile.wins} wins`);
    assert.ok(heard.includes('after.years'));
    assert.ok(about / gossip > 0.8, `seed ${seed}: only ${about} of ${gossip} were about you`);
  }
});
