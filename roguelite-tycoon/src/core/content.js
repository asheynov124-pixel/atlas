// Content tables and every tunable number. No logic beyond tiny rule hooks (same shape as perks).
import { rnd } from './rng.js';

export const TUNE = {
  tick: 50,
  tapMs: 140,            // shorter than this is a tap
  msPerRing: 320,
  slideMs: 260,          // next bottle slides in
  sweepMs: 900,          // after a crack
  snap: 0.1,             // a ring counts this much early
  window: 0.27,          // honest, in rings either side of the line
  trueWindow: 0.095,
  tellMs: 420,
  gainHonest: 1, gainTrue: 2, gainDare: 3,
  lossPerRing: 0.12, comeBack: 0.85, brimX: 2, backEvery: 10, crackShare: 0.35,
  stay: 0.25,             // half go home at each toll
  milestones: [10, 25, 50, 75, 100, 125, 150, 175, 200, 250, 300, 350, 400, 450, 500, 600, 700, 800, 900, 1000],
  handPay: 1,            // a Hand's sale = ware worth x its grip x this
  shelfPlaces: 3, shelfMs: 12000, shelfCap: 2,
  debtOffer: 0.5, debtCosts: 0.75, debtGrowth: 1.5, loansPerLeg: 3,
  lamps: 3, lampGrace: 40000, mercyMs: 15000, mercyCost: 3,
  pearlEveryMs: 10000, pearlMax: 6, skipPearls: 2, gildCost: 5,
  waitMs: 3000,
  refuseMs: 40000,
};

// value: what one is worth in the stall. cost: the first one. g: how fast the price climbs.
// cycle: a Hand's round trip. grip: how much of the ware's worth one round trip sells. hire: price of its Hand. room: rings between the brim and the crack.
export const WARES = [
  { id: 'breath',   name: 'A Breath on a Window', cost: 120,      g: 1.5, value: 1,      cycle: 1500,  grip: 0.35, hire: 240,     climb: 'even',   room: 0.80, tell: 'hairline', blurb: 'Somebody leaned in close, once.' },
  { id: 'frost',    name: 'First Frost',          cost: 5000,     g: 1.25, value: 2.5,      cycle: 1900,  grip: 0.45, hire: 15000,    climb: 'steps',  room: 0.75, tell: 'crackle',  blurb: 'Still sharp. Mind your fingers.' },
  { id: 'fog',      name: 'A Jar of Fog',         cost: 1e5,    g: 1.18, value: 10,     cycle: 2300,  grip: 0.6, hire: 5e5,    climb: 'late',   room: 0.70, tell: 'still',    blurb: 'You will not see it working.' },
  { id: 'thunder',  name: 'Thunder',              cost: 2e6,  g: 1.16, value: 130,  cycle: 2700,  grip: 0.8, hire: 1.2e7,  climb: 'surge',  room: 0.62, tell: 'flash3',   blurb: 'Flashes three times. Then it goes.' },
  { id: 'august',   name: 'A Whole August',       cost: 4e7,    g: 1.15, value: 3100,  cycle: 3100,  grip: 1.1, hire: 2.8e8,  climb: 'early',  room: 0.80, tell: 'shimmer',  blurb: 'Wasps included.' },
  { id: 'kiss',     name: 'Somebody\'s First Kiss', cost: 1.5e9, g: 1.15, value: 1.5e5,   cycle: 3500,  grip: 1.4, hire: 1.2e10,  climb: 'heart',  room: 0.66, tell: 'heartbeat', blurb: 'They will not miss it. They will miss it.' },
  { id: 'shadow',   name: 'A King\'s Shadow',     cost: 1.2e11,    g: 1.15, value: 1.6e7,    cycle: 3900,  grip: 1.7, hire: 9.6e11,    climb: 'linger', room: 0.60, tell: 'stretch',  blurb: 'He has not looked down yet.' },
  { id: 'birthday', name: 'A Birthday',           cost: 2.2e13, g: 1.15, value: 4.4e9,  cycle: 4300,  grip: 2, hire: 1.8e14, climb: 'song',   room: 0.72, tell: 'tune',     blurb: 'Hums a tune. Breaks if it gets to the end.' },
  { id: 'blue',     name: 'The Colour Blue',      cost: 1.4e16,   g: 1.15, value: 4.7e12, cycle: 4700,  grip: 2.3, hire: 1.1e17, climb: 'even',   room: 0.55, tell: 'drain',    blurb: 'The sky is going to notice.' },
  { id: 'sea',      name: 'The Sea',              cost: 2.5e19,   g: 1.15, value: 1.7e16,   cycle: 5200, grip: 2.6, hire: 2e20, climb: 'swell',  room: 0.68, tell: 'pull',     blurb: 'All of it. She is holding it for you.' },
];

// How the fill rises: u is time in ring-lengths, returns rings. Must rise all the way.
const TAU = Math.PI * 2;
export const CLIMBS = {
  even:   u => u,
  steps:  u => u - 0.55 / TAU * Math.sin(TAU * u),               // rests on each ring
  late:   u => (u < 6 ? 6 * Math.pow(u / 6, 1.3) : 6 + (u - 6) * 1.3),
  surge:  u => u + 0.5 / TAU * Math.sin(TAU * u),                // jumps past each ring
  early:  u => (u < 6 ? 6 * Math.pow(u / 6, 0.8) : 6 + (u - 6) * 0.8),
  heart:  u => u - 0.6 / (TAU * 2) * Math.sin(TAU * 2 * u),      // beats twice a ring
  linger: u => (u < 3 ? u * 1.25 : u < 4.5 ? 3.75 + (u - 3) * 0.5 : 4.5 + (u - 4.5)),
  song:   u => u - 0.7 / (TAU / 2) * Math.sin(TAU / 2 * u) * 0.5,
  swell:  u => u + 0.32 * Math.sin(Math.PI * u / 3),
};

export const BACKERS = [
  { id: 'brack',  name: 'Brack',            style: 'POUR',     colour: 'storm',   line: 'Small weather! Hold it till it hurts.',              sulk: 'Fine. Sell tidy little drinks, then.' },
  { id: 'lees',   name: 'Grandmother Lees', style: 'SHELF',    colour: 'cellar',  line: 'Everyone who sells young regrets it, dear.',         sulk: 'No matter. I shall outlive the grudge.' },
  { id: 'pimodd', name: 'Pim and Odd',      style: 'CROWD',    colour: 'brass',   line: 'Lovely stall! Horrible stall! Where is everyone?',   sulk: 'We are not hurt! He is hurt! Tell him to stop!' },
  { id: 'crake',  name: 'Crake',            style: 'BREAKING', colour: 'window',  line: 'You dropped one. Would you do it again, slower?',    sulk: 'Unbroken. How very sad for you.' },
  { id: 'tam',    name: 'Tam Nobody',       style: 'DEBT',     colour: 'bone',    line: 'Take what you like. I have left something out.',     sulk: 'Quite all right. I have already forgotten my face.' },
  { id: 'oriel',  name: 'Oriel',            style: 'HANDS',    colour: 'moth',    line: 'Do it once, beautifully. Then we never need to again.', sulk: 'I will remember this. I remember all of them.' },
  { id: 'hare',   name: 'The Hare',         style: 'WAGERS',   colour: 'silver',  line: 'I will tell you the odds. You will hate them.',      sulk: 'You wound me. Ten to one you come back.' },
];

export const LEGS = [
  { dur: 60000,  toll: 1000 },
  { dur: 75000,  toll: 16000 },
  { dur: 80000,  toll: 2e5 },
  { dur: 90000,  toll: 2.5e6,    boss: 1 },
  { dur: 85000,  toll: 4e7 },
  { dur: 90000,  toll: 6.3e8 },
  { dur: 90000,  toll: 1.3e10 },
  { dur: 100000, toll: 1e12,   boss: 2 },
  { dur: 90000,  toll: 1e14 },
  { dur: 95000,  toll: 4e16 },
  { dur: 95000,  toll: 5e19 },
  { dur: 110000, toll: 2.5e22,   boss: 3 },
];

export const WEATHERS = [
  { id: 'fog', name: 'Sea Fog', text: 'The gold line is hidden, but the brim pays triple.',
    hooks: { lineFor(c, e) { e.hidden = true; }, saleMult(c, e) { if (e.src === 'thumb' && e.ringN >= c.s.rings) e.mult(3, 'Fog'); } } },
  { id: 'north', name: 'North Wind', text: 'The crowd slowly blows away, but Hands work twice as fast.',
    hooks: { handCycle(c, e) { e.ms /= 2; }, onTick(c) { c.me.n = (c.me.n || 0) + 1; if (c.me.n % 50 === 0 && c.s.crowd > 4) c.h.crowd(-Math.ceil(c.s.crowd * 0.03), 'weather'); } } },
  { id: 'glass', name: 'Flat Calm', text: 'Nothing moves. The glass fills at half speed and every honest pour brings two.',
    hooks: { ringRate(c, e) { e.rate *= 0.6; }, crowdGain(c, e) { if (e.sale) e.n *= 2; } } },
  { id: 'hail', name: 'Hail', text: 'Bottles crack almost at the brim, but a crack scares nobody.',
    hooks: { crackAt(c, e) { e.at = Math.min(e.at, e.rings + 0.35); }, onCrack(c, e) { e.free = true; } } },
  { id: 'warm', name: 'Warm Wind', text: 'Everyone is thirsty: nobody asks for less than three rings.',
    hooks: { lineFor(c, e) { if (e.line) e.line = Math.min(c.s.rings, Math.max(e.line, Math.min(3, c.s.rings))); } } },
  { id: 'two', name: 'Two Moons', text: 'One of them is lying. The toll is a third lighter and the time is a third shorter.',
    hooks: { tollDue(c, e) { e.due *= 0.67; }, onLegStart(c) { c.s.leg.dur *= 0.67; } } },
  { id: 'sand', name: 'Singing Sand', text: 'Every third sale you make is heard down the beach and pays triple.',
    hooks: { saleMult(c, e) { if (e.src === 'thumb' && (c.me.n || 0) % 3 === 2) e.mult(3, 'Singing Sand'); }, afterSale(c, e) { if (e.src === 'thumb') c.me.n = (c.me.n || 0) + 1; } } },
  { id: 'dares', name: 'A Bold Night', text: 'Half the crowd will not name a measure. They only raise an eyebrow.',
    hooks: { lineFor(c, e) { if (c.h.rng() < 0.4) { e.line = null; e.kind = 'dare'; } } } },
];

export const VESSELS = [
  { id: 'errand',  name: 'The Errand Girl',  text: 'A plain bottle and a coin. Six rings, no surprises.', sand: 0, rings: 6, base: 2, first: 1, msPerRing: 320 },
  { id: 'thimble', name: 'The Thimble Boy',  text: 'A glass with two rings that fills in a blink. They are worth 2 and 10.', sand: 60, rings: 2, base: 5, first: 2, msPerRing: 260 },
  { id: 'clerk',   name: 'The Drowned Clerk', text: 'Starts deep in debt, with a little of it still in his pocket, and may borrow from the first minute.', sand: 90, rings: 6, base: 2, first: 1, msPerRing: 320, start: { debt: 4e5, money: 120 } },
  { id: 'diver',   name: 'The Bell-Diver',   text: 'A great urn with twelve slow rings, eight seconds to the brim. Each is worth half as much again as the last.', sand: 140, rings: 12, base: 1.5, first: 3, msPerRing: 620 },
  { id: 'glass',   name: 'The Glass-Eater',  text: 'The bottle is already cracked. It breaks just past the fifth ring, and a break pays half.', sand: 200, rings: 6, base: 2, first: 1, msPerRing: 300,
    hooks: { crackAt(c, e) { e.at = Math.min(e.at, e.rings - 0.45); },
      lineFor(c, e) { if (e.line > 5) e.line = 5; },
      onCrack(c, e) { e.share *= 0.5; c.h.money(e.value * 0.5, 'perk'); } } },
];

// Spring Tides: each adds one rule and keeps all the ones before it.
export const TIDES = [
  { n: 1, id: 'glance', name: 'The Glance', text: 'Halfway through each stretch the Moon takes a tenth of what you are holding.',
    hooks: { onTick(c) { const l = c.s.leg; if (!c.me['l' + l.i] && l.used >= l.dur / 2) { c.me['l' + l.i] = 1; c.s.money *= 0.9; c.h.emit('say', { who: 'moon', line: 'Just a taste.' }); } } } },
  { n: 2, id: 'thin', name: 'Thin Glass', text: 'The glass breaks sooner past the brim.', hooks: { crackAt(c, e) { e.at -= 0.15; } } },
  { n: 3, id: 'lamps', name: 'Two Lamps', text: 'You begin with two lamps.' },
  { n: 4, id: 'polite', name: 'Good Manners', text: 'Nobody dares you any more. Everyone has a measure.', hooks: { lineFor(c, e) { if (e.kind === 'dare') { e.line = 2; e.kind = 'plain'; } } } },
  { n: 5, id: 'homesick', name: 'Homesick', text: 'Two in three go home at each toll, not half.', hooks: { goHome(c, e) { e.stay = Math.min(e.stay, 0.34); } } },
  { n: 6, id: 'squall', name: 'Squalls', text: 'Every boss brings its own weather.' },
  { n: 7, id: 'tired', name: 'Tired Hands', text: 'Hands stop when you have not poured an honest one for ten seconds.',
    hooks: { handCycle(c, e) { if (c.s.t - (c.s.lastHonest || 0) > 10000) e.ms *= 1000; } } },
  { n: 8, id: 'short', name: 'Short Sight', text: 'You can see only one row down the lane.' },
  { n: 9, id: 'pair', name: 'Mean Tables', text: 'Backers lay out two perks, not three.', hooks: { draftCards(c, e) { e.n = Math.min(e.n, 2); } } },
  { n: 10, id: 'blind', name: 'Mumblers', text: 'Every fifth customer mumbles, and you cannot see their line.', hooks: { lineFor(c, e) { if (e.seq % 5 === 4) e.hidden = true; } } },
  { n: 11, id: 'pairs', name: 'Bad Company', text: 'The third boss brings the first one back with it.' },
  { n: 12, id: 'audit', name: 'The Moon Counts', text: 'In the last twenty seconds of a boss, only what your own thumb sells is paid.',
    hooks: { salePrice(c, e) { const l = c.s.leg; if (c.s.boss && e.src !== 'thumb' && l.dur - l.used < 20000) e.total = 0; } } },
];
export { rnd };
