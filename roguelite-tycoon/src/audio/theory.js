// Pitch, modes, chords and the written music of Moonwrack. Pure data and pure functions.
export const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export function rng(seed) { // mulberry32: the score is repeatable for a given seed
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const MODES = {
  dorian: [0, 2, 3, 5, 7, 9, 10], lydian: [0, 2, 4, 6, 7, 9, 11], phrygian: [0, 1, 3, 5, 7, 8, 10], ionian: [0, 2, 4, 5, 7, 9, 11],
};
const QUAL = { m: [0, 3, 7], M: [0, 4, 7], s: [0, 5, 7], d: [0, 3, 6] };
/** '5M' = major chord a perfect fourth above the tonic. r is in semitones above the tonic. */
const chord = s => { const [, r, q] = /^(\d+)([mMsd])$/.exec(s); return { r: +r, q, t: QUAL[q].map(x => (x + +r) % 12) }; };
const row = s => s.split(' ').map(chord);

// The theme, "The Landlady's Round": 6/8, written as [scale degree, length in eighths]. 1 is the tonic, 8 its octave, 0 a rest.
// A leans up from the fifth like a wave and comes to rest on the sixth; B begins at the crest.
const THEME = {
  A: [
    [[-3, 3], [1, 2], [2, 1]], [[3, 3], [2, 2], [1, 1]], [[0, 0], [-1, 3], [-3, 3]], [[-2, 5], [0, 1]],
    [[-3, 3], [1, 2], [2, 1]], [[3, 2], [4, 1], [5, 3]], [[4, 2], [3, 1], [2, 2], [-1, 1]], [[1, 5], [0, 1]],
  ],
  B: [
    [[5, 3], [4, 2], [3, 1]], [[4, 3], [2, 3]], [[3, 2], [2, 1], [1, 2], [-1, 1]], [[2, 5], [0, 1]],
    [[5, 3], [4, 2], [3, 1]], [[4, 2], [5, 1], [7, 3]], [[5, 2], [4, 1], [3, 1], [2, 1], [-1, 1]], [[1, 5], [0, 1]],
  ],
  // The canon subject for the Stall Opposite. Every four-bar phrase fits the same four-bar ground, so any two of them fit each other.
  K: [
    [[-3, 3], [1, 2], [2, 1]], [[3, 3], [2, 2], [1, 1]], [[-1, 3], [-3, 3]], [[-2, 5], [0, 1]],
    [[5, 2], [4, 1], [3, 3]], [[1, 1], [2, 1], [3, 1], [5, 3]], [[3, 2], [2, 1], [-1, 3]], [[2, 3], [4, 2], [0, 1]],
    [[3, 1], [0, 1], [3, 1], [5, 3]], [[5, 3], [3, 3]], [[5, 2], [3, 1], [-1, 2], [0, 1]], [[6, 2], [4, 1], [2, 3]],
    [[1, 5], [0, 1]], [[-3, 1], [1, 1], [3, 1], [5, 3]], [[7, 3], [5, 3]], [[4, 2], [2, 1], [-2, 2], [0, 1]],
  ],
};
export const melodyBar = (part, bar) => THEME[part][bar % THEME[part].length];

/** Degree to semitones above the tonic. Negative degrees read downward: -1 is the seventh below the tonic, -3 the fifth below. */
export function deg(mode, d) {
  const m = MODES[mode], i = d > 0 ? d - 1 : d;       // 1 -> 0, -1 -> -1
  const o = Math.floor(i / 7); return m[i - o * 7] + 12 * o;
}

export const ACTS = {
  0: { tonic: 62, mode: 'dorian', bpm: 50, A: [row('0m 0m 10M 5M 0m 3M 10M 0m')], B: [row('3M 10M 0m 7m 3M 7m 10M 0m')], C: [row('8M 8M 3M 10M 5m 8M 7s 7M')], V: [row('0m 0m 5M 5M 0m 0m 10M 10M')] },
  1: { tonic: 62, mode: 'dorian', bpm: 66,
    A: [row('0m 0m 10M 5M 0m 3M 10M 0m'), row('0m 8M 3M 5M 0m 3M 10M 5M')],
    B: [row('3M 10M 0m 7m 3M 7m 10M 0m'), row('0m 10M 8M 7m 8M 3M 10M 0m')],
    C: [row('8M 8M 3M 10M 5m 8M 7s 7M'), row('5M 5M 0m 0m 8M 10M 7s 7M')],
    V: [row('0m 0m 5M 5M 0m 0m 10M 10M'), row('0m 5M 0m 5M 3M 5M 10M 5M')] },
  2: { tonic: 67, mode: 'lydian', bpm: 63,
    A: [row('0M 0M 4m 2M 0M 4m 2M 0M'), row('0M 9m 7M 2M 9m 4m 11m 0M')],
    B: [row('4m 2M 0M 2M 4m 7M 2M 0M'), row('7M 11m 9m 2M 4m 7M 11m 0M')],
    C: [row('5M 5M 0M 0M 3M 5M 7s 7M'), row('9m 9m 4m 4m 5M 0M 7s 7M')],
    V: [row('0M 0M 2M 2M 0M 0M 2M 2M'), row('0M 2M 4m 2M 9m 2M 0M 2M')] },
  3: { tonic: 64, mode: 'phrygian', bpm: 72,
    A: [row('0m 0m 3M 8M 0m 3M 1M 0m'), row('0m 8M 3M 5m 0m 3M 10m 0m')],
    B: [row('3M 1M 8M 1M 0m 3M 10m 0m'), row('0m 1M 0m 10m 8M 3M 1M 0m')],
    C: [row('8M 10M 3M 8M 5m 1M 7s 7M'), row('5m 5m 1M 1M 8M 10M 7s 7M')],
    V: [row('0m 0m 1M 1M 0m 0m 10m 10m'), row('0m 1M 0m 1M 8M 1M 10m 0m')] },
  4: { tonic: 62, mode: 'ionian', bpm: 60, A: [row('0M 0M 7M 5M 0M 9m 7M 0M')], B: [row('0M 7M 9m 2m 5M 0M 7M 0M')], C: [row('5M 5M 0M 9m 2m 5M 7s 7M')], V: [row('0M 0M 5M 5M 0M 0M 7M 7M')] },
};
/** The four-bar ground under the canon, per mode. */
export const GROUND = { dorian: row('0m 0m 7m 5M'), lydian: row('0M 0M 4m 2M'), phrygian: row('0m 0m 3M 8M'), ionian: row('0M 0M 7M 5M') };
export const BOSS_CH = {
  dorian: { creep: row('0m 0m 8M 7M 0m 1M 0m 7M'), march: row('0m 0m 0m 10M 0m 0m 8M 7M') },
  lydian: { creep: row('0M 0M 2M 2M 11m 11m 2M 0M'), march: row('0M 2M 0M 2M 4m 2M 0M 2M') },
  phrygian: { creep: row('0m 1M 0m 1M 8M 10m 1M 0m'), march: row('0m 0m 1M 1M 0m 10m 1M 0m') },
  ionian: { creep: row('0M 5M 0M 7M 0M 5M 7M 0M'), march: row('0M 5M 0M 7M 0M 5M 7M 0M') },
};

/** Voice n notes of a chord inside [lo, hi], each as near as possible to the voice it came from. */
export function voiceLead(tonic, ch, lo, hi, n, prev) {
  const pcs = ch.t.map(x => (tonic + x) % 12), pool = [];
  for (let m = lo; m <= hi; m++) if (pcs.includes(((m % 12) + 12) % 12)) pool.push(m);
  if (!prev || prev.length !== n) { const s = Math.max(0, Math.floor((pool.length - n) / 2)); return pool.slice(s, s + n); }
  const out = [], used = new Set();
  for (const p of prev) {
    let best = pool[0], d = 99;
    for (const m of pool) { const e = Math.abs(m - p) + (used.has(m) ? 50 : 0) + (out.length && out.some(o => o % 12 === m % 12) ? 1.5 : 0); if (e < d) { d = e; best = m; } }
    out.push(best); used.add(best);
  }
  return out.sort((a, b) => a - b);
}

/** The pour. Ring offsets from the gold line become notes: below it the chord climbs toward home, on it the root, past it only notes that hang. */
export function pourNote(tonic, ch, off, home) {
  const [, third, fifth] = QUAL[ch.q];
  if (off <= 0) { const k = -off, o = Math.floor(k / 3); return home - 12 * o - [0, 12 - fifth, 12 - third][k % 3]; }
  const hang = [2, fifth, ch.q === 'M' ? 11 : 10, 14, 12 + fifth, 21, 26, 31];
  return home + hang[Math.min(off, hang.length) - 1];
}
export function homeNote(tonic, ch, near) { let m = Math.round(near), r = (tonic + ch.r) % 12, best = near, d = 99; for (let k = m - 7; k <= m + 7; k++) if ((((k % 12) + 12) % 12) === r && Math.abs(k - near) < d) { d = Math.abs(k - near); best = k; } return best; }
