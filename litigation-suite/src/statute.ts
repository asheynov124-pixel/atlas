// Statute analysis. Parsing, cross-references and version comparison are deterministic and work on text the
// lawyer supplies (pasted from the official source). The model's reading must quote the statute, and a
// quotation that is not in the text is discarded.
import { z } from "zod";
import { findAuthorities } from "./authorities.ts";
import { type ModelProvider, quoteAppears, squash } from "./model.ts";

export interface Subsection { path: string; text: string }

const MARK = /(?<=^|\s)(?:\(([a-z]|[ivx]{1,4}|\d{1,2}|[A-Z])\)\s+(?=\S)|([a-z]|\d{1,2})\.\s+(?=[A-Z"“(]))/g;

/** Break a statute into its lettered and numbered subsections: "a", "a(1)", "b(2)(a)", "b(2)(a)(i)". */
export function parseStatute(text: string): Subsection[] {
  const flat = text.replace(/\s+/g, " ").trim();
  const marks = [...flat.matchAll(MARK)].map((m) => ({ at: m.index!, end: m.index! + m[0].length, id: m[1] ?? m[2], paren: m[1] !== undefined }));
  if (!marks.length) return [{ path: "", text: flat }];
  const out: Subsection[] = [];
  if (marks[0].at > 0) out.push({ path: "", text: flat.slice(0, marks[0].at).trim() });
  const stack: { id: string; kind: string }[] = [];
  const before: Record<string, string> = { i: "h", v: "u", x: "w" };
  marks.forEach((m, i) => {
    const lower = [...stack].reverse().find((s) => s.kind === "l");
    const roman = m.paren && /^[ivx]+$/.test(m.id) && !!lower && (m.id.length > 1 || lower.id !== before[m.id] || stack[stack.length - 1].kind === "r");
    const kind = !m.paren ? (/^\d/.test(m.id) ? "N" : "B") : roman ? "r" : /^\d/.test(m.id) ? "n" : /^[A-Z]$/.test(m.id) ? "U" : "l";
    const depth = stack.findIndex((s) => s.kind === kind);
    if (depth >= 0) stack.length = depth;
    stack.push({ id: m.id, kind });
    const path = stack.map((s, k) => (k === 0 && !"nlrU".includes(s.kind) ? s.id : `(${s.id})`)).join("");
    out.push({ path, text: flat.slice(m.end, marks[i + 1]?.at ?? flat.length).trim() });
  });
  return out;
}

export interface StatuteMap { subsections: Subsection[]; definitions: { term: string; path: string }[]; crossRefs: string[]; mandatory: { path: string; word: string }[]; exceptions: { path: string; text: string }[] }

/** What a careful reader marks up first: defined terms, cross-references, shall/may, and every exception. */
export function mapStatute(text: string): StatuteMap {
  const subsections = parseStatute(text);
  const definitions = subsections.flatMap((s) => [...s.text.matchAll(/[“"]([^”"]{2,60})[”"]\s+(?:means|includes|shall mean|shall include)/g)].map((m) => ({ term: m[1], path: s.path })));
  const crossRefs = [...new Set([...findAuthorities(text).filter((a) => a.kind === "statute" || a.kind === "regulation").map((a) => a.display), ...[...text.matchAll(/\b(?:N\.J\.S\.|C\.)\s?\d+[A-Z]?:\d+[A-Z]?-\d+(?:\.\d+)?|\b(?:P\.L\.|L\.)\s?\d{4},\s?c\.\s?\d+/g)].map((m) => m[0])])];
  const mandatory = subsections.flatMap((s) => [...s.text.matchAll(/\b(shall not|shall|must not|must|may not|may)\b/g)].map((m) => ({ path: s.path, word: m[1] })));
  const exceptions = subsections.flatMap((s) => [...s.text.matchAll(/[^.;]*\b(?:except|unless|provided,? however|provided that|notwithstanding|nothing in this (?:section|act|chapter))\b[^.;]*/gi)].map((m) => ({ path: s.path, text: m[0].trim() })));
  return { subsections, definitions, crossRefs, mandatory, exceptions };
}

export interface Change { path: string; kind: "added" | "removed" | "changed" | "moved"; before?: string; after?: string }

/** Compare two versions of a statute subsection by subsection: what the amendment added, removed, reworded or renumbered. */
export function compareVersions(before: string, after: string): Change[] {
  const a = parseStatute(before), b = parseStatute(after);
  const out: Change[] = [];
  const bLeft = new Map(b.map((s) => [s.path, s]));
  for (const s of a) {
    const same = bLeft.get(s.path);
    if (same && squash(same.text) === squash(s.text)) { bLeft.delete(s.path); continue; }
    const moved = [...bLeft.values()].find((x) => squash(x.text) === squash(s.text));
    if (moved) { out.push({ path: `${s.path || "(opening)"} → ${moved.path || "(opening)"}`, kind: "moved", before: s.text, after: moved.text }); bLeft.delete(moved.path); continue; }
    if (same) { out.push({ path: s.path || "(opening)", kind: "changed", before: s.text, after: same.text }); bLeft.delete(s.path); }
    else out.push({ path: s.path || "(opening)", kind: "removed", before: s.text });
  }
  for (const s of bLeft.values()) out.push({ path: s.path || "(opening)", kind: "added", after: s.text });
  return out;
}

const Reading = z.object({
  plainMeaning: z.string().describe("What the statute requires, in two or three plain sentences."),
  elements: z.array(z.object({ element: z.string(), quote: z.string().describe("The exact statutory words that create this element.") })),
  ambiguities: z.array(z.object({ words: z.string().describe("The exact ambiguous words."), readingA: z.string(), readingB: z.string(), canons: z.string().describe("Which textual canons bear on the choice.") })),
  application: z.string().describe("How the statute applies to the facts given, and what fact would change the answer."),
});
export interface StatuteReading { plainMeaning: string; elements: { element: string; quote: string }[]; ambiguities: { words: string; readingA: string; readingB: string; canons: string }[]; application: string; dropped: number }

/** A text-first reading of a statute against a set of facts. Elements and ambiguities whose quoted words are not in the statute are dropped. */
export async function readStatute(cite: string, text: string, facts: string, model: ModelProvider): Promise<StatuteReading> {
  const res = await model.json({
    schema: Reading,
    system: "You read statutes for a litigator, text first. Start with the words: ordinary meaning, defined terms, structure, and what the legislature could have said but did not. Break the provision into the elements a party must prove, each tied to the exact statutory words. Identify real ambiguities only, give both readings fairly, and name the canons that bear on each. Do not rely on case law or legislative history unless it is in the material given. Quote the statute exactly.",
    user: `STATUTE: ${cite}\n\n${text}\n\nFACTS:\n${facts}`,
  });
  const elements = res.elements.filter((e) => quoteAppears(e.quote, text));
  const ambiguities = res.ambiguities.filter((a) => quoteAppears(a.words, text));
  return { ...res, elements, ambiguities, dropped: res.elements.length - elements.length + res.ambiguities.length - ambiguities.length };
}

export interface Enactment { year: number; chapter: string; section?: string; kind: "enacted" | "amended" | "repealed"; effective?: string }

/**
 * Reads the source note printed under a New Jersey statute ("L.1972, c.45, s.59:4-2; amended 2025, c.29, s.3, eff. July 1, 2025")
 * or a public-law citation in federal form ("Pub. L. 101-336, 104 Stat. 327") into a dated list of the laws that made and changed the section.
 */
export function statuteHistory(note: string): Enactment[] {
  const out: Enactment[] = [];
  let kind: Enactment["kind"] = "enacted";
  for (const part of note.replace(/\s+/g, " ").split(/;\s*/)) {
    if (/\brepeal/i.test(part)) kind = "repealed"; else if (/\bamend/i.test(part) || out.length) kind = "amended";
    const eff = part.match(/\beff(?:ective|\.)\s+([A-Z][a-z]+\.? \d{1,2}, \d{4}|\d{1,2}\/\d{1,2}\/\d{4})/)?.[1];
    const hits = [...part.matchAll(/(?:\bP\.?L\.?\s?|\bL\.\s?)?\b((?:17|18|19|20)\d{2}),\s?c\.\s?(\d+[A-Z]?)(?:,\s?(?:s\.|§+)\s?([\w:.-]+?)(?=[,;.]?(?:\s|$)))?/g)];
    for (const m of hits) out.push({ year: +m[1], chapter: m[2], section: m[3], kind: /\brepeal/i.test(part) ? "repealed" : out.length ? "amended" : kind, effective: hits.length === 1 ? eff : undefined });
  }
  return out;
}

/** The amendments a litigator must check against the date the claim arose: every law that changed the section on or after that year. */
export function amendmentsSince(note: string, year: number): Enactment[] { return statuteHistory(note).filter((e) => e.kind !== "enacted" && e.year >= year); }
