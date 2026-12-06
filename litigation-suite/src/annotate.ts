// An annotated statute, built from the library on this computer: every decision that cites a section, the ones that
// construe it (cite it repeatedly) ahead of the ones that mention it once, grouped by the element each passage is about.
import { sentences, type Opinion } from "./citator.ts";
import type { LibrarySource } from "./library.ts";

export interface Annotation { name: string; cite?: string; court: string; year?: number; url?: string; mentions: number; passages: string[] }
export interface AnnotatedSection { section: string; needle: string; decisions: number; groups: { term: string; cases: Annotation[] }[]; leading: Annotation[] }

/** "N.J.S.A. 59:4-2" is written "59:4-2" in every opinion; "42 U.S.C. § 1983" as "§ 1983". */
export function sectionNeedle(cite: string): string {
  const nj = cite.match(/\b(\d+[A-Z]?:\d+[A-Z]?-[\d.]+[a-z]?)/);
  if (nj) return nj[1];
  const sec = cite.match(/§+\s*([\d.]+[a-z]?(?:-\d+)?)/);
  if (sec) return `§ ${sec[1]}`;
  throw new Error(`Give the section the way a brief cites it, for example "N.J.S.A. 59:4-2" or "42 U.S.C. § 1983". Got: ${cite}`);
}

// Higher courts first; a federal court reading a New Jersey statute comes after the state's own courts.
const RANK: [RegExp, number][] = [[/^N\.J\.$/, 0], [/App\. Div\./, 1], [/^(?:U\.S\.|SCOTUS)$|Supreme Court of the United/, 2], [/3d Cir|Third Circuit/, 2], [/N\.J\. Super|Tax/, 3], [/D\.N\.J\./, 4]];
const rank = (court: string) => RANK.find(([re]) => re.test(court))?.[1] ?? 5;

export async function annotateSection(lib: LibrarySource, cite: string, opts: { terms?: string[]; limit?: number } = {}): Promise<AnnotatedSection> {
  const needle = sectionNeedle(cite), limit = opts.limit ?? 15;
  // "59:4-2" must not match "59:4-20" or "59:4-2.1".
  const exact = new RegExp(`(?<![\\d:])${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\d]|\\.\\d|-\\d)`);
  const hits = (await lib.mentions(needle)).map((h) => {
    const about = sentences(h.decision.text).filter((s) => exact.test(s));
    return { ...h, about };
  }).filter((h) => h.about.length);
  const order = (a: (typeof hits)[number], b: (typeof hits)[number]) => rank(a.court) - rank(b.court) || Math.min(b.about.length, 6) - Math.min(a.about.length, 6) || b.date.localeCompare(a.date);
  const note = (h: (typeof hits)[number], pick: (s: string) => boolean): Annotation => ({
    name: h.decision.name, cite: h.decision.cite, court: h.court, year: h.decision.year, url: h.decision.url, mentions: h.about.length,
    passages: [...h.about.filter(pick), ...h.about.filter((s) => !pick(s))].slice(0, 2).map((s) => (s.length > 420 ? s.slice(0, 420) + "…" : s)),
  });
  const groups = (opts.terms ?? []).map((term) => {
    const re = new RegExp(`\\b${term.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")}`, "i");
    // The term has to sit in the sentence that cites the section, or the one beside it: that is a court applying the element.
    const near = (h: (typeof hits)[number]) => { const all = sentences(h.decision.text); return all.some((s, i) => exact.test(s) && (re.test(s) || re.test(all[i + 1] ?? "") || re.test(all[i - 1] ?? ""))); };
    return { term: term.trim(), cases: hits.filter(near).sort(order).slice(0, limit).map((h) => note(h, (s) => re.test(s))) };
  });
  return { section: cite, needle, decisions: hits.length, groups, leading: hits.filter((h) => h.about.length >= 3).sort(order).slice(0, limit).map((h) => note(h, () => true)) };
}

export function annotationText(a: AnnotatedSection, flags: Map<string, string> = new Map()): string {
  const one = (c: Annotation) => `- ${c.name}${c.cite ? `, ${c.cite}` : ""} (${c.court} ${c.year ?? ""})`.replace(/\s+\)/, ")") + `  [cites the section ${c.mentions}×]${c.cite && flags.get(c.cite) ? `  ** ${flags.get(c.cite)} **` : ""}\n${c.passages.map((p) => `    "${p}"`).join("\n")}${c.url ? `\n    ${c.url}` : ""}`;
  return [`${a.section}: ${a.decisions.toLocaleString()} decisions in the library cite this section.`,
    ...a.groups.map((g) => `${g.term.toUpperCase()}\n${g.cases.map(one).join("\n") || "No decision in the library applies this term beside the section."}`),
    `DECISIONS THAT CONSTRUE THE SECTION (three or more citations to it)\n${a.leading.map(one).join("\n") || "None."}`,
    "Highest court first, then depth of treatment, then newest. Read the cases; a passage is a pointer, not a holding."].join("\n\n");
}
export type { Opinion };
