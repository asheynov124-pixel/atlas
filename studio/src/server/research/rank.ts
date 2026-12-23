import { terms } from '../agent/tools/memory.js';

/** Passage-level retrieval: split pages into overlapping passages and rank them with BM25. */
export interface Passage {
  id: string; // E12
  sourceIdx: number; // index into the sources array
  text: string;
  score: number;
}

export function chunk(text: string, size = 1100, overlap = 180): string[] {
  const clean = text.replace(/\s+\n/g, '\n').trim();
  if (clean.length <= size) return clean ? [clean] : [];
  const out: string[] = [];
  let i = 0;
  while (i < clean.length) {
    let end = Math.min(clean.length, i + size);
    if (end < clean.length) {
      // Prefer to end on a sentence or paragraph boundary.
      const window = clean.slice(i + Math.floor(size * 0.6), end);
      const m = window.match(/[\s\S]*[.!?]["')\]]?\s/);
      if (m) end = i + Math.floor(size * 0.6) + m[0].length;
    }
    out.push(clean.slice(i, end).trim());
    if (end >= clean.length) break;
    i = Math.max(end - overlap, i + 1);
  }
  return out.filter((c) => c.length > 80);
}

export function bm25Rank(queries: string[], passages: { text: string }[], k1 = 1.4, b = 0.75): number[] {
  const docs = passages.map((p) => terms(p.text));
  const N = docs.length || 1;
  const avg = docs.reduce((s, d) => s + d.length, 0) / N || 1;
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const tfs = docs.map((d) => {
    const m = new Map<string, number>();
    for (const t of d) m.set(t, (m.get(t) ?? 0) + 1);
    return m;
  });
  const qterms = queries.map((q) => [...new Set(terms(q))]);
  return docs.map((d, i) => {
    let best = 0;
    let total = 0;
    for (const qt of qterms) {
      let s = 0;
      for (const t of qt) {
        const f = tfs[i].get(t) ?? 0;
        if (!f) continue;
        const n = df.get(t) ?? 0;
        const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
        s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.length) / avg)));
      }
      best = Math.max(best, s);
      total += s;
    }
    // Reward passages that answer one sub-question strongly, and coverage across several.
    return best + 0.25 * total;
  });
}

/** Normalise text for verbatim-quote checks (quotes, dashes, whitespace, case). */
export function norm(s: string) {
  return s
    .toLowerCase()
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[–—−]/g, '-')
    .replace(/ /g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function quoteFound(quote: string, haystack: string): boolean {
  const q = norm(quote).replace(/^["'.…\s]+|["'.…\s]+$/g, '');
  // Very short quotes prove little — unless they're distinctive (statute numbers, figures, dates).
  if (q.length < 8 && !(q.length >= 4 && /\d/.test(q))) return false;
  const h = norm(haystack);
  if (h.includes(q)) return true;
  // Allow an ellipsis-joined quote: every fragment must appear in order.
  const parts = q.split(/\s*(?:\.\.\.|…)\s*/).filter((p) => p.length >= 6);
  if (parts.length < 2) return false;
  let from = 0;
  for (const p of parts) {
    const at = h.indexOf(p, from);
    if (at < 0) return false;
    from = at + p.length;
  }
  return true;
}
