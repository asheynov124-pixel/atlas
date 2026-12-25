// The one pure selector. No DOM, no clock, no Math.random: same facts + same seen + same rng = same line.
import { STORY } from './index.js';
import { tokens } from './facts.js';

const byKind = new Map();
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
  return !e.when || !!e.when(facts);
};

// Returns the most specific unseen eligible entry, or, once all of those are spent, the eligible
// one heard longest ago. Entries marked `once` never come back. Returns null if nothing fits.
// It never changes `seen`: call mark(seen, entry.id) when the line has actually been shown.
export function pick(kind, facts, seen, rng, opts) {
  const order = orderOf(seen);
  const skip = (opts && opts.skip) || null;
  let best = [], bestP = -Infinity, oldest = null, oldestAt = Infinity;
  for (const e of linesOf(kind)) {
    if (skip && skip(e)) continue;
    if (!eligible(e, facts, order)) continue;
    if (order.has(e.id)) {
      if (!e.once && order.get(e.id) < oldestAt) { oldest = e; oldestAt = order.get(e.id); }
      continue;
    }
    if (e.p > bestP) { best = [e]; bestP = e.p; } else if (e.p === bestP) best.push(e);
  }
  if (best.length) return best[Math.floor(roll(rng) * best.length)];
  return opts && opts.freshOnly ? null : oldest;
}

// What is said at the tea stall this dawn, in order: one piece of gossip about the night, then one
// beat of a longer story (your grandmother's, or a backer's own). Either may be missing.
const LONG = { gran: 1, turn: 1, arc: 1 };
export function pickDawn(facts, seen, rng) {
  const story = pick('dawn', facts, seen, rng, { freshOnly: true, skip: (e) => !LONG[e.tag] });
  const gossip = pick('dawn', facts, seen, rng, { freshOnly: !!story, skip: (e) => LONG[e.tag] });
  // The very first morning, and the first one after the ending, open with the story.
  return (story && story.p >= 98 ? [story, gossip] : [gossip, story]).filter(Boolean);
}

// Append to an array in "heard longest ago first" order. Returns a new array, safe to save.
export const mark = (seen, id) => [...orderOf(seen).keys()].filter((s) => s !== id).concat(id);

// Final text with {tokens} filled in: [{ who, text }].
export const render = (entry, facts) => {
  const t = tokens(facts);
  return entry.lines.map(({ who, text }) => ({ who, text: text.replace(/\{(\w+)\}/g, (m, k) => (k in t ? t[k] : m)) }));
};
