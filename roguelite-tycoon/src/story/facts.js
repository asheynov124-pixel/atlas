// The vocabulary. Every `when` in src/story tests a FACTS object of exactly this shape and nothing else.
// The test wraps facts in a strict proxy, so a misspelt fact is an error and not a line nobody ever sees.
//
// How the game uses it (all pure, all JSON):
//   let mem = profile.flags.story || newMemory();        // the story's own small save
//   watch(state, events)                                 // every frame: what truly happened, kept in state.told
//   factsFor(mem, profile, view, extrasOf(state))        // facts for pick(); factsFor(mem, profile) between runs
//   mem = remember(mem, runFacts(view, extrasOf(state))) // once, when a run is over
//   mem = { ...mem, seen: mark(mem.seen, entry.id) }     // whenever a line has been shown
//   Object.assign(profile.flags, storyFlags(mem))        // after each mark: may the coin be refused, is she home
// Without watch() nothing breaks. The lines that claim you broke, spent, borrowed or used something stay unsaid.
import { lotsHome, WIN_LOTS, LOTS } from './gran.js';

export const BACKER_IDS = ['brack', 'lees', 'pimodd', 'crake', 'tam', 'oriel', 'hare'];
// Speakers used in lines: brack lees pim odd crake tam oriel hare moon gran narr crowd boss
// `narr` is caption text with no face. `boss` is whoever the current boss is.
export const SPEAKERS = ['brack', 'lees', 'pim', 'odd', 'crake', 'tam', 'oriel', 'hare', 'moon', 'gran', 'narr', 'crowd', 'boss'];
export const BACKER_OF = { brack: 'brack', lees: 'lees', pim: 'pimodd', odd: 'pimodd', crake: 'crake', tam: 'tam', oriel: 'oriel', hare: 'hare' };
export const BACKER_NAMES = { brack: 'Brack', lees: 'Lees', pimodd: 'Pim and Odd', crake: 'Crake', tam: 'Tam', oriel: 'Oriel', hare: 'the Hare' };

// Why a run was lost, most telling first. causeOf() below decides.
export const CAUSES = ['boss', 'crack', 'hair', 'debt', 'greed', 'spent', 'shelf', 'empty', 'early', 'toll'];

// A run, seen from the tea stall the next morning.
export const emptyRun = () => ({
  outcome: 'lost',        // 'won' | 'lost'
  causeOfLoss: 'toll',    // one of CAUSES, or null when won
  leg: 1,                 // 1..12, the leg it ended in
  act: 1,                 // 1..3
  bossId: null,           // the boss standing there at the end, or null
  bossesBeaten: [],       // boss ids
  perks: [],              // perk ids, pacts included, in the order taken
  perksFired: [],         // those of them that did something. Owning is not using.
  backersPicked: {},      // { brack: 3, ... } perks taken this run, by backer
  backersSnubbed: [],     // backers whose whole table was turned down
  pactIds: [],            // pact ids
  bestSale: 0,            // the biggest single sale, in coins
  bestRing: 0,            // deepest ring sold from
  cracks: 0, trues: 0, honest: 0, greedy: 0,
  crackedLate: false,     // broke one in the last ten seconds that would have paid the toll
  oppositeCracks: 0,      // bottles broken while the stall opposite was copying
  debt: 0,                // still owed at the end
  borrowed: false,        // asked the Moon for money tonight. The Clerk's glass owes without asking.
  furthest: false,        // strictly further than any night before it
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

// By the core's own ids: hasPerk(r.perks, 'brack.no_stopper'). The test checks that each of them exists.
export const hasPerk = (list, ...ids) => ids.every((id) => list.includes(id));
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
// The whole night's takings by source. The ledger only covers the act, so it is second best.
const shareOf = (v, src) => {
  const night = v.stats && v.stats.bySrc, by = {};
  if (night && Object.keys(night).length) Object.assign(by, night);
  else for (const l of v.ledger || []) by[l.src] = (by[l.src] || 0) + (l.share || 0);
  const all = Object.values(by).reduce((a, n) => a + n, 0);
  return all > 0 ? (by[src] || 0) / all : 0;
};

// Every fourth leg is a boss. The first depends on how you earned; the other two are always the same.
const bossAt = (leg, first) => (leg === 4 ? first || null : leg === 8 ? 'opposite' : leg === 12 ? 'buyer' : null);

// `run` is an emptyRun() shape. `x` holds the few things only the last toll knows.
export function causeOf(run, x = {}) {
  if (run.outcome === 'won') return null;
  if (run.bossId) return 'boss';
  if (run.crackedLate) return 'crack';
  if (x.had !== undefined && x.due && x.had / x.due >= 0.85) return 'hair';
  if (run.borrowed && run.debt > 0) return 'debt';
  if (run.greedy > 2 * (run.honest + run.trues) && run.greedy >= 8) return 'greed';
  if (x.boughtLate) return 'spent';
  if (x.shelved >= 3) return 'shelf';
  if (x.crowdEnd !== undefined && x.crowdEnd <= 2 && run.leg > 3) return 'empty';
  return run.leg <= 3 ? 'early' : 'toll';
}

// What a finished run leaves behind. `v` is view(state) in phase `over`.
// `extra` is extrasOf(state). Everything in it is optional; what is missing is simply not talked about.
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
    crackedLate: !o.won && !!extra.crackedLate, oppositeCracks: extra.oppositeCracks || 0,
    borrowed: !!extra.borrowed, perksFired: (extra.perksFired || []).filter((id) => perks.includes(id)),
    cracks: pours.crack || 0, trues: pours.true || 0, honest: pours.honest || 0, greedy: pours.greedy || 0,
    debt: (v.debt && v.debt.owed) || 0,
    handsShare: shareOf(v, 'hand'), shelfShare: shareOf(v, 'shelf'), thumbShare: shareOf(v, 'thumb'),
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

// The bits the view does not show, read off the core state, plus whatever watch() has noted down.
export const extrasOf = (s) => {
  const r = s.result || {}, short = r.paid === false && r.due > 0;
  const { crackedLate, boughtLate, crowdEnd, crowdPeak, bestRing, oppositeCracks, borrowed, perksFired, gamblesWon, gamblesLost, rival } = s.told || {};
  return {
    snubbed: Object.keys(s.snubbed || {}), pawned: s.pawned || [], lostStallFound: !!s.lostFound, boss: s.firstBoss || null,
    shelved: ((s.shelf && s.shelf.slots) || []).filter(Boolean).length,
    ...(short ? { had: r.had, due: r.due } : null),
    crackedLate, boughtLate, crowdEnd, crowdPeak, bestRing, oppositeCracks, borrowed, perksFired, gamblesWon, gamblesLost, rival,
  };
};

// ---- the witness -------------------------------------------------------------------------
// Lines may only accuse you of what you did, and only the event stream knows. Call watch(state, events) with every
// batch from drainEvents(state), before the over screen looks. Its notes are plain JSON in state.told, saved with the run.
export const newNotes = () => ({
  crackedLate: false, boughtLate: false, crowdEnd: undefined, crowdPeak: 1, bestRing: 0, oppositeCracks: 0, borrowed: false,
  perksFired: [], gamblesWon: 0, gamblesLost: 0, rival: null,
  crowd: 1, cracks: [], spent: [], snubs: {},        // scratch: recent breakages and purchases as [t, value]
});
const LATE_CRACK = 10000, LATE_BUY = 15000;
export function watch(state, events) {
  if (!events || !events.length) return;
  const n = state.told || (state.told = newNotes());
  for (const e of events) switch (e.e) {
    case 'crowd': if (e.why !== 'home') { n.crowd = e.to; n.crowdPeak = Math.max(n.crowdPeak, e.to); } break;
    case 'crack': if (!e.free) n.cracks = n.cracks.concat([[e.t, e.value || 0]]).slice(-8); break;
    case 'buy': case 'hire': n.spent = n.spent.filter((x) => e.t - x[0] <= LATE_BUY).concat([[e.t, e.cost || 0]]).slice(-60); break;
    case 'sale': n.bestRing = Math.max(n.bestRing, e.ring || 0); break;
    case 'borrow': n.borrowed = true; break;
    case 'perkFired': if (!n.perksFired.includes(e.id)) n.perksFired.push(e.id); break;
    case 'gamble': if (e.won) n.gamblesWon++; else n.gamblesLost++; break;
    case 'bossAct': if (e.id === 'opposite' && e.what === 'cracked') n.oppositeCracks++; break;
    case 'stop': if (e.kind === 'rivals' && e.choice) n.rival = Object.keys(state.snubbed || {}).find((b) => b !== e.choice && state.snubbed[b] > (n.snubs[b] || 0)) || null; break;
    case 'phase': if (e.from === 'draft') n.rival = null; break;
    // Would the biggest thing you just dropped, or everything you just bought, have covered it?
    case 'tollMissed': {
      const near = (list, ms) => list.filter((x) => e.t - x[0] <= ms).map((x) => x[1]);
      n.crackedLate = e.had + Math.max(0, ...near(n.cracks, LATE_CRACK)) >= e.amount;
      n.boughtLate = e.had + near(n.spent, LATE_BUY).reduce((a, b) => a + b, 0) >= e.amount;
      n.crowdEnd = n.crowd;
      n.cracks = []; n.spent = []; break;
    }
    case 'tollPaid': n.crackedLate = n.boughtLate = false; n.cracks = []; n.spent = []; break;
    default:
  }
  n.snubs = { ...state.snubbed };
}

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
    handsShare: shareOf(v, 'hand'), shelfShare: shareOf(v, 'shelf'),
    vessel: v.vessel || 'errand', tide: v.tide || 0, weather: v.weather ? v.weather.id : null,
    bossId: v.boss ? v.boss.id : null, bossNext: v.forecast ? v.forecast.id : null,
    tollShare: v.toll ? v.toll.share : 0, secondsLeft: v.leg ? Math.ceil(v.leg.left / 1000) : 99,
  };
};

// ---- the story's own save ----------------------------------------------------------------

export const newMemory = () => ({ v: 1, seen: [], met: [], picks: {}, snubs: {}, winStreak: 0, lossStreak: 0, bestLeg: 0, endingSeen: false, lastRun: null });
// She is home once ending.pour has been heard, whatever became of the rest of that night.
const isHome = (mem) => mem.endingSeen || mem.seen.includes('ending.pour');
// The two profile flags the story owns. knowsCoin lets the core start a night without the coin, so it waits until
// the players have been told: before that, somebody who puts the phone down for a minute would end the story.
export const storyFlags = (mem) => ({ knowsCoin: mem.seen.includes('turn.rule'), ended: isHome(mem) });
// The lot the nth win bought back, or null when there was none left: { id, name, was, had, back }.
export const lotOfWin = (n) => LOTS.find((l) => l.id === WIN_LOTS[n - 1]) || null;
export const metBacker = (mem, id) => (mem.met.includes(id) ? mem : { ...mem, met: [...mem.met, id] });
export const remember = (mem, run) => {
  const add = (a, b) => { const o = { ...a }; for (const k in b) o[k] = (o[k] || 0) + b[k]; return o; };
  const won = run.outcome === 'won';
  return {
    ...mem, lastRun: { ...run, furthest: run.leg > mem.bestLeg && mem.bestLeg > 0 },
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
// Lots are worked out here from wins and scenes heard. profile.lots, and what the core thinks of the ending, are ignored.
export function factsFor(mem, profile = {}, v = null, x = {}) {
  const zero = emptyFacts();
  const ended = isHome(mem);
  const f = {
    ...zero,
    runs: profile.runs || 0, wins: profile.wins || 0, losses: (profile.runs || 0) - (profile.wins || 0),
    winStreak: mem.winStreak, lossStreak: mem.lossStreak, bestLeg: mem.bestLeg,
    met: [...new Set([...(profile.backers || []), ...mem.met])], picks: { ...zero.picks, ...mem.picks }, snubs: { ...zero.snubs, ...mem.snubs },
    lotsRegained: lotsHome(profile.wins || 0, mem.seen, ended), endingSeen: ended, seen: mem.seen, lastRun: mem.lastRun,
    now: v ? nowFacts(v, x) : null,
  };
  for (const b of BACKER_IDS) f.favour[b] = warmth(f.picks[b]);
  return f;
}
