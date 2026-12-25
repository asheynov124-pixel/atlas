// Topic search over the library on this computer. One full-text index of every opinion, ranked the way a research
// service ranks: by how much a decision is about the words asked for, then nudged toward higher courts, published
// decisions and newer ones. A question in plain English works; so do the terms and connectors lawyers already type
// (pothole /p "palpably unreasonable", notic! & shoulder % bicycle).
import { existsSync } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { separateOpinions, syllabusEnds, turn, type Voice, voiceOf } from "./voice.ts";

const STOP = new Set("a an and are as at be been but by can could did do does for from had has have how i if in into is it its may me my no not of on or our shall should so than that the their them then there these they this those to under upon was we were what when where whether which who whom whose why will with would you your about after against all also any because before between both each either here more most much must only other over same some such until very court courts case cases law held hold holding plaintiff plaintiffs defendant defendants v vs".split(" "));

export interface Query { match: string; relaxed?: string; terms: string[]; mode: "connectors" | "plain" }

const phrase = (t: string) => `"${t.replace(/"/g, " ").trim()}"`;
/** One search term as the index wants it: a quoted phrase, or a root with ! turned into a prefix. */
const term = (t: string) => (/^".*"$/.test(t) ? phrase(t.slice(1, -1)) : /[!*]$/.test(t) ? `${phrase(t.replace(/[!*]+$/, ""))}*` : phrase(t));
const words = (s: string) => s.match(/"[^"]+"|[\p{L}\p{N}][\p{L}\p{N}'’:.-]*[!*]?/gu) ?? [];
const near = (n: string) => (n === "s" ? 25 : n === "p" ? 75 : Math.max(1, +n));

/**
 * Turn what the lawyer typed into an index query. Connectors follow the order every research service uses: a space
 * (or OR) binds tightest, then /n /s /p, then & (AND), then % (BUT NOT). Without connectors the query is read as a
 * question: filler words drop out, every remaining word must appear, and if too few decisions have them all the
 * search falls back to any of them, still ranked by relevance.
 */
export function toQuery(q: string): Query {
  const raw = q.replace(/[“”]/g, '"').trim();
  if (!raw) throw new Error("Type a question or search terms.");
  const connectors = /(?:^|\s)(?:&|%|\/(?:\d+|s|p)|AND|OR|NOT|BUT NOT)(?=\s|$)|[\p{L}]!(?=\s|$)/u.test(raw);
  if (!connectors) {
    const ts = [...new Set(words(raw).filter((w) => /^"/.test(w) || (!STOP.has(w.toLowerCase()) && w.length > 1)))].slice(0, 24);
    if (!ts.length) throw new Error("Those words are too common to search on. Add the facts or the legal terms that matter.");
    const m = ts.map(term);
    return { match: m.join(" AND "), relaxed: m.length > 1 ? m.join(" OR ") : undefined, terms: ts.map((t) => t.replace(/^"|"$/g, "")), mode: "plain" };
  }
  const terms: string[] = [];
  const group = (s: string): string[] => words(s.replace(/\bOR\b/g, " ")).map((w) => { terms.push(w.replace(/^"|"$|[!*]+$/g, "")); return term(w); });
  const proximity = (s: string): string => {
    const parts = s.split(/\s+\/(\d+|s|p)(?=\s)/);
    const groups = parts.filter((_, i) => i % 2 === 0).map(group).filter((g) => g.length);
    if (!groups.length) return "";
    let out = groups[0].length > 1 ? `(${groups[0].join(" OR ")})` : groups[0][0];
    for (let i = 1; i < groups.length; i++) {
      // The index measures distance between single terms, so "a b /5 c d" becomes each pairing, joined by OR.
      const n = near(parts[2 * i - 1]), pairs = groups[i - 1].flatMap((a) => groups[i].map((b) => `NEAR(${a} ${b}, ${n})`)).slice(0, 36);
      const prox = pairs.length > 1 ? `(${pairs.join(" OR ")})` : pairs[0];
      out = i === 1 ? prox : `${out} AND ${prox}`;
    }
    return out;
  };
  const and = (s: string) => s.split(/\s+(?:&|AND)\s+/).map(proximity).filter(Boolean).map((p) => (/ (?:OR|AND) /.test(p) && !/^\(.*\)$/.test(p) ? `(${p})` : p)).join(" AND ");
  const [keep, ...drop] = raw.split(/\s+(?:%|BUT NOT|NOT)\s+/);
  const base = and(keep);
  if (!base) throw new Error("Nothing to search for before the first connector.");
  const not = drop.map((d) => group(d)).flat();
  return { match: not.length ? `(${base}) NOT (${not.join(" OR ")})` : base, terms: [...new Set(terms)], mode: "connectors" };
}

type Db = { exec(sql: string): void; prepare(sql: string): { run(...a: unknown[]): unknown; all(...a: unknown[]): Record<string, unknown>[]; get(...a: unknown[]): Record<string, unknown> | undefined }; close(): void };
async function openDb(file: string, readOnly = false): Promise<Db> {
  const warn = process.emitWarning;
  process.emitWarning = ((w: string | Error, ...rest: unknown[]) => { if (!String(w).includes("SQLite")) (warn as (...a: unknown[]) => void).call(process, w, ...rest); }) as typeof process.emitWarning;
  try { const { DatabaseSync } = await import("node:sqlite"); return new DatabaseSync(file, { readOnly }) as unknown as Db; }
  finally { process.emitWarning = warn; }
}

export const indexFile = (dir: string) => join(dir, "search.db");

/** Build the index from every decision's text. `each` yields [decision id, text]; the index stores words, not text. */
export async function buildIndex(dir: string, each: AsyncIterable<[number, string]>, log: (s: string) => void = () => {}): Promise<number> {
  const tmp = `${indexFile(dir)}.tmp`;
  await rm(tmp, { force: true });
  const db = await openDb(tmp);
  db.exec("pragma journal_mode=off; pragma synchronous=off; pragma cache_size=-400000; create virtual table d using fts5(body, content='', tokenize='porter unicode61 remove_diacritics 2');");
  const ins = db.prepare("insert into d(rowid, body) values(?, ?)");
  let n = 0;
  db.exec("begin");
  for await (const [id, text] of each) {
    ins.run(id, text);
    if (++n % 5000 === 0) { db.exec("commit; begin"); if (n % 100000 === 0) log(`index: ${n.toLocaleString()} decisions`); }
  }
  db.exec("commit");
  db.close();
  await rename(tmp, indexFile(dir));
  return n;
}

export interface Hit { id: number; score: number }
export interface Index { find(q: Query, limit: number): { hits: Hit[]; matched: "all" | "any" | "connectors"; total: number }; close(): void }

export async function openIndex(dir: string): Promise<Index | undefined> {
  if (!existsSync(indexFile(dir))) return undefined;
  const db = await openDb(indexFile(dir), true);
  const run = (match: string, limit: number) => {
    try { return db.prepare("select rowid as id, -bm25(d) as score from d where d match ? order by bm25(d) limit ?").all(match, limit).map((r) => ({ id: Number(r.id), score: Number(r.score) })); }
    catch (e) { throw new Error(`The search could not be read (${String((e as Error).message).replace(/^fts5: /, "")}). Check the quotation marks and connectors.`); }
  };
  const count = (match: string) => Number(db.prepare("select count(*) as n from d where d match ?").get(match)?.n ?? 0);
  return {
    find(q, limit) {
      let hits = run(q.match, limit), matched: "all" | "any" | "connectors" = q.mode === "connectors" ? "connectors" : "all", used = q.match;
      // A question whose every word appears in only a handful of decisions is usually over-specified: widen it.
      if (q.relaxed && hits.length < Math.min(limit, 10)) { const more = run(q.relaxed, limit), seen = new Set(hits.map((h) => h.id)); hits = [...hits.map((h) => ({ ...h, score: h.score * 2 })), ...more.filter((h) => !seen.has(h.id))]; matched = "any"; used = q.relaxed; }
      return { hits, matched, total: count(used) };
    },
    close: () => db.close(),
  };
}

/** The passage in a decision that best answers the query: the stretch of sentences holding the most distinct terms. */
export function bestPassage(text: string, terms: string[], sentences: (t: string) => string[], max = 520): { text: string; voice?: Voice } {
  const stems = terms.flatMap((t) => t.toLowerCase().split(/\s+/)).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/(?:ing|ed|es|s|ly|ment|tion)$/, "").slice(0, 7));
  const all = sentences(text);
  const ends = turn(all), syllabus = syllabusEnds(all), separate = separateOpinions(all);
  let best = "", top = -Infinity, voice: Voice | undefined;
  for (let i = 0; i < all.length; i++) {
    const two = all[i].length < 160 && !!all[i + 1], win = two ? `${all[i]} ${all[i + 1]}` : all[i];
    if (win.length < 40) continue;
    const low = win.toLowerCase();
    const got = new Set(stems.filter((s) => low.includes(s))).size, phrases = terms.filter((t) => /\s/.test(t) && low.includes(t.toLowerCase())).length;
    // Prefer the court's own reasoning to a recital of what a party argued.
    const base = got * 2 + phrases * 3 + (/\b(?:we (?:hold|conclude|find|agree|reject)|held that|must (?:show|prove|establish)|is not|cannot|requires?)\b/i.test(win) ? 1 : 0);
    if (base <= top) continue;
    // Someone else's words are used only when nothing the court said for itself comes close, and then they are labelled.
    const who = voiceOf(all, i, two ? 2 : 1, ends, syllabus, separate), score = base - (who ? 4 : 0);
    if (score > top) { top = score; best = win; voice = who; }
  }
  return { text: best.length > max ? `${best.slice(0, max)}…` : best, voice };
}

/** The citation as a New Jersey brief writes it: reporter cite, then the court and year the reader needs. */
export function citeFor(d: { name: string; cite?: string; court: string }, date: string): string {
  const year = date.slice(0, 4);
  const court = /^N\.J\.$|^(?:SCOTUS|U\.S\.)$/.test(d.court) ? "" : /App\. Div\./.test(d.court) ? "App. Div. " : /3r?d Cir/.test(d.court) ? "3d Cir. " : /D\.N\.J\./.test(d.court) ? "D.N.J. " : /Tax/.test(d.court) ? "Tax " : /Ch\./.test(d.court) ? "Ch. " : /Super/.test(d.court) ? "Law Div. " : `${d.court} `;
  const name = d.name.replace(/\s*\([^)]*(?:COUNTY|STATEWIDE)[^)]*\)\s*$/i, "").replace(/\bVS\.?\b/gi, "v.").trim();
  return d.cite ? `${name}, ${d.cite} (${court}${year})` : `${name} (${court}${new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })})`;
}
