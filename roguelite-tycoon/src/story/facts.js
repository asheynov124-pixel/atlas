// The vocabulary. Every `when` in src/story tests a FACTS object of exactly this shape and nothing else.
// The test wraps facts in a strict proxy, so a misspelt fact is an error and not a line nobody ever sees.
//
// How the game uses it (all pure, all JSON):
//   let mem = profile.flags.story || newMemory();        // the story's own small save
//   factsFor(mem, profile, view)                         // facts for pick(), during a run or between runs
//   mem = remember(mem, runFacts(view, extra))           // once, when a run is over
//   mem = { ...mem, seen: mark(mem.seen, entry.id) }     // whenever a line has been shown
//   mem = metBacker(mem, 'lees')                         // when a backer first sits down opposite you
import { LOT_ORDER } from './gran.js';

export const BACKER_IDS = ['brack', 'lees', 'pimodd', 'crake', 'tam', 'oriel', 'hare'];
// Speakers used in lines: brack lees pim odd crake tam oriel hare moon gran narr crowd boss
// `narr` is caption text with no face. `boss` is whoever the current boss is.
export const SPEAKERS = ['brack', 'lees', 'pim', 'odd', 'crake', 'tam', 'oriel', 'hare', 'moon', 'gran', 'narr', 'crowd', 'boss'];
export const BACKER_OF = { brack: 'brack', lees: 'lees', pim: 'pimodd', odd: 'pimodd', crake: 'crake', tam: 'tam', oriel: 'oriel', hare: 'hare' };
export const BACKER_NAMES = { brack: 'Brack', lees: 'Lees', pimodd: 'Pim and Odd', crake: 'Crake', tam: 'Tam', oriel: 'Oriel', hare: 'the Hare' };

// Why a run was lost, most telling first. causeOf() below decides.
export const CAUSES = ['boss', 'crack', 'debt', 'hair', 'greed', 'spent', 'shelf', 'empty', 'early', 'toll'];

// A run, seen from the tea stall the next morning.
export const emptyRun = () => ({
  outcome: 'lost',        // 'won' | 'lost'
  causeOfLoss: 'toll',    // one of CAUSES, or null when won
  leg: 1,                 // 1..12, the leg it ended in
  act: 1,                 // 1..3
  bossId: null,           // the boss standing there at the end, or null
  bossesBeaten: [],       // boss ids
  perks: [],              // perk ids, pacts included, in the order taken
  backersPicked: {},      // { brack: 3, ... } perks taken this run, by backer
  backersSnubbed: [],     // backers whose whole table was turned down
  pactIds: [],            // pact ids
  bestSale: 0,            // the biggest single sale, in coins
  bestRing: 0,            // deepest ring sold from
  cracks: 0, trues: 0, honest: 0, greedy: 0,
  debt: 0,                // still owed at the end
  handsShare: 0, shelfShare: 0, thumbShare: 0,   // 0..1 of all income
  crowdPeak: 1,
  vessel: 'errand', tide: 0,
  pawned: [],             // perk ids left in pawn
  lostStallFound: false,
  gamblesWon: 0, gamblesLost: 0,
  lampsLeft: 0,
  timeS: 0,
});

// This moment, inside a run.
export const emptyNow = () => ({
  leg: 1, act: 1, coins: 0, crowd: 1, lamps: 3, pearls: 0, cracks: 0, debt: 0,
  hands: 0, shelved: 0, streak: 0, wares: 1, topWare: 'breath',
  perks: [], backersPicked: {}, backersSnubbed: [], pactIds: [],
  handsShare: 0, shelfShare: 0,
  vessel: 'errand', tide: 0, weather: null,
  bossId: null,           // the boss here now, or null
  bossNext: null,         // the boss known to be coming this act
  rival: null,            // the other backer, when two share a table
  tollShare: 0,           // 0..1 of this toll already in hand
  secondsLeft: 99,        // on the leg clock
});

export const emptyFacts = () => ({
  runs: 0, wins: 0, losses: 0,          // finished runs
  winStreak: 0, lossStreak: 0,
  bestLeg: 0,
  met: [],                              // backers who will deal with you. All seven drink tea regardless.
  favour: Object.fromEntries(BACKER_IDS.map((b) => [b, 0])),   // 0..5 across all runs, for the arcs
  picks: Object.fromEntries(BACKER_IDS.map((b) => [b, 0])),    // perks ever taken from each
  snubs: Object.fromEntries(BACKER_IDS.map((b) => [b, 0])),    // tables ever turned down
  lotsRegained: [],                     // ids from LOT_ORDER
  endingSeen: false,
  seen: [],                             // line ids, heard longest ago first
  lastRun: null,                        // emptyRun() shape, or null before the first
  now: null,                            // emptyNow() shape, or null at the tea stall
});

// ---- small questions used by the lines -------------------------------------------------

// Perk names are compared by their letters only, so 'No Stopper', 'brack.no_stopper' and 'noStopper' agree.
const bare = (id) => String(id).split('.').pop().toLowerCase().replace(/[^a-z]/g, '').replace(/^the/, '');
export const hasPerk = (list, ...names) => names.every((n) => list.some((id) => bare(id) === bare(n)));
export const total = (byBacker) => Object.values(byBacker).reduce((a, b) => a + b, 0);
export const favourite = (byBacker) => {
  const top = Object.entries(byBacker).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
  return top && top[1] > 0 ? top[0] : null;
};

// ---- text tokens -----------------------------------------------------------------------

const SMALL = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
export const word = (n) => SMALL[n] || String(n);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const tokens = (f) => {
  const r = f.now || f.lastRun || emptyRun();
  const last = f.lastRun || emptyRun();
  return {
    cracks: word(r.cracks), Cracks: cap(word(r.cracks)),
    leg: word(r.leg), runs: String(f.runs), wins: word(f.wins), Wins: cap(word(f.wins)),
    streak: word(f.lossStreak), Streak: cap(word(f.lossStreak)),
    crowd: String(r.crowd !== undefined ? r.crowd : r.crowdPeak),
    trues: word(last.trues), Trues: cap(word(last.trues)),
    Hands: cap(word(r.hands || 0)),
    lots: word(f.lotsRegained.length), left: word(Math.max(0, 12 - f.lotsRegained.length)),
  };
};

// ---- from the core to facts ------------------------------------------------------------

const cover = (perks) => {
  const by = {};
  for (const id of perks) { const b = id.split('.')[0]; if (BACKER_IDS.includes(b)) by[b] = (by[b] || 0) + 1; }
  return by;
};
const shareOf = (ledger, src) => {
  const all = (ledger || []).reduce((a, l) => a + (l.share || 0), 0) || 1;
  return (ledger || []).filter((l) => l.src === src).reduce((a, l) => a + (l.share || 0), 0) / all;
};

// Every fourth leg is a boss. The first depends on how you earned; the other two are always the same.
const bossAt = (leg, first) => (leg === 4 ? first || null : leg === 8 ? 'opposite' : leg === 12 ? 'buyer' : null);

// `run` is an emptyRun() shape. `x` holds the few things only the last toll knows.
export function causeOf(run, x = {}) {
  if (run.outcome === 'won') return null;
  if (run.bossId) return 'boss';
  if (x.crackedLast) return 'crack';
  if (run.debt > 0) return 'debt';
  if (x.had !== undefined && x.due && x.had / x.due >= 0.85) return 'hair';
  if (run.greedy > 2 * (run.honest + run.trues) && run.greedy >= 8) return 'greed';
  if (x.boughtLate) return 'spent';
  if (x.shelved >= 3) return 'shelf';
  if (x.crowd !== undefined && x.crowd <= 2 && run.leg > 3) return 'empty';
  return run.leg <= 3 ? 'early' : 'toll';
}

// What a finished run leaves behind. `v` is view(state) in phase `over`.
// `extra` (all optional): what the UI noticed on the event stream, plus finishRun().memory:
//   { bossId, boss (the first act's boss), bossesBeaten, snubbed, pawned, crackedLast, had, due, boughtLate, shelved,
//     crowdPeak, bestRing, lostStallFound, gamblesWon, gamblesLost }
export function runFacts(v, extra = {}) {
  const o = v.over || {}, pours = o.pours || {}, perks = o.perks || (v.perks || []).map((p) => p.id);
  const by = cover(perks), leg = Math.min(12, (o.leg !== undefined ? o.leg : v.leg ? v.leg.i : 0) + 1);
  const run = {
    ...emptyRun(),
    outcome: o.won ? 'won' : 'lost',
    leg, act: v.act || 1,
    bossId: o.won ? null : extra.bossId || (v.boss && v.boss.id) || bossAt(leg, extra.boss),
    bossesBeaten: extra.bossesBeaten || [4, 8, 12].filter((l) => l < leg || o.won).map((l) => bossAt(l, extra.boss)).filter(Boolean),
    perks, backersPicked: by, pactIds: perks.filter((p) => p.startsWith('pact.')),
    backersSnubbed: (extra.snubbed || []).filter((b) => BACKER_IDS.includes(b)),
    bestSale: o.bigSale && o.bigSale.total !== undefined ? o.bigSale.total : +o.bigSale || 0,
    bestRing: extra.bestRing || (o.bigSale && o.bigSale.ringN) || 0,
    cracks: pours.crack || 0, trues: pours.true || 0, honest: pours.honest || 0, greedy: pours.greedy || 0,
    debt: (v.debt && v.debt.owed) || 0,
    handsShare: shareOf(v.ledger, 'hand'), shelfShare: shareOf(v.ledger, 'shelf'), thumbShare: shareOf(v.ledger, 'thumb'),
    crowdPeak: extra.crowdPeak || v.crowd || 1,
    vessel: v.vessel || 'errand', tide: v.tide || 0,
    pawned: extra.pawned ? [].concat(extra.pawned) : [],
    lostStallFound: !!extra.lostStallFound,
    gamblesWon: extra.gamblesWon || 0, gamblesLost: extra.gamblesLost || 0,
    lampsLeft: v.lamps || 0,
    timeS: Math.round((o.t || v.t || 0) / 1000),
  };
  run.causeOfLoss = causeOf(run, extra);
  return run;
}

// The bits runFacts() cannot see in the view, read straight off the finished core state.
export const extrasOf = (s) => ({
  snubbed: Object.keys(s.snubbed || {}), pawned: s.pawned || [], lostStallFound: !!s.lostFound,
  shelved: ((s.shelf && s.shelf.slots) || []).filter(Boolean).length, crowd: s.crowd, boss: s.firstBoss || null,
});

const nowFacts = (v, x = {}) => {
  const perks = (v.perks || []).map((p) => p.id);
  const owned = (v.wares || []).filter((w) => w.count > 0);
  const top = owned.slice().sort((a, b) => b.share - a.share)[0];
  return {
    ...emptyNow(),
    leg: (v.leg ? v.leg.i : 0) + 1, act: v.act || 1, coins: v.money || 0, crowd: v.crowd || 1,
    lamps: v.lamps, pearls: v.pearls || 0,
    cracks: (v.stats && v.stats.pours && v.stats.pours.crack) || (v.stats && v.stats.crack) || 0,
    debt: (v.debt && v.debt.owed) || 0,
    hands: owned.filter((w) => w.hand && w.hand.has).length,
    shelved: ((v.shelf && v.shelf.slots) || []).filter(Boolean).length,
    streak: v.streak || 0, wares: owned.length || 1, topWare: top ? top.id : 'breath',
    perks, backersPicked: cover(perks), pactIds: perks.filter((p) => p.startsWith('pact.')),
    backersSnubbed: x.snubbed || [], rival: x.rival || null,
    handsShare: shareOf(v.ledger, 'hand'), shelfShare: shareOf(v.ledger, 'shelf'),
    vessel: v.vessel || 'errand', tide: v.tide || 0, weather: v.weather ? v.weather.id : null,
    bossId: v.boss ? v.boss.id : null, bossNext: v.forecast ? v.forecast.id : null,
    tollShare: v.toll ? v.toll.share : 0, secondsLeft: v.leg ? Math.ceil(v.leg.left / 1000) : 99,
  };
};

// ---- the story's own save ----------------------------------------------------------------

export const newMemory = () => ({ v: 1, seen: [], met: [], picks: {}, snubs: {}, winStreak: 0, lossStreak: 0, bestLeg: 0, endingSeen: false, lastRun: null });
export const metBacker = (mem, id) => (mem.met.includes(id) ? mem : { ...mem, met: [...mem.met, id] });
export const remember = (mem, run) => {
  const add = (a, b) => { const o = { ...a }; for (const k in b) o[k] = (o[k] || 0) + b[k]; return o; };
  const won = run.outcome === 'won';
  return {
    ...mem, lastRun: run,
    met: [...new Set([...mem.met, ...Object.keys(run.backersPicked), ...run.backersSnubbed])],
    picks: add(mem.picks, run.backersPicked),
    snubs: add(mem.snubs, Object.fromEntries(run.backersSnubbed.map((b) => [b, 1]))),
    winStreak: won ? mem.winStreak + 1 : 0, lossStreak: won ? 0 : mem.lossStreak + 1,
    bestLeg: Math.max(mem.bestLeg, run.leg),
  };
};

// How far a backer trusts you, 0..5, across every run: about two perks to begin with, then slower.
const WARMTH = [2, 6, 12, 20, 30];
export const warmth = (picks) => WARMTH.filter((n) => picks >= n).length;

// `profile` is the core's profile (section 9 of CONTRACT.md); `v` is view(state) or null at the tea stall.
// One lot comes home per win, in LOT_ORDER (profile.lots may also be an explicit list of ids).
// The twelfth only ever comes from the ending.
export function factsFor(mem, profile = {}, v = null, x = {}) {
  const zero = emptyFacts();
  const ended = mem.endingSeen || !!(profile.flags && profile.flags.ended);
  const lots = Array.isArray(profile.lots) ? profile.lots
    : LOT_ORDER.slice(0, ended ? 12 : Math.min(11, Math.max(profile.lots || 0, profile.wins || 0)));
  const f = {
    ...zero,
    runs: profile.runs || 0, wins: profile.wins || 0, losses: (profile.runs || 0) - (profile.wins || 0),
    winStreak: mem.winStreak, lossStreak: mem.lossStreak, bestLeg: mem.bestLeg,
    met: [...new Set([...(profile.backers || []), ...mem.met])], picks: { ...zero.picks, ...mem.picks }, snubs: { ...zero.snubs, ...mem.snubs },
    lotsRegained: lots, endingSeen: ended, seen: mem.seen, lastRun: mem.lastRun,
    now: v ? nowFacts(v, x) : null,
  };
  for (const b of BACKER_IDS) f.favour[b] = warmth(f.picks[b]);
  return f;
}
