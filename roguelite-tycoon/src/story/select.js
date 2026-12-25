// The one pure selector. No DOM, no clock, no Math.random: same facts + same seen + same rng = same line.
import { STORY } from './index.js';
import { tokens } from './facts.js';

const byKind = new Map(), byId = new Map(STORY.map((e) => [e.id, e]));
for (const e of STORY) (byKind.get(e.kind) || byKind.set(e.kind, []).get(e.kind)).push(e);

export const kinds = () => [...byKind.keys()];
export const linesOf = (kind) => byKind.get(kind) || [];

// `seen` may be an Array or Set of ids, oldest first, or a plain object keyed by id.
const orderOf = (seen) => {
  const order = new Map();
  if (!seen) return order;
  const ids = seen instanceof Map ? seen.keys() : (seen[Symbol.iterator] ? seen : Object.keys(seen));
  let i = 0;
  for (const id of ids) order.set(id, i++);
  return order;
};

const roll = (rng) => {
  if (!rng) return 0;
  const n = typeof rng === 'function' ? rng() : rng.next();
  return n >= 0 && n < 1 ? n : 0;
};

const eligible = (e, facts, order) => {
  if (e.after && ![].concat(e.after).every((id) => order.has(id))) return false;
  if (e.any && !e.any.some((id) => order.has(id))) return false;
  if (e.unless && [].concat(e.unless).some((id) => order.has(id))) return false;
  return !e.when || !!e.when(facts);
};

// Returns the most specific unseen eligible entry, or, once all of those are spent, the eligible
// one heard longest ago. Entries marked `once` never come back. Returns null if nothing fits.
// It never changes `seen`: call mark(seen, entry.id) when the line has actually been shown.
// opts: freshOnly (silence rather than a repeat), skip(entry), weigh(entry) in place of entry.p.
export function pick(kind, facts, seen, rng, opts) {
  const order = orderOf(seen);
  const skip = (opts && opts.skip) || null, weigh = (opts && opts.weigh) || ((e) => e.p);
  let best = [], bestP = -Infinity, oldest = null, oldestAt = Infinity;
  for (const e of linesOf(kind)) {
    if (skip && skip(e)) continue;
    if (!eligible(e, facts, order)) continue;
    if (order.has(e.id)) {
      if (!e.once && order.get(e.id) < oldestAt) { oldest = e; oldestAt = order.get(e.id); }
      continue;
    }
    const p = weigh(e);
    if (p > bestP) { best = [e]; bestP = p; } else if (p === bestP) best.push(e);
  }
  if (best.length) return best[Math.floor(roll(rng) * best.length)];
  return opts && opts.freshOnly ? null : oldest;
}

// What is said at the tea stall this dawn, in order. Usually one piece of gossip about the night, then one beat of a
// longer story (your grandmother's, or a backer's own). A night you win also earns a backer's beat, since the lot that
// comes home would otherwise push all of those aside. The two mornings of the turn are told whole, with no small talk.
const LONG = { gran: 1, turn: 1, arc: 1 };

// Which subjects the gossip has been about, last dawn first. It is all in `seen`, so there is nothing more to save.
const subjects = (seen) => [...orderOf(seen).keys()].reverse().map((id) => byId.get(id)).filter((e) => e && e.kind === 'dawn' && !LONG[e.tag]).map((e) => e.tag);

export function pickDawn(facts, seen, rng) {
  const fresh = { freshOnly: true }, tell = (skip) => pick('dawn', facts, seen, rng, { ...fresh, skip });
  const story = tell((e) => !LONG[e.tag]);
  const chain = [];
  for (let e = story; e && !chain.includes(e); e = e.then && byId.get(e.then)) chain.push(e);
  if (chain.length > 1) return chain;
  if (story && story.tag === 'gran' && facts.lastRun && facts.lastRun.outcome === 'won') { const own = tell((e) => e.tag !== 'arc'); if (own) chain.push(own); }

  // Never the same subject two dawns running, and the longer one has gone unmentioned the sooner it comes up. About
  // every fourth dawn nobody can face talking about you at all. An occasion (p 64 and up) ignores all of that.
  const past = subjects(seen), ago = (tag) => { const i = past.indexOf(tag); return i < 0 ? 4 : Math.min(4, i); };
  const weigh = (e) => (e.p >= 64 ? 200 + e.p : e.tag === 'idle' ? (ago('idle') >= 3 && past.length >= 3 ? 100 : 0) + e.p : e.p + 7 * ago(e.tag));
  const gossip = pick('dawn', facts, seen, rng, { freshOnly: !!story, weigh, skip: (e) => LONG[e.tag] || (e.tag === past[0] && e.p < 64) });
  // The very first morning, and the first one after the ending, open with the story.
  return (story && story.p >= 98 ? [...chain, gossip] : [gossip, ...chain]).filter(Boolean);
}

// Append to an array in "heard longest ago first" order. Returns a new array, safe to save.
export const mark = (seen, id) => [...orderOf(seen).keys()].filter((s) => s !== id).concat(id);

// Final text with {tokens} filled in: [{ who, text }].
export const render = (entry, facts) => {
  const t = tokens(facts);
  return entry.lines.map(({ who, text }) => ({ who, text: text.replace(/\{(\w+)\}/g, (m, k) => (k in t ? t[k] : m)) }));
};
