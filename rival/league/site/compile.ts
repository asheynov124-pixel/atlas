// node site/compile.ts   the league's own records -> site/league.json (shape: DATA.md). LEAGUE_DATA=<dir> compiles a rehearsal instead.
// Nothing here is typed in by hand except names, creeds and the coaches' beliefs. Every number that reaches a sentence goes through Facts,
// which stores where it came from; test/compile.test.ts works each one out again from the records.
import fs from 'node:fs'; import path from 'node:path';
import * as C from '../engine/core.ts'; import * as V from './view.ts'; import { play } from '../engine/match.ts'; import { SandboxedBot } from '../engine/sandbox.ts';

// ---- small tables to edit ----
type Card = { name: string; title: string; kind: 'coach' | 'evolved' | 'exploiter' | 'house'; creed: string };
const CARDS: Record<string, Card> = {
  hearth: { name: 'Hearth', title: 'the Compounder', kind: 'coach', creed: 'Own a little, make it grow, and let growth do the rest.' },
  meridian: { name: 'Meridian', title: 'the Land-grabber', kind: 'coach', creed: 'Take the ground first. Fill it later.' },
  foresight: { name: 'Foresight', title: 'the Planner', kind: 'coach', creed: 'Look ahead before every move.' },
  famine: { name: 'Famine', title: 'the Starver', kind: 'coach', creed: 'You need not be rich, only richer. Starve the other side.' },
  allin: { name: 'All In', title: 'the One-street Gambler', kind: 'coach', creed: 'Put everything on one street.' },
  actuary: { name: 'Actuary', title: 'the Statistician', kind: 'coach', creed: 'Measure everything, then play the odds.' },
  mirror: { name: 'Mirror', title: 'the Counterpuncher', kind: 'coach', creed: 'Watch the rival, then answer.' },
  feral: { name: 'Feral', title: 'raised by nobody', kind: 'evolved', creed: 'It has no creed. It was bred from random noise and nobody taught it anything.' },
  steady: { name: 'Steady', title: 'the house metronome', kind: 'house', creed: 'The same balanced orders every day.' },
  reader: { name: 'Reader', title: 'the house regular', kind: 'house', creed: 'Follows the calendar: build early, improve late.' },
  dice: { name: 'Dice', title: 'the house gambler', kind: 'house', creed: 'New random orders every day.' },
};
// Exploiters (bots built to beat one rival) and strays (odd winners from the wild): give them a name here, or a plain one is made up from the record.
const EXPLOITERS: Record<string, Partial<Card>> = {};
const STRAYS: Record<string, { name?: string; title?: string }> = {};
// What each coach believed and what changed, paraphrased from its own notes. Only for coaches that left notes. `version`: the version the note explains.
const BELIEFS: { family: string; version: number; text: string }[] = [
  { family: 'actuary', version: 1, text: "Actuary's coach had tried holding one fixed liking for Theatres all match and lost every test game, at every setting it tried. Its belief since then: timing is everything." },
];

// ---- records ----
const root = path.resolve(import.meta.dirname, '..'), P = (...x: string[]) => path.join(root, ...x), home = P('data', C.CORE_VERSION);
const dir = process.env.LEAGUE_DATA ?? home, out = process.env.LEAGUE_OUT ?? P('site', 'league.json'), wild = process.env.LEAGUE_WILD ?? P('evolved'); const LIMIT = 2.45e6;
const J = (f: string, d: any = null) => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : d;
const warn = (...x: any[]) => console.log('WARNING', ...x);
const reg = J(path.join(dir, 'registry.json')); if (!reg?.rounds.length) { console.log('No ranked rounds in ' + dir + ' yet. Nothing written.'); process.exit(1); }
const style: Record<string, { n: number; sum: number[] }> = J(path.join(dir, 'style.json'), {}), alltime: any[] = J(path.join(dir, 'alltime.json'), []), final = J(path.join(dir, 'final.json')), practice = J(P('practice', 'registry.json'));
interface Game { round: number; a: string; b: string; seed: number; winner: number; sa: number; sb: number; reason: string; hash: string; flips: number; hole: number; days: number; last: number }
const games: Game[] = fs.readFileSync(path.join(dir, 'games.ndjson'), 'utf8').trim().split('\n').map((l) => { const g = JSON.parse(l); return { round: g[0], a: g[1], b: g[2], seed: g[3], winner: g[4], sa: g[5], sb: g[6], reason: g[7], hash: g[8], flips: g[9], hole: g[10], days: g[11], last: g[12] }; });
const progress = fs.existsSync(path.join(wild, 'progress.ndjson')) ? fs.readFileSync(path.join(wild, 'progress.ndjson'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
const last = reg.rounds[reg.rounds.length - 1], table: any[] = last.table, field: string[] = table.map((r) => r.id);
const fam = (id: string): string => reg.entrants[id].family, ver = (id: string) => +id.slice(id.lastIndexOf('.v') + 2);
const eloOf = new Map<string, number>(alltime.map((r) => [r.id, r.elo])); const row = (f: string) => table.find((r) => fam(r.id) === f);
const cur = (id: string) => field.includes(id);

// ---- words and numbers ----
const cap = (s: string) => s[0].toUpperCase() + s.slice(1), low = (s: string) => s[0].toLowerCase() + s.slice(1);
const list = (a: string[]) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const fixed = (x: number, d: number) => { const s = x.toFixed(d); return (+s === 0 ? s.replace('-', '') : s).replace(/\B(?=(\d{3})+(?!\d))(?<!\.\d*)/g, ','); };
export const money = (x: number) => { for (const [u, w] of [[1e15, 'quadrillion'], [1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']] as const) if (x >= u * 0.9995) return fixed(x / u, x / u < 9.995 ? 2 : x / u < 99.95 ? 1 : 0) + ' ' + w; return fixed(x, 0); };
/** Every quoted number: [where it comes from, its full value, how it was shown]. */
class Facts { list: [string, number, string][] = [];
  put(k: string, v: number, s: string) { this.list.push([k, +v.toPrecision(12), s]); return s; }
  n(k: string, v: number, d = 0) { return this.put(k, v, fixed(v, d)); } money(k: string, v: number) { return this.put(k, v, money(v)); } pct(k: string, v: number, d = 0) { return this.put(k, 100 * v, fixed(100 * v, d)) + ' percent'; } }
const some = (k: number, one: string, many: string) => k === 1 ? one : many;
const TYPE = ['Kiosk', 'Homes', 'Café', 'Workshop', 'Market', 'Theatre', 'Depot', 'Hotel', 'Tower'], MANY = ['Kiosks', 'Homes', 'Cafés', 'Workshops', 'Markets', 'Theatres', 'Depots', 'Hotels', 'Towers'];

// ---- habits: what a bot measurably does ----
const mean = (id: string, i: number) => { const s = style[id]; return s?.n ? s.sum[i] / s.n : NaN; };
const cashShare = (id: string) => mean(id, 15) / mean(id, 40), aheadShare = (id: string) => mean(id, 14) / mean(id, 40), opened = (id: string) => { let t = 0; for (let i = 0; i < 9; i++) t += mean(id, i); return t; };
interface Habit { key: string; group: string; get: (id: string) => number; floor: number; hi?: [string, string]; lo?: [string, string]; none?: string; say: (id: string, v: number, f: Facts) => string }
const around = (h: Habit, f: Facts, d: number, unit = '') => `the average here is ${f.n('field:' + h.key, avg(h), d)}${unit}`;
const HABITS: Habit[] = [
  ...MANY.map((T, i): Habit => ({ key: 'opened' + i, group: 'type', floor: 1, get: (id) => mean(id, i), hi: [`More ${T} than anyone`, `Heavy on ${T}`], lo: [`Fewer ${T} than anyone`, `Light on ${T}`], none: `Hardly a ${i === 1 ? 'home' : TYPE[i]} in sight`,
    say(id, v, f) { return `It opens ${f.n(`style:${id}:${this.key}`, v, 1)} ${T} a match; ${around(this, f, 1)}.`; } })),
  { key: 'renovations', group: 'reno', floor: 1.5, get: (id) => mean(id, 9), hi: ['Rebuilds more than anyone', 'Forever rebuilding'], lo: ['Rebuilds less than anyone', 'Seldom rebuilds'], say(id, v, f) { return `It turns ${f.n(`style:${id}:${this.key}`, v, 1)} buildings into something else each match; ${around(this, f, 1)}.`; } },
  { key: 'takeovers', group: 'raid', floor: 0.4, get: (id) => mean(id, 10), hi: ['Takes more buildings from its rivals than anyone', 'Buys its rivals out'], none: 'Never takes a building from its rival', say(id, v, f) { return `It takes over ${f.n(`style:${id}:${this.key}`, v, 2)} of its rival's buildings a match; ${around(this, f, 2)}.`; } },
  { key: 'fires', group: 'fire', floor: 0.4, get: (id) => mean(id, 11), hi: ['Burns more than anyone', 'Lets its buildings burn'], say(id, v, f) { return `It has ${f.n(`style:${id}:${this.key}`, v, 2)} fires a match; ${around(this, f, 2)}.`; } },
  { key: 'tiers', group: 'tier', floor: 8, get: (id) => mean(id, 12), hi: ['Improves its buildings more than anyone', 'Keeps improving what it owns'], lo: ['Improves its buildings less than anyone', 'Slow to improve what it owns'], say(id, v, f) { return `Its buildings double their output ${f.n(`style:${id}:${this.key}`, v, 0)} times a match in all; ${around(this, f, 0)}.`; } },
  { key: 'cash', group: 'cash', floor: 0.03, get: cashShare, hi: ['Hoards more cash than anyone', 'Sits on its cash'], lo: ['Holds less cash than anyone', 'Keeps its money working'], say(id, v, f) { return `On an average day its cash in hand is ${f.pct(`style:${id}:${this.key}`, v)} of all it has collected, starting money included; the average here is ${f.pct('field:' + this.key, avg(this))}.`; } },
  { key: 'order9', group: 'new', floor: 0.3, get: (id) => mean(id, 25), hi: ['Always opening something new', 'Would rather build than improve'], lo: ['Improves before it builds', 'Would rather improve than build'], say(id, v, f) { return scale(this, id, v, f, 'Its leaning towards new buildings over better ones'); } },
  { key: 'order10', group: 'cash', floor: 0.3, get: (id) => mean(id, 26), hi: ['Never spends its last coin', 'Keeps money in reserve'], lo: ['Spends to the last coin', 'Keeps little in reserve'], say(id, v, f) { return `Its orders hold back ${f.pct(`style:${id}:reserve`, 0.2 * (v + 1))} of its cash on average; the average here is ${f.pct('field:reserve', 0.2 * (avg(this) + 1))}.`; } },
  { key: 'order11', group: 'wait', floor: 0.3, get: (id) => mean(id, 27), hi: ['The most patient spender', 'Waits before it improves'], lo: ['The least patient spender', 'Improves the moment it can'], say(id, v, f) { return scale(this, id, v, f, 'Its patience before paying for improvements'); } },
  { key: 'order12', group: 'own', floor: 0.3, get: (id) => mean(id, 28), hi: ['Builds shoulder to shoulder', 'Keeps its buildings close together'], lo: ['Scatters its buildings widest', 'Spreads its buildings out'], say(id, v, f) { return scale(this, id, v, f, 'Its liking for plots beside its own buildings'); } },
  { key: 'order13', group: 'near', floor: 0.3, get: (id) => mean(id, 29), hi: ['Crowds its rival hardest', 'Builds up against its rival'], lo: ['Keeps furthest from its rival', 'Keeps away from its rival'], say(id, v, f) { return scale(this, id, v, f, 'Its liking for plots beside the rival'); } },
  { key: 'order14', group: 'calm', floor: 0.4, get: (id) => mean(id, 30), hi: ['Quickest to calm trouble', 'Calms trouble early'], lo: ['Slowest to calm trouble', 'Lets trouble build'], say(id, v, f) { return scale(this, id, v, f, 'Its eagerness to calm trouble early'); } },
];
function scale(h: Habit, id: string, v: number, f: Facts, what: string) { return `${what} averages ${f.n(`style:${id}:${h.key}`, v, 2)} on a scale from -1 to 1; ${around(h, f, 2)}.`; }
const measured = field.filter((id) => style[id]?.n), avg = (h: Habit) => measured.reduce((a, id) => a + h.get(id), 0) / measured.length;
const sd = (h: Habit) => { const m = avg(h); return Math.max(h.floor, Math.sqrt(measured.reduce((a, id) => a + (h.get(id) - m) ** 2, 0) / measured.length)); };
const strange = (id: string) => HABITS.map((h) => ({ h, v: h.get(id), z: (h.get(id) - avg(h)) / sd(h) })).filter((x) => Number.isFinite(x.z) && (x.z > 0 ? x.h.hi : x.h.lo || x.h.none && x.v < 0.05)).sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
const oddness = (id: string) => Math.sqrt(HABITS.reduce((a, h) => a + ((h.get(id) - avg(h)) / sd(h)) ** 2, 0));
function phrase(x: { h: Habit; v: number; z: number }, id: string) { const o = measured.filter((i) => i !== id).map((i) => x.h.get(i)); if (x.z < 0 && x.h.none && x.v < 0.05) return x.h.none; const w = x.z > 0 ? x.h.hi! : x.h.lo ?? [x.h.none!, x.h.none!]; return (x.z > 0 ? o.every((y) => y < x.v) : o.every((y) => y > x.v)) ? w[0] : w[1]; }
const pctile = (get: (id: string) => number, id: string) => { const o = measured.filter((i) => i !== id), v = get(id); return +(o.reduce((a, i) => a + (get(i) < v ? 1 : get(i) === v ? 0.5 : 0), 0) / Math.max(1, o.length)).toFixed(3); };
const TRAITS: { label: string; key: string; get: (id: string) => number; text: (s: string) => string; d: number; pct?: boolean }[] = [
  { label: 'Builder', key: 'buildings', get: opened, d: 1, text: (s) => `Opens ${s} buildings a match` },
  { label: 'Improver', key: 'tiers', get: (id) => mean(id, 12), d: 0, text: (s) => `Doubles a building's output ${s} times a match` },
  { label: 'Rebuilder', key: 'renovations', get: (id) => mean(id, 9), d: 1, text: (s) => `Turns ${s} buildings a match into something else` },
  { label: 'Raider', key: 'takeovers', get: (id) => mean(id, 10), d: 2, text: (s) => `Takes over ${s} of its rival's buildings a match` },
  { label: 'Saver', key: 'cash', get: cashShare, d: 0, pct: true, text: (s) => `Holds cash worth ${s} of all it has collected, starting money included` },
  { label: 'Front-runner', key: 'ahead', get: aheadShare, d: 0, pct: true, text: (s) => `Has collected more than its rival on ${s} of days` },
];
const place = (k: number, n: number) => k === 1 ? 'the most here' : k === n ? 'the least here' : null;

// ---- who is who ----
const families = [...new Set(field.map(fam))].filter((f) => row(f));
function card(f: string): Card {
  if (CARDS[f]) return CARDS[f]; const id = field.find((i) => fam(i) === f)!;
  if (/^stray/.test(f)) { const s = STRAYS[f] ?? {}, t = strayTitle((i) => mean(id, i)); return { name: s.name ?? 'Stray ' + f.replace(/\D/g, ''), title: s.title ?? t, kind: 'evolved', creed: 'It has no creed. It was kept because it won in a way nothing else did.' }; }
  const e = EXPLOITERS[f] ?? {}; return { name: e.name ?? cap(f.replace(/[-_]/g, ' ')), title: e.title ?? 'the Spoiler', kind: 'exploiter', creed: e.creed ?? 'Built to find one weakness and use it.' };
}
function strayTitle(get: (i: number) => number) { let b = 0, bz = -9; for (let i = 0; i < 9; i++) { const h = HABITS[i], z = (get(i) - avg(h)) / sd(h); if (z > bz) { bz = z; b = i; } } return ['the Kiosk keeper', 'the Home builder', 'the Café owner', 'the Workshop owner', 'the Market trader', 'the Theatre owner', 'the Depot hand', 'the Hotel keeper', 'the Tower builder'][b]; }
const nameOf = (id: string) => { const n = card(fam(id)).name; return cur(id) ? n : `${n} (version ${ver(id)})`; };
const isHouse = (id: string) => card(fam(id)).kind === 'house';

// ---- replays ----
const src = (id: string) => { for (const f of [path.join(dir, 'versions', id + '.js'), P(reg.entrants[id].file)]) if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8'); return null; };
const bots = new Map<string, SandboxedBot>(); const seat = (id: string, k: number) => { const key = k + id; let b = bots.get(key); if (!b) { const s = src(id); if (!s) throw new Error('no code kept for ' + id); bots.set(key, b = new SandboxedBot(id, s)); } return b; };
let dropped = 0; const drop = (g: any, why: string) => { dropped++; warn(`DROPPED ${g.a} against ${g.b}, map ${g.seed}: ${why}`); return null; };
interface Tale { g: Game; acts: number[][][]; score: number[]; curve: number[][]; income: number[][]; led: number[][]; news: V.News[]; turn: number }
const told = new Map<string, Tale | null>();
/** Plays the match again, then replays the orders on the studio's own core. Both must end in the recorded state. */
function tell(g: Game): Tale | null {
  const key = [g.a, g.b, g.seed, g.round].join(); if (told.has(key)) return told.get(key)!; let t: Tale | null = null;
  try { const f = play(seat(g.a, 0), seat(g.b, 1), g.seed, { record: true }); t = g.hash && f.hash !== g.hash ? drop(g, `played again it ended in ${f.hash}, the record says ${g.hash}`) : follow({ ...g, hash: f.hash }, f.acts!); } catch (e: any) { t = drop(g, e.message); }
  told.set(key, t); return t;
}
function follow(g: Game, acts: number[][][]): Tale | null {
  const s = V.start(g.seed), curve: number[][] = [], income: number[][] = [], led: number[][] = [], news: V.News[] = [];
  for (const [a, b] of acts) { news.push(...V.advance(s, a, b)); const v = V.view(s); curve.push(v.earned); income.push(v.income); led.push(v.districtsLed); }
  if (V.hash(s) !== g.hash) return drop(g, `the studio's city ended in ${V.hash(s)}, expected ${g.hash}`);
  const r = V.result(s); if (!r.over || r.winner !== g.winner || r.day !== g.days) return drop(g, 'the result differs from the record');
  let turn = 0; if (g.winner >= 0) curve.forEach((c, d) => { if (c[g.winner] < c[1 - g.winner]) turn = d + 1; });
  return { g, acts, score: [...curve[curve.length - 1]], curve, income, led, news, turn };
}
const count = (t: Tale, kind: V.News['kind'], side: number, from: number, to: number, type = -1) => t.news.filter((n) => n.kind === kind && n.side === side && n.day >= from && n.day <= to && (type < 0 || n.type === type)).length;
/** The turning point: the last day the winner had collected less than the loser, and what the city did around it. */
function turning(t: Tale, f: Facts): string {
  const w = t.g.winner, l = 1 - w, W = nameOf([t.g.a, t.g.b][w]), L = nameOf([t.g.a, t.g.b][l]), D = t.g.days, d = t.turn; if (w < 0) return 'Neither side finished ahead.';
  if (d === 0) return `${W} was never behind in money collected.`;
  const [x1, x2] = pair(f, `earn:${w}:${d}`, t.curve[d - 1][w], `earn:${l}:${d}`, t.curve[d - 1][l]); if (d === D) return `${W} was still behind in money when it ended: ${x1} against ${x2}. It won by holding ${f.n(`led:${w}:${D}`, t.led[D - 1][w])} of the 8 districts.`;
  let x = `Day ${f.n('turn', d)} was the last day ${W} was behind, with ${x1} collected against ${x2}.`;
  let c = d; while (c > 1 && t.income[c - 2][w] > t.income[c - 2][l]) c--; const [iw, il] = [t.income[d - 1][w], t.income[d - 1][l]];
  if (iw > il) { const much = iw / il > 1.02 ? `, and by then its income was ${ratio(f, `income:${d}:${w}`, iw / il)} as large` : ''; x += c === 1 && d > 1 ? ` It had been earning more per second from the first day${much}.` : c < d ? ` It had been earning more per second since day ${f.n('faster', c)}${much}.` : ` That same day it began to earn more per second than ${L}.`; }
  const a = Math.max(1, d - 2), b = Math.min(D, d + 2), bits: string[] = []; const tk = count(t, 'takeover', w, a, b), lost = count(t, 'takeover', l, a, b), fr = count(t, 'fire', l, a, b), nt = Array.from({ length: 9 }, (_, k) => [k, count(t, 'built', w, a, b, k)]).sort((p, q) => q[1] - p[1]), gr = count(t, 'grew', w, a, b);
  if (tk) bits.push(`took over ${f.n(`takeover:${w}:${a}:${b}`, tk)} of ${L}'s buildings`); if (nt[0][1] > 0) bits.push(`opened ${f.n(`built:${w}:${a}:${b}:${nt[0][0]}`, nt[0][1])} ${nt[0][1] === 1 ? TYPE[nt[0][0]] : MANY[nt[0][0]]}`); if (gr) bits.push(`doubled a building's output ${f.n(`grew:${w}:${a}:${b}`, gr)} ${some(gr, 'time', 'times')}`);
  if (bits.length) x += ` Between day ${f.n('from', a)} and day ${f.n('to', b)} it ${list(bits)}.`; if (fr) x += ` ${L} had ${f.n(`fire:${l}:${a}:${b}`, fr)} ${some(fr, 'fire', 'fires')} in the same days.`; else if (lost && !tk) x += ` ${L} took ${f.n(`takeover:${l}:${a}:${b}`, lost)} of its buildings in the same days.`;
  return x;
}
/** Two sums side by side, with enough digits to tell them apart. */
function pair(f: Facts, ka: string, a: number, kb: string, b: number): [string, string] { let x = money(a), y = money(b); if (a !== b) for (let d = 2; x === y && d < 9; d++) { const u = a >= 1e15 ? 1e15 : a >= 1e12 ? 1e12 : a >= 1e9 ? 1e9 : a >= 1e6 ? 1e6 : 1; const w = money(a).split(' ')[1]; x = fixed(a / u, d) + (w ? ' ' + w : ''); y = fixed(b / u, d) + (w ? ' ' + w : ''); } return [f.put(ka, a, x), f.put(kb, b, y)]; }
const ratio = (f: Facts, k: string, r: number) => `${f.n('ratio:' + k, r, r < 10 ? 2 : 0)} times`;
const ending = (t: Tale, f: Facts) => { const w = t.g.winner, l = 1 - w, W = nameOf([t.g.a, t.g.b][w]), D = t.g.days; return t.g.reason === 'districts' ? `${W} ended it on day ${f.n('days', D)} by leading ${f.n(`led:${w}:${D}`, t.led[D - 1][w])} of the 8 districts for 3 days running.` : (([a, b]) => `${W} finished with ${a} collected against ${b}.`)(pair(f, `earn:${w}:${D}`, t.score[w], `earn:${l}:${D}`, t.score[l])); };
interface Match { id: string; title: string; blurb: string; tags: string[]; round: number; a: string; b: string; aName: string; bName: string; aVersion: number; bVersion: number; seed: number; winner: number; score: number[]; reason: string; turnDay: number; turnText: string; days: number; hash: string; curve: number[][]; acts: number[][][]; facts: Facts['list'] }
const matches: Match[] = []; const idOf = (g: Game) => `r${g.round}-${g.a.replace('.', '')}-${g.b.replace('.', '')}-${(g.seed >>> 0).toString(36)}`; const used = new Set<string>();
function add(t: Tale, tag: string, title: (f: Facts) => string, blurb: (f: Facts) => string): string {
  const g = t.g, id = idOf(g), had = matches.find((m) => m.id === id); if (had) { if (!had.tags.includes(tag)) had.tags.push(tag); return id; }
  const f = new Facts(), end = ending(t, f), ti = title(f), bl = `${blurb(f)} ${end}`.trim(); used.add(id);
  matches.push({ id, title: ti, blurb: bl, tags: [tag], round: g.round, a: fam(g.a), b: fam(g.b), aName: nameOf(g.a), bName: nameOf(g.b), aVersion: ver(g.a), bVersion: ver(g.b), seed: g.seed, winner: g.winner, score: t.score, reason: g.reason, turnDay: t.turn, turnText: turning(t, f), days: g.days, hash: g.hash, curve: t.curve.map((c) => c.map((x) => +x.toPrecision(8))), acts: t.acts, facts: f.list }); return id;
}

// ---- the great matches ----
const fair = games.filter((g) => g.winner >= 0 && (g.reason === 'money' || g.reason === 'districts')); const win = (g: Game) => [g.a, g.b][g.winner], lose = (g: Game) => [g.a, g.b][1 - g.winner], gap = (g: Game) => Math.abs(g.sa - g.sb) / Math.max(g.sa, g.sb, 1), sw = (g: Game) => [g.sa, g.sb][g.winner], sl = (g: Game) => [g.sa, g.sb][1 - g.winner];
const real = fair.filter((g) => !isHouse(g.a) && !isHouse(g.b)), pool = real.length > 30 ? real : fair, E = (id: string) => eloOf.get(id) ?? 1500, class_ = (g: Game) => (E(g.a) + E(g.b)) / 2;
const first = (c: Game[], n = 12) => { for (const g of c.slice(0, n)) { if (used.has(idOf(g))) continue; const t = tell(g); if (t) return t; } return null; };
const headline = families.map((f) => row(f)).sort((a, b) => b.elo - a.elo), leader = fam(headline[0].id);
// The last finished final decides, but only while it still covers the table: its winner must be the version playing now, and nobody who arrived later, or whose rating overlaps, may be missing from it.
const done = (final?.finals ?? []).filter((x: any) => x?.status === 'done').at(-1) ?? null, won: string | null = done?.champion ?? null, wonRow = won ? table.find((r) => r.id === won) : null;
const roundAt = (n: number) => Date.parse(reg.rounds.find((r: any) => r.round === n)?.at ?? 0), missing = done ? field.filter((i) => !done.ids.includes(i) && !isHouse(i) && (roundAt(reg.entrants[i].round) > Date.parse(done.finishedAt) || wonRow && table.find((r) => r.id === i).hi >= wonRow.lo)) : [];
const champReal = !!wonRow && !missing.length, champFam = champReal ? fam(won!) : leader; const champId = row(champFam)?.id ?? headline[0].id, champName = card(champFam).name, champWord = champReal ? 'the champion' : 'the leader of the table';
{ // comeback: deepest hole from day 15 on, so that a few coins on day 2 do not count
  let best: any = null; for (const g of [...pool].sort((a, b) => b.hole - a.hole || b.last - a.last).slice(0, 60)) { const t = tell(g); if (!t || g.reason !== 'money') continue; t.curve.forEach((c, d) => { if (d < 14) return; const r = c[g.winner] / c[1 - g.winner]; if (!best || r < best.r) best = { r, d: d + 1, t }; }); }
  if (best && best.r < 0.95) { const { t, d, r } = best, w = t.g.winner, k = `share:${w}:${d}`; add(t, 'comeback', (f) => `Down to ${f.put(k, 100 * r, fixed(100 * r, 0))} cents on the dollar`, (f) => `On day ${f.n('day', d)} ${nameOf(win(t.g))} had collected ${f.put(k, 100 * r, fixed(100 * r, 0))} cents for every dollar ${nameOf(lose(t.g))} had. It still won.`); } }
{ const top = Math.max(...fair.map((g) => g.flips)), t = first([...pool].sort((a, b) => b.flips - a.flips || class_(b) - class_(a))); if (t) add(t, 'lead changes', (f) => `The lead changes hands ${f.n('flips', t.g.flips)} times`, () => `${nameOf(t.g.a)} and ${nameOf(t.g.b)} could not shake each other off.${t.g.flips === top ? ' No ranked game had more changes of leader.' : ''}`); }
{ const c = pool.filter((g) => g.reason === 'money').sort((a, b) => gap(a) - gap(b)), top = Math.min(...fair.filter((g) => g.reason === 'money').map(gap)), t = first(c); if (t) { const m = Math.abs(t.score[0] - t.score[1]) / Math.max(...t.score), p = Math.max(1, Math.min(4, Math.ceil(-Math.log10(m * 100)) + 1)); add(t, 'photo finish', (f) => `Settled by ${f.pct('margin', m, p)}`, (f) => `After ${f.n('days', t.g.days)} days ${nameOf(win(t.g))} and ${nameOf(lose(t.g))} were ${f.money('apart', Math.abs(t.score[0] - t.score[1]))} apart.${gap(t.g) === top ? ' It was the closest ranked game of all.' : ''}`); } }
{ const c = fair.filter((g) => E(lose(g)) > E(win(g)) + 100 && !isHouse(lose(g))).sort((a, b) => (E(lose(b)) - E(win(b))) - (E(lose(a)) - E(win(a)))), t = first(c); if (t) { const [w, l] = [win(t.g), lose(t.g)]; add(t, 'upset', () => `${nameOf(w)} beats ${nameOf(l)}`, (f) => `${t.g === c[0] || idOf(t.g) === idOf(c[0]) ? 'The biggest upset on record: ' : ''}${nameOf(w)} is rated ${f.n('elo:' + w, E(w))} and ${nameOf(l)} ${f.n('elo:' + l, E(l))}.`); } }
{ const all = fair.filter((g) => g.reason === 'districts').sort((a, b) => a.days - b.days || class_(b) - class_(a)), c = all.filter((g) => !isHouse(win(g)) && !/^dice/.test(lose(g))), t = first(c); if (t) add(t, 'district win', (f) => `Over by day ${f.n('days', t.g.days)}`, () => `${nameOf(win(t.g))} did not wait for the final count.${t.g.days === all[0].days ? ' No ranked game ended sooner.' : ''}`); }
function scan(get: (s: number[][]) => number, who: (id: string) => number, max = 160) { // stats are not kept per game, so play a fair sample of the likeliest ones again
  const v = Object.keys(style).filter((i) => reg.entrants[i] && !/^dice/.test(i)).sort((a, b) => who(b) - who(a)).slice(0, 3); let best: Game | null = null, bv = 0; const c = v.flatMap((i) => fair.filter((g) => g.a === i || g.b === i).filter((g) => !/^dice/.test(g.a + ' ' + g.b) && !/ dice/.test(g.a + ' ' + g.b)).sort((a, b) => class_(b) - class_(a)).slice(0, max / v.length)); const seen = new Set<string>();
  for (const g of c) { const k = idOf(g); if (seen.has(k) || used.has(k) || !src(g.a) || !src(g.b)) continue; seen.add(k); const o = play(seat(g.a, 0), seat(g.b, 1), g.seed), x = get(o.stats!); if (o.hash === g.hash && x > bv) { bv = x; best = g; } } return best ? tell(best) : null; }
{ const t = scan((s) => s[0][11] + s[1][11], (i) => mean(i, 11)); if (t) { const D = t.g.days, n = [0, 1].map((k) => count(t, 'fire', k, 1, D)), k = n[0] >= n[1] ? 0 : 1; if (n[0] + n[1] > 1) add(t, 'fire', (f) => `${f.n('fires', n[0] + n[1])} fires in ${f.n('days', D)} days`, (f) => `${nameOf([t.g.a, t.g.b][k])} had ${f.n(`fire:${k}:1:${D}`, n[k])} of them${k === t.g.winner ? ' and won anyway' : ''}. A fire knocks a building back two levels.`); } }
{ const t = scan((s) => s[0][10] + s[1][10], (i) => mean(i, 10)); if (t) { const D = t.g.days, n = [0, 1].map((k) => count(t, 'takeover', k, 1, D)); if (n[0] + n[1] > 1) add(t, 'takeovers', (f) => `${f.n('takeovers', n[0] + n[1])} takeovers in ${f.n('days', D)} days`, (f) => n[0] && n[1] ? `${nameOf(t.g.a)} took ${f.n(`takeover:0:1:${D}`, n[0])} buildings from ${nameOf(t.g.b)} and lost ${f.n(`takeover:1:1:${D}`, n[1])} to it.` : `Every one was made by ${nameOf([t.g.a, t.g.b][n[0] ? 0 : 1])}.`); } }
{ const mine = real.filter((g) => win(g) === champId).sort((a, b) => sw(b) - sw(a)), t = first(mine); if (t) add(t, 'best day', () => `${champName}'s best day`, () => `${t.g === mine[0] ? `The most money ${champWord} has collected in a win over anyone but a house bot.` : `One of the richest wins by ${champWord}.`}`);
  const bad = fair.filter((g) => lose(g) === champId).sort((a, b) => sl(a) / sw(a) - sl(b) / sw(b)), u = first(bad); if (u) add(u, 'worst day', () => `${champName}'s worst day`, (f) => `Even ${champWord} can be beaten: here ${nameOf(win(u.g))} collected ${ratio(f, `score:${u.g.winner}`, sw(u.g) && u.score[u.g.winner] / u.score[1 - u.g.winner])} as much.${idOf(u.g) === idOf(bad[0]) ? ' It is its heaviest defeat on record.' : ''}`); }
{ const odd = [...measured].filter((i) => !isHouse(i)).sort((a, b) => oddness(b) - oddness(a))[0]; if (odd) { const t = first(fair.filter((g) => win(g) === odd).sort((a, b) => E(lose(b)) - E(lose(a)) || b.flips - a.flips)); if (t) { const x = strange(odd)[0]; add(t, 'strangest style', () => `${nameOf(odd)}, the odd one out`, (f) => `No bot here plays less like the others. ${x.h.say(odd, x.v, f)}`); } } }
if (headline.length > 1) { const [p, q] = headline.map((r) => r.id), t = first(fair.filter((g) => new Set([g.a, g.b, p, q]).size === 2).sort((a, b) => b.flips - a.flips || gap(a) - gap(b))); if (t) add(t, 'top of the table', () => `First against second`, () => `${nameOf(p)} and ${nameOf(q)} lead the table. This was the most even of their meetings.`); }
{ const f0 = field.find((i) => fam(i) === 'feral'); const t = f0 ? first(fair.filter((g) => win(g) === f0 && card(fam(lose(g))).kind === 'coach').sort((a, b) => E(lose(b)) - E(lose(a)) || b.flips - a.flips)) : null; if (t) add(t, 'bred against taught', () => `Nobody's child beats ${nameOf(lose(t.g))}`, () => `Feral was bred from random noise. ${nameOf(lose(t.g))} was built by a coach.`); }

// ---- contenders ----
const hist = (f: string) => reg.rounds.flatMap((r: any) => { const i = r.table.findIndex((x: any) => fam(x.id) === f); return i < 0 ? [] : [{ r, i, id: r.table[i].id }]; });
const facts = new Map<string, Facts>();
const contenders = headline.map((r: any) => {
  const id = r.id, f = fam(id), k = card(f), F = new Facts(); const o = table.filter((x) => x.id !== id).map((x) => { const [rate, lo, hi, pairs] = last.cross[id][x.id]; return { id: x.id, fam: fam(x.id), rate, lo, hi, pairs, elo: x.elo }; });
  const vs = Object.fromEntries(o.map((x) => [x.fam, [x.rate, x.lo, x.hi, x.pairs]])); const worst = [...o].sort((a, b) => a.rate - b.rate || b.elo - a.elo)[0], sheep = isHouse(id) ? [] : o.filter((x) => !isHouse(x.id)), best = [...(sheep.length ? sheep : o)].sort((a, b) => b.rate - a.rate || b.elo - a.elo)[0];
  const odd = strange(id), a = odd[0], b = odd.find((x) => x !== a && x.h.group !== a.h.group); const head = a ? phrase(a, id) + (b ? ', ' + low(phrase(b, id)) : '') : 'Too few games to judge';
  const text = [a && a.h.say(id, a.v, F), b && b.h.say(id, b.v, F), `This version has won ${F.n(`wins:${id}`, r.wins)} of ${F.n(`games:${id}`, r.games)} ranked games.`].filter(Boolean).join(' ');
  const n = measured.length, traits = TRAITS.map((t) => { const v = t.get(id), s = t.pct ? F.pct(`style:${id}:${t.key}`, v, t.d) : F.n(`style:${id}:${t.key}`, v, t.d), rank = 1 + measured.filter((i) => t.get(i) > v).length, tied = measured.filter((i) => t.get(i) === v).length > 1, p = tied ? null : place(rank, n); return { label: t.label, value: pctile(t.get, id), text: `${t.text(s)}${p ? ', ' + p : ''}.`, number: +v.toPrecision(6), rank, of: n }; });
  const total = opened(id); const h = hist(f).map(({ r: R, i, id: v }: any, j: number, A: any[]) => { const T = alltime.find((x) => x.id === v) ?? R.table[i]; const was = j ? A[j - 1].id : null; return { round: R.round, elo: T.elo, lo: T.lo, hi: T.hi, rank: i + 1, of: R.table.length, version: ver(v), note: !was ? 'First appearance.' : was === v ? 'Same bot as the round before.' : changed(was, v, F) }; });
  const mine = fair.filter((g) => win(g) === id).sort((p, q) => (E(lose(q)) + 25 * q.flips) - (E(lose(p)) + 25 * p.flips)); let sig: string | null = matches.find((m) => m.a === f && m.winner === 0 && m.aVersion === ver(id) && E(m.b + '.v' + m.bVersion) > E(id) - 50 || m.b === f && m.winner === 1 && m.bVersion === ver(id) && E(m.a + '.v' + m.aVersion) > E(id) - 50)?.id ?? null;
  if (!sig) for (const g of mine.slice(0, 6)) { const t = tell(g); if (t) { sig = add(t, 'signature', () => `${nameOf(id)} beats ${nameOf(lose(g))}`, (q) => `${isHouse(id) || E(lose(g)) < E(id) ? 'One of its best wins' : 'A win over a higher-rated rival'}: ${nameOf(lose(g))} is rated ${q.n('elo:' + lose(g), E(lose(g)))}, ${nameOf(id)} ${q.n('elo:' + id, E(id))}.`); break; } }
  const nem = worst.rate < 0.5 ? `${nameOf(worst.id)} beats it in ${F.pct(`vs:${worst.fam}:${f}`, 1 - worst.rate)} of their games.` : worst.rate === 0.5 ? `It is level with ${nameOf(worst.id)}, its hardest opponent.` : `Nobody beats it more often than not. ${nameOf(worst.id)} comes closest, winning ${F.pct(`vs:${worst.fam}:${f}`, 1 - worst.rate)} of their games.`;
  const prey = best.rate > 0.5 ? `It beats ${nameOf(best.id)} in ${F.pct(`vs:${f}:${best.fam}`, best.rate)} of their games.` : `It has the upper hand over nobody${sheep.length ? ' but house bots' : ''}. ${nameOf(best.id)} is the nearest, at ${F.pct(`vs:${f}:${best.fam}`, best.rate)}.`;
  return { id: f, ...k, version: ver(id), elo: r.elo, lo: r.lo, hi: r.hi, games: r.games, wins: r.wins, draws: r.draws, history: h, profile: { headline: head, text, traits, mix: Array.from({ length: 9 }, (_, i) => +(mean(id, i) / total).toFixed(4)) }, vs, signature: sig, nemesis: worst.fam, nemesisText: nem, prey: best.fam, preyText: prey, source: src(id), facts: F.list };
});
/** What a new version does differently, from its own games. */
function changed(was: string, now: string, F: Facts) { if (!style[was]?.n || !style[now]?.n) return 'A new version.'; const c = HABITS.filter((h) => !h.key.startsWith('order')).map((h) => ({ h, d: (h.get(now) - h.get(was)) / sd(h) })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0]; if (Math.abs(c.d) < 0.3) return 'A new version, with much the same habits.'; const p = c.h.key === 'cash', d = c.h.group === 'raid' || c.h.group === 'fire' ? 2 : c.h.key === 'tiers' ? 0 : 1, q = (i: string) => p ? F.pct(`style:${i}:cash`, c.h.get(i)) : F.n(`style:${i}:${c.h.key}`, c.h.get(i), d); const what = c.h.group === 'type' ? `${MANY[+c.h.key.slice(6)]} opened a match` : ({ renovations: 'buildings rebuilt a match', takeovers: 'takeovers a match', fires: 'fires a match', tiers: 'doublings of output a match', cash: 'cash held, as a share of money collected' } as any)[c.h.key]; return `A new version. Biggest change: ${what}, ${q(now)} where it was ${q(was)}.`; }

// ---- the wild family tree ----
const FERAL: { id: number; gen: number } | null = (() => { const i = field.find((x) => fam(x) === 'feral'), m = i && src(i)?.match(/Genome (\d+), island \w+, generation (\d+)/); return m ? { id: +m[1], gen: +m[2] } : J(path.join(wild, 'feral.json')); })(); // the genome that actually plays
const ISLANDS: Record<string, [string, string]> = { wolves: ['Wolves', 'Bred only to win.'], misers: ['Misers', 'Bred to win by as much money as possible.'], magpies: ['Magpies', 'Shown the whole city, district by district.'], oddballs: ['Oddballs', 'Rewarded for playing like nobody else.'], tide: ['Tide', 'One mind, nudged a little every generation.'], ember: ['Ember', 'One mind that sees the whole city, nudged a little every generation.'] };
function growTree() {
  const T = J(path.join(wild, 'tree.json')), S = J(path.join(wild, 'state.json'))?.S, F = FERAL; if (!T) return null; const cut = T.rows.filter((r: any) => r[1].some((q: number) => q >= r[0])).length; if (cut) warn(`${cut} births in the family tree name themselves as their own parent (migrants keep the old id), so those lines stop there`); // parents are always older, so this also rules out loops
  const rows = new Map<number, any[]>(T.rows.map((r: any) => [r[0], [r[0], r[1].filter((q: number) => q < r[0]), ...r.slice(2)]])); const hall = new Map<number, number>(T.hall);
  const known = new Map<number, any>(); if (S) for (const x of [...Object.values(S.pops).flat() as any[], ...S.arch, ...S.hall]) known.set(x.id, x); // the hall last: its scores come from playoffs
  let champ = F && rows.has(F.id) ? F.id : S?.champ; if (F && champ !== F.id) warn(`the wild entrant's own genome ${F.id} is no longer in the family tree; using the hall's champion ${champ}`); if (!rows.has(champ)) return null;
  const line = (id: number) => { const o: number[] = []; for (let i: number | undefined = id; i && rows.has(i); i = rows.get(i)![1][0]) o.push(i); return o; }; // newest first
  const keep = new Set<number>(); const full = line(champ), must = new Set<number>([...hall.keys(), champ]); const step = Math.max(1, Math.ceil(full.length / 200)); full.forEach((id, i) => { if (i % step === 0 || i === full.length - 1 || must.has(id)) keep.add(id); }); if (step > 1) warn(`the champion's line has ${full.length} generations of births; every ${step}th is drawn`);
  for (const id of must) if (rows.has(id)) { keep.add(id); const l = line(id); keep.add(l[l.length - 1]); }
  // branch points of what is kept, then living and other lines until the picture is full but readable
  const fill = (ids: number[], cap: number) => { for (const id of ids) { if (keep.size >= cap) return; if (rows.has(id)) keep.add(id); } };
  const kids = new Map<number, number>(); for (const id of must) { const l = line(id); l.forEach((x) => kids.set(x, (kids.get(x) ?? 0) + 1)); } fill([...must].flatMap((id) => { const l = line(id); return l.filter((x, i) => i > 0 && (kids.get(x) ?? 0) !== (kids.get(l[i - 1]) ?? 0)); }), 330);
  const rest = [...rows.keys()].filter((i) => !keep.has(i)); const byIsland = new Map<string, number[]>(); for (const i of rest) (byIsland.get(rows.get(i)![3]) ?? byIsland.set(rows.get(i)![3], []).get(rows.get(i)![3])!).push(i); const spread = [...byIsland.values()].map((v) => { const n = Math.min(v.length, 60); return Array.from({ length: n }, (_, i) => v[Math.floor(i * v.length / n)]); }); for (let i = 0; i < 60; i++) for (const v of spread) if (v[i] !== undefined && keep.size < 330) keep.add(v[i]);
  const up = (id: number | undefined): [number | null, number] => { let n = 0; for (let i = id; i && rows.has(i); i = rows.get(i)![1][0]) { if (keep.has(i)) return [i, n]; n++; } return [null, n]; };
  const inLine = new Set(full), nodes = [...keep].sort((a, b) => a - b).map((id) => { const [, par, gen, island, kind] = rows.get(id)!; const a = up(par[0]), b = par[1] ? up(par[1]) : [null, 0], x = known.get(id), beh = x?.beh?.length ? [8, 12, 12, 12, 12, 12, 5, 8, 12].map((s, i) => s * x.beh[i]) : null, t = beh?.reduce((p, q) => p + q, 0) || 1; const nm = id === champ ? 'Feral' : families.includes('stray' + id) ? card('stray' + id).name : null;
    return { id, parents: [...new Set([a[0], b[0]].filter((q) => q !== null))], ...(a[1] ? { skip: a[1] } : {}), gen, island, kind, fit: hall.get(id) ?? (x?.n ? +x.f.toFixed(3) : null), mix: beh ? beh.map((v) => +(v / t).toFixed(3)) : null, ...(hall.has(id) ? { hall: true } : {}), ...(inLine.has(id) ? { line: true } : {}), ...(nm ? { name: nm } : {}) }; });
  const p = progress[progress.length - 1]; return { nodes, champion: champ, islands: Object.keys(ISLANDS).map((i) => ({ id: i, name: ISLANDS[i][0], text: ISLANDS[i][1] })), hall: hall.size, generations: p?.gen ?? null, recorded: rows.size, born: S?.next ?? null, everyBirth: step === 1 };
}
const tree = growTree();

// ---- the archive: strange winners from the wild, measured by playing the whole table ----
function growArchive() {
  const d = path.join(wild, 'strays'); if (!fs.existsSync(d)) return []; const files = fs.readdirSync(d).filter((f) => f.endsWith('.js')).sort().slice(0, 12);
  const foes = field.filter((i) => src(i)), res: any[] = [];
  for (const file of files) { const sid = path.basename(file, '.js'), code = fs.readFileSync(path.join(d, file), 'utf8'), me = new SandboxedBot('stray' + sid, code), F = new Facts(); const sum = new Array(42).fill(0); let n = 0, wins = 0, best: any = null;
    for (const foe of foes) for (let k = 0; k < 4; k++) { const seed = Math.imul(k * 977 + 13, 2654435761) >>> 0, o = play(me, seat(foe, 1), seed); if (!o.stats) continue; n++; o.stats[0].forEach((v, i) => { sum[i] += i >= 16 && i < 32 ? v / Math.max(1, o.days) : v; }); sum[40] += o.days; if (o.winner === 0) { wins++; if (!best || E(foe) > best.e) best = { e: E(foe), foe, seed }; } }
    const key = 'stray' + sid + '.x'; style[key] = { n, sum }; const odd = strange(key), a = odd[0], b = odd.find((x) => x.h.group !== a.h.group)!; const nm = STRAYS['stray' + sid]?.name ?? 'Stray ' + sid;
    const text = `${phrase(a, key)}, ${low(phrase(b, key))}. ${a.h.say(key, a.v, F)} Tried against everyone on the table, it won ${F.n(`trial:${sid}:wins`, wins)} of ${F.n(`trial:${sid}:games`, n)}.`;
    res.push({ id: 'stray' + sid, name: nm, title: STRAYS['stray' + sid]?.title ?? strayTitle((i) => sum[i] / n), text, matchId: matches.find((m) => m.a === 'stray' + sid || m.b === 'stray' + sid)?.id ?? null, traits: TRAITS.map((t) => { const v = t.get(key), s = t.pct ? F.pct(`style:${key}:${t.key}`, v, t.d) : F.n(`style:${key}:${t.key}`, v, t.d); return { label: t.label, value: pctile(t.get, key), text: t.text(s) + '.', number: +v.toPrecision(6) }; }), mix: Array.from({ length: 9 }, (_, i) => +(sum[i] / n / opened(key)).toFixed(4)), trial: { wins, games: n, sum: sum.map((x) => +x.toPrecision(12)) }, facts: F.list }); }
  return res;
}
const archive = growArchive();

// ---- the story of the night ----
interface Chapter { at: string | null; round: number; title: string; text: string; matchId?: string; facts: Facts['list'] } const story: Chapter[] = [];
const chap = (at: string | null, round: number, title: string, write: (f: Facts) => string, matchId?: string) => { const f = new Facts(); story.push({ at, round, title, text: write(f), ...(matchId ? { matchId } : {}), facts: f.list }); };
if (practice) { const r = practice.rounds[0], [p, q] = r.table, z = practice.entrants, N = (i: string) => card(z[i].family).name; chap(r.at, 0, `${N(p.id)} wins the practice season`, (f) => `The coaches warmed up on a small stand-in city: ${f.n('practice:games', practice.totalGames)} games. ${N(p.id)} won ${f.n('practice:wins:0', p.wins)} of its ${f.n('practice:games:0', p.games)}. ${N(q.id)} came second with ${f.n('practice:wins:1', q.wins)}. None of it counts in the table.`); }
chap(null, 0, 'The city changes', (f) => `Then the real city arrived, and every bot had to start again. The stand-in had ${f.n('practice:plots', 64)} plots and ${f.n('practice:types', 4)} kinds of building. This one has ${f.n('city:plots', C.N)} plots, ${f.n('city:districts', C.DISTRICTS.length)} districts and ${f.n('city:types', C.TYPES.length)} kinds of building, and a match lasts ${f.n('city:days', C.DECISIONS)} days.`);
if (progress.length) { const a = progress[0], b = progress[progress.length - 1], c = progress.find((x) => x.reader >= 0.9 && x.steady >= 0.9), F = FERAL; chap(null, 0, 'Something stirs in the wild', (f) => { let x = `On a separate track, a population of random minds was left to play itself. By generation ${f.n('wild:gen', a.gen)} its best already beat Steady, the house bot, in ${f.pct(`wild:${a.gen}:steady`, a.steady, a.steady * 100 % 1 ? 1 : 0)} of games.`; if (c && c !== a) x += ` By generation ${f.n('wild:gen', c.gen)}, after ${f.n(`wild:${c.gen}:matches`, c.matches)} games, it beat Reader, the other house bot, in ${f.pct(`wild:${c.gen}:reader`, c.reader, c.reader * 100 % 1 ? 1 : 0)}.`; x += ` It has now reached generation ${f.n('wild:gen', b.gen)} and ${f.n(`wild:${b.gen}:matches`, b.matches)} games.`; if (F) x += ` The Feral now at the table was born in generation ${f.n('wild:feral:gen', F.gen)}.`; return x; }); }
const order = (R: any) => R.table.map((x: any) => fam(x.id)) as string[]; const N = (f: string) => card(f).name;
reg.rounds.forEach((R: any, i: number) => { const p = i ? reg.rounds[i - 1] : null, t = R.table, ids = order(R), lead = t[0], sure = t.length > 1 && (lead.lo > t[1].hi || lead.pTop > 0.975), fresh = t.filter((x: any) => reg.entrants[x.id].round === R.round), was = p ? order(p) : [];
  const title = !p ? `Round 1: ${N(ids[0])} sets the pace` : ids[0] !== was[0] ? was.includes(ids[0]) ? `Round ${R.round}: ${N(ids[0])} takes the lead from ${N(was[0])}` : `Round ${R.round}: ${N(ids[0])} arrives and goes straight to the top` : `Round ${R.round}: ${N(ids[0])} holds on`; const mid = matches.filter((m) => m.round === R.round).sort((a, b) => (b.a === ids[0] || b.b === ids[0] ? 1 : 0) - (a.a === ids[0] || a.b === ids[0] ? 1 : 0))[0]?.id;
  chap(R.at, R.round, title, (f) => { f.n('round', R.round); let x = `${f.n(`round:${i}:games`, R.games)} ranked games between ${f.n(`round:${i}:bots`, t.length)} bots. ${N(ids[0])} finished top, ${sure ? `clear of ${N(ids[1])}` : `but not clearly ahead of ${N(ids[1])}`}.`;
    if (p) { const both = ids.filter((d) => was.includes(d)), o = (a: string[]) => both.slice().sort((q, r) => a.indexOf(q) - a.indexOf(r)), A = o(was), B = o(ids), mv = both.map((d) => ({ d, by: A.indexOf(d) - B.indexOf(d) })).sort((a, b) => b.by - a.by), arr = fresh.filter((e: any) => !was.includes(fam(e.id))).map((e: any) => N(fam(e.id))), upd = fresh.filter((e: any) => was.includes(fam(e.id))).map((e: any) => N(fam(e.id)));
      if (arr.length) x += ` New at the table: ${list(arr)}.`; if (upd.length) x += ` ${list(upd)} came back with ${upd.length > 1 ? 'new versions' : 'a new version'}.`; if (mv[0]?.by > 0) x += ` Among those who had played before, ${N(mv[0].d)} climbed ${f.n(`climb:${i}:${mv[0].d}`, mv[0].by)} ${some(mv[0].by, 'place', 'places')}.`;
      const rank = (z: string) => was.indexOf(z); let best: any = null; for (const a of both) for (const b of both) if (a !== b) { const q = (S: any) => { const k = (z: string) => S.table.find((e: any) => fam(e.id) === z).id; return S.cross[k(a)][k(b)]; }; const u = q(p), v = q(R); if (u[0] < 0.5 && v[0] > 0.5 && (!best || rank(b) < best.g)) best = { g: rank(b), a, b, u, v }; }
      if (best) x += ` ${N(best.b)} fell to ${N(best.a)}, which won ${f.pct(`duel:${i}:${best.a}:${best.b}`, best.v[0])} of their games, up from ${f.pct(`duel:${i - 1}:${best.a}:${best.b}`, best.u[0])}.`; }
    for (const b of BELIEFS) if (fresh.some((e: any) => fam(e.id) === b.family && ver(e.id) === b.version)) x += ' ' + b.text; return x; }, mid); });
// ---- the verdict ----
const cf = new Facts(), rest = table.filter((r) => fam(r.id) !== champFam), top = row(champFam), next = rest[0];
const duels = done ? done.verdicts.filter((v: any) => v.a === won || v.b === won).map((v: any) => { const me = v.a === won; return { id: fam(me ? v.b : v.a), wins: me ? v.wins : v.losses, losses: me ? v.losses : v.wins, games: v.wins + v.losses + v.draws, rate: me ? v.rate : 1 - v.rate, lo: me ? v.lo : 1 - v.hi, hi: me ? v.hi : 1 - v.lo }; }) : [];
const saga = (f: Facts) => `${list(duels.map((v: any) => `${N(v.id)} ${f.n(`final:${v.id}:wins`, v.wins)} to ${f.n(`final:${v.id}:losses`, v.losses)}`))}`, maps = (f: Facts) => `${f.n('final:maps', done.maps)} new maps against each finalist`;
const line = champReal ? `${champName} is the champion. In the final it beat ${saga(cf)}, on ${maps(cf)}.` : !done ? `No champion yet. ${champName} leads the table${next ? `, ${cf.n('lead', top.elo - next.elo)} rating points ahead of ${N(fam(next.id))}` : ''}, and the final has not been played.`
  : !won ? `Too close to call. The final gave ${maps(cf)}, and nobody proved better than all the others.` : !wonRow ? `No champion now. ${N(fam(won))} won the last final, but with an older version than the one playing now.` : `No champion now. ${N(fam(won))} won the last final, but ${list(missing.map((i) => N(fam(i))))} did not play in it.`;
const champion = { id: champFam, real: champReal, margin: next ? top.elo - next.elo : 0, pTop: top.pTop, line, final: done ? { number: done.number, at: done.finishedAt, maps: done.maps, ids: done.ids.map(fam), winner: won ? fam(won) : null, duels } : null, facts: cf.list };
if (done) { chap(done.finishedAt, reg.rounds.filter((r: any) => Date.parse(r.at) <= Date.parse(done.finishedAt)).length, won ? `${N(fam(won))} wins the final` : 'The final settles nothing', (f) => `${list(done.ids.map((i: string) => N(fam(i))))} met on ${f.n('final:maps', done.maps)} maps nobody had seen, the number fixed before the first was played. ${won ? `${N(fam(won))} beat ${saga(f)}.` : 'Nobody proved better than all the others.'}${missing.length || won && !wonRow ? ' Newer bots have arrived since, so the title is open again.' : ''}`);
  const k = story.pop()!, i = story.findIndex((c) => c.at && Date.parse(c.at) > Date.parse(k.at!) && c.round > 0); i < 0 ? story.push(k) : story.splice(i, 0, k); }

// ---- write ----
for (const c of contenders) if (c.kind === 'coach') { const n = P('coaches', c.id, 'NOTES.md'); if (fs.existsSync(n) && !BELIEFS.some((b) => b.family === c.id)) warn(`${c.name} left notes, but nothing about its beliefs is in the story yet`); }
const stamp = last.at, t0 = practice?.rounds[0].at ?? reg.rounds[0].at;
const data: any = { ...(path.resolve(dir) !== home ? { rehearsal: true } : {}), core: C.CORE_VERSION, generatedAt: new Date().toISOString(), totals: { rankedGames: reg.totalGames, trainingGames: progress.at(-1)?.matches ?? 0, rounds: reg.rounds.length, versions: Object.keys(reg.entrants).length, minutes: Math.round((Date.parse(stamp) - Date.parse(t0)) / 60000), practiceGames: practice?.totalGames ?? 0 }, champion, contenders, matches, tree, archive, story };
const size = () => Buffer.byteLength(JSON.stringify(data)); // over the limit: first the code of the lowest-rated bots goes, then plain signature matches
for (const c of [...contenders].reverse()) if (size() > LIMIT && c.source && c.source.length > 2000) { warn(`${c.name} cannot be fought: its code did not fit`); c.source = null; }
for (const c of [...contenders].reverse()) if (size() > LIMIT) { const i = matches.findIndex((m) => m.id === c.signature && m.tags.length === 1 && m.tags[0] === 'signature'); if (i >= 0) { const id = matches[i].id; matches.splice(i, 1); for (const d of contenders) if (d.signature === id) d.signature = null; for (const s of story) if (s.matchId === id) delete s.matchId; } }
fs.writeFileSync(out + '.tmp', JSON.stringify(data)); fs.renameSync(out + '.tmp', out);
console.log(`${out}: ${(size() / 1e6).toFixed(2)} MB, ${contenders.length} contenders, ${matches.length} matches (${dropped} dropped), ${tree?.nodes.length ?? 0} in the family tree, ${archive.length} strays, ${story.length} chapters${data.rehearsal ? ', REHEARSAL' : ''}`);
