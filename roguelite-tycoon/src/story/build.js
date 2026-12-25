// Tiny builders so the line files stay readable. Every line in the game ends up as:
//   { id, kind, p, when, after, any, unless, then, once, tag, lines: [{ who, text }] }
// p      priority: the highest eligible p wins, ties are broken by the seeded rng.
// when   (facts) => boolean, or null for "always". See facts.js for the vocabulary.
// after  id (or ids) that must all have been seen.      any     ids of which at least one must have been seen.
// unless ids of which none may have been seen.          then    id played straight after this one, same dawn.
// once   never shown again, even when everything else is exhausted.

const make = (kind, id, p, when, lines, extra) => ({
  id, kind, p: p || 0, when: when || null,
  after: null, any: null, unless: null, then: null, once: false, tag: null,
  ...(extra || null),
  lines: lines.map(([who, text]) => ({ who, text })),
});

// One speaker, one bubble (or a few): rows of [slug, priority, when, text | [[who, text]...], extra?]
export const bubbles = (kind, prefix, who, rows) => rows.map(([slug, p, when, text, extra]) =>
  make(kind, prefix + '.' + slug, p, when, Array.isArray(text) ? text : [[who, text]], extra));

// Conversations: rows of [slug, priority, when, [[who, text]...], extra?]
export const talks = (kind, prefix, rows) => rows.map(([slug, p, when, lines, extra]) =>
  make(kind, prefix + '.' + slug, p, when, lines, extra));
