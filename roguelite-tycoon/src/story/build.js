// Tiny builders so the line files stay readable. Every line in the game ends up as:
//   { id, kind, p, when, after, once, tag, lines: [{ who, text }] }
// p      priority: the highest eligible p wins, ties are broken by the seeded rng.
// when   (facts) => boolean, or null for "always". See facts.js for the vocabulary.
// after  id (or ids) that must already have been seen.
// once   never shown again, even when everything else is exhausted.

const make = (kind, id, p, when, lines, extra) => ({
  id, kind, p: p || 0, when: when || null,
  after: null, once: false, tag: null,
  ...(extra || null),
  lines: lines.map(([who, text]) => ({ who, text })),
});

// One speaker, one bubble (or a few): rows of [slug, priority, when, text | [[who, text]...], extra?]
export const bubbles = (kind, prefix, who, rows) => rows.map(([slug, p, when, text, extra]) =>
  make(kind, prefix + '.' + slug, p, when, Array.isArray(text) ? text : [[who, text]], extra));

// Conversations: rows of [slug, priority, when, [[who, text]...], extra?]
export const talks = (kind, prefix, rows) => rows.map(([slug, p, when, lines, extra]) =>
  make(kind, prefix + '.' + slug, p, when, lines, extra));
