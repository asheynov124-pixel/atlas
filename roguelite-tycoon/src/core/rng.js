// Seeded random. The state of each stream is one integer inside the run state, so a run is plain JSON.
export function hashSeed(x) {
  const str = String(x);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return h >>> 0;
}
export const STREAMS = ['cust', 'perk', 'lane', 'draft', 'misc'];
export function makeStreams(seed) {
  const out = {};
  for (const k of STREAMS) out[k] = hashSeed(seed + '|' + k);
  return out;
}
export function rnd(s, stream = 'misc') {
  let a = (s.rng[stream] + 0x6D2B79F5) | 0;
  s.rng[stream] = a >>> 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const rint = (s, a, b, st) => a + Math.floor(rnd(s, st) * (b - a + 1));
export const rpick = (s, arr, st) => arr[Math.floor(rnd(s, st) * arr.length)];
export function rweighted(s, items, weightOf, st) {
  let sum = 0;
  for (const it of items) sum += Math.max(0, weightOf(it));
  if (sum <= 0) return items.length ? rpick(s, items, st) : undefined;
  let r = rnd(s, st) * sum;
  for (const it of items) { r -= Math.max(0, weightOf(it)); if (r < 0) return it; }
  return items[items.length - 1];
}
