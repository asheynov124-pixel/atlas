// Finds every legal authority in a brief, builds the table of authorities, and screens citation form.
// Deterministic: no AI model, nothing leaves the machine.
import { squash } from "./model.ts";
import type { Finding, Forum } from "./types.ts";

export type AuthorityKind = "case" | "statute" | "rule" | "regulation" | "unpublished";

export interface Authority {
  kind: AuthorityKind;
  /** Canonical key used to merge repeat citations, e.g. "142 N.J. 520" or "N.J.S.A. 59:4-2". */
  key: string;
  /** Text to print in the table of authorities. */
  display: string;
  name?: string;
  volume?: number; reporter?: string; page?: number;
  court?: string; year?: number;
  /** Where it is cited: page numbers (PDF) or paragraph numbers (Word). */
  refs: number[];
  pinpoints: string[];
}

export interface Unit { ref: number; text: string }

const REPORTER = String.raw`N\.J\.\s?Super\.|N\.J\.\s?Tax|N\.J\.\s?Eq\.|N\.J\.L\.|N\.J\.|A\.\s?[23]d|A\.(?!\s?[23]d)|U\.S\.|S\.\s?Ct\.|L\.\s?Ed\.(?:\s?2d)?|F\.\s?Supp\.(?:\s?[23]d\.?)?|F\.\s?App'x|F\.\s?[234](?:d|th)\.?|F\.R\.D\.|F\.(?!\s?(?:[234](?:d|th)|Supp|App))|B\.R\.`;
const CASE = new RegExp(String.raw`(\d{1,3})\s+(${REPORTER})\s+(\d{1,4})(?!\d)((?:,\s*\d{1,4}(?:\s?[-–]\s?\d{1,4})?(?:\s+n\.\s?\d+)?)*)(?:\s*\(([^()]{0,60}?(\d{4}))\))?`, "g");
const SHORT = new RegExp(String.raw`(\d{1,3})\s+(${REPORTER})\s+at\s+(\d{1,4}(?:\s?[-–]\s?\d{1,4})?)`, "g");
const SUB = String.raw`(?:\([a-zA-Z0-9]{1,4}\))*`;
const OTHER: { kind: AuthorityKind; re: RegExp }[] = [
  { kind: "statute", re: new RegExp(String.raw`N\.J\.S\.A\.\s+\d+[A-Z]?:\d+[A-Z]?(?:-\d+(?:\.\d+)?[a-z]?)?${SUB}(?:\s+to\s+-\d+(?:\.\d+)?)?`, "g") },
  { kind: "statute", re: new RegExp(String.raw`N\.J\.\s?Stat\.\s?Ann\.\s+§+\s*\d+[A-Z]?:\d+[A-Z]?(?:-\d+(?:\.\d+)?)?${SUB}`, "g") },
  { kind: "statute", re: new RegExp(String.raw`\d+\s+U\.S\.C\.(?:A\.)?\s+§+\s*\d+[a-z]*(?:-\d+)?${SUB}`, "g") },
  { kind: "rule", re: new RegExp(String.raw`(?<![A-Za-z.])R(?:ule)?\.\s+\d:\d+[A-Z]?(?:-\d+[A-Z]?)?${SUB}`, "g") },
  { kind: "rule", re: new RegExp(String.raw`Fed\.\s?R\.\s?(?:Civ|Evid|App)\.(?:\s?P\.)?\s+\d+(?:\.\d+)?${SUB}`, "g") },
  { kind: "rule", re: new RegExp(String.raw`L\.\s?Civ\.\s?R\.\s+\d+\.\d+${SUB}`, "g") },
  { kind: "rule", re: new RegExp(String.raw`N\.J\.R\.E\.\s+\d+${SUB}`, "g") },
  { kind: "regulation", re: /N\.J\.A\.C\.\s+\d+[A-Z]?:\d+[A-Z]?(?:-\d+(?:\.\d+)?)?/g },
  { kind: "regulation", re: /\d+\s+C\.F\.R\.\s+§+\s*\d+\.\d+[a-z]?/g },
  { kind: "unpublished", re: /\b(?:19|20)\d{2}\s+WL\s+\d{3,}/g },
  { kind: "unpublished", re: /\b(?:19|20)\d{2}\s+(?:[A-Z][A-Za-z.]*\s+){1,4}LEXIS\s+\d+/g },
  { kind: "unpublished", re: /\bNo\.\s+A-\d{3,4}-\d{2}(?:T\d)?\b/g },
];

const tidyReporter = (r: string) => r.replace(/\s+/g, " ").replace(/^N\.J\.Super\./, "N.J. Super.").replace(/^F\.(\d)/, "F.$1").replace(/^F\.Supp\./, "F. Supp.");
const SIGNAL = /^(?:(?:See|Accord|Cf\.|Compare|Contra|But|E\.g\.,?|also|generally|with|and|In|Under|As|Citing|citing|quoting|Quoting|Per)\s+)+/;
const CONNECT = "of|the|and|for|ex|rel\\.|de|la|&|on|in|to|at";
const NAME = new RegExp(String.raw`((?:In re|In the Matter of|Matter of|Ex parte|Estate of)\s+[^;:]{2,80}?|(?:[A-Z][\w.'’&-]*,?)(?:\s+(?:[A-Z0-9][\w.'’&-]*,?|${CONNECT}))*\s+v\.\s+(?:(?!\sv\.\s|\d{1,3}\s+[A-Z])[^;:()]){2,90}?),\s*$`);

/** The case name sitting immediately before a reporter citation, if there is one. */
export function nameBefore(pre: string): string | undefined {
  const m = pre.slice(-200).match(NAME);
  if (!m) return undefined;
  let name = m[1].replace(/\s+/g, " ").trim();
  if (!/^(In re|In the Matter|Matter of|Ex parte|Estate of)/.test(name)) name = name.replace(SIGNAL, "");
  return name.replace(/^[a-z]+\s+/, "").trim() || undefined;
}

/** Every authority cited in the text, in order of appearance, one entry per citation. */
export function findAuthorities(text: string): (Omit<Authority, "refs" | "pinpoints"> & { start: number; end: number; pinpoint?: string; short?: boolean })[] {
  const out: (Omit<Authority, "refs" | "pinpoints"> & { start: number; end: number; pinpoint?: string; short?: boolean })[] = [];
  const taken: [number, number][] = [];
  for (const m of text.matchAll(CASE)) {
    const reporter = tidyReporter(m[2]);
    const key = `${m[1]} ${reporter} ${m[3]}`;
    const paren = m[5]?.trim();
    const court = paren?.replace(/,?\s*\d{4}$/, "").replace(/,\s*$/, "").trim() || undefined;
    const name = nameBefore(text.slice(Math.max(0, m.index! - 200), m.index!));
    out.push({ kind: "case", key, display: `${name ? name + ", " : ""}${key}${paren ? ` (${paren})` : ""}`, name, volume: +m[1], reporter, page: +m[3], court, year: m[6] ? +m[6] : undefined,
      start: m.index!, end: m.index! + m[0].length, pinpoint: m[4]?.replace(/^,\s*/, "").trim() || undefined });
    taken.push([m.index!, m.index! + m[0].length]);
  }
  for (const m of text.matchAll(SHORT))
    out.push({ kind: "case", key: `${m[1]} ${tidyReporter(m[2])}`, display: "", volume: +m[1], reporter: tidyReporter(m[2]), start: m.index!, end: m.index! + m[0].length, pinpoint: m[3], short: true });
  for (const { kind, re } of OTHER)
    for (const m of text.matchAll(re)) {
      if (taken.some(([a, b]) => m.index! >= a && m.index! < b)) continue;
      const display = m[0].replace(/\s+/g, " ");
      // Subsections fold into their section so "59:4-2(a)" and "59:4-2" share one table entry.
      const key = kind === "unpublished" ? display : display.replace(/(\([a-zA-Z0-9]{1,4}\))+$/, "");
      out.push({ kind, key, display: key, start: m.index!, end: m.index! + m[0].length, pinpoint: display !== key ? display.slice(key.length) : undefined });
    }
  return out.sort((a, b) => a.start - b.start);
}

/** Merge citations across the document into one entry per authority. */
export function collectAuthorities(units: Unit[]): Authority[] {
  const byKey = new Map<string, Authority>();
  for (const u of units)
    for (const a of findAuthorities(u.text)) {
      let hit = byKey.get(a.key);
      if (a.short) {
        // "142 N.J. at 540" belongs to whichever full citation shares the volume and reporter.
        hit = [...byKey.values()].find((x) => x.kind === "case" && x.volume === a.volume && x.reporter === a.reporter);
        if (!hit) continue;
      } else if (!hit) {
        const { start: _s, end: _e, pinpoint: _p, short: _sh, ...rest } = a;
        hit = { ...rest, refs: [], pinpoints: [] };
        byKey.set(a.key, hit);
      } else if (!hit.name && a.name) { hit.name = a.name; hit.display = a.display; }
      if (!hit.refs.includes(u.ref)) hit.refs.push(u.ref);
      if (a.pinpoint && !hit.pinpoints.includes(a.pinpoint)) hit.pinpoints.push(a.pinpoint);
    }
  return [...byKey.values()];
}

const HEADINGS: [AuthorityKind, string][] = [["case", "Cases"], ["statute", "Statutes"], ["rule", "Court Rules"], ["regulation", "Regulations"], ["unpublished", "Unpublished Opinions"]];
const sortKey = (a: Authority) => squash((a.name ?? a.display).replace(/^(In re|In the Matter of|Matter of|Ex parte|State v\.|United States v\.)\s+/i, (s) => (/State|United/.test(s) ? s : "")));

/** Table of authorities, grouped and alphabetised. An authority cited on five or more pages is marked passim. */
export function tableOfAuthorities(auths: Authority[], refLabel = "Page"): { heading: string; entries: { display: string; refs: string }[] }[] {
  return HEADINGS.map(([kind, heading]) => ({
    heading,
    entries: auths.filter((a) => a.kind === kind).sort((a, b) => sortKey(a).localeCompare(sortKey(b), "en", { numeric: true }))
      .map((a) => ({ display: a.display, refs: a.refs.length >= 5 && refLabel === "Page" ? "passim" : [...a.refs].sort((x, y) => x - y).join(", ") })),
  })).filter((g) => g.entries.length);
}

/** Citation-form screen. These follow the New Jersey Manual on Style and the Bluebook as recalled; each message says what to check. */
export function checkForm(units: Unit[], forum: Forum): Finding[] {
  const findings: Finding[] = [];
  for (const u of units)
    for (const a of findAuthorities(u.text)) {
      const at = { para: u.ref, cite: a.display || a.key };
      if (a.kind === "case" && !a.short) {
        if (!a.year) findings.push({ ...at, severity: "warn", code: "NO_YEAR", message: `"${a.key}" has no year parenthetical.` });
        if (!a.name) findings.push({ ...at, severity: "info", code: "NO_CASE_NAME", message: `No case name found before "${a.key}". If this is a first citation, give the full name.` });
        if (a.reporter === "N.J. Super." && a.year && !/Div\.|Ch\.|Cty\.|Tax/.test(a.court ?? ""))
          findings.push({ ...at, severity: "warn", code: "NO_COURT", message: `"${a.key}" is a Superior Court reporter cite with no court in the parenthetical. Say which: (App. Div. ${a.year}), (Law Div. ${a.year}) or (Ch. Div. ${a.year}).` });
        if (a.reporter === "N.J." && a.court)
          findings.push({ ...at, severity: "info", code: "EXTRA_COURT", message: `"${a.key}" is a Supreme Court cite; the parenthetical needs only the year, not "${a.court}".` });
        if (/^F\.(\s?Supp|\dd|\dth|$|\s?App)/.test(a.reporter ?? "") && a.year && !a.court)
          findings.push({ ...at, severity: "warn", code: "NO_COURT", message: `"${a.key}" is a federal reporter cite with no court in the parenthetical (for example "3d Cir. ${a.year}" or "D.N.J. ${a.year}").` });
        if (!a.pinpoint) findings.push({ ...at, severity: "info", code: "NO_PIN", message: `"${a.name ?? a.key}" is cited without a pinpoint page.` });
      }
      if (a.kind === "statute" && /Stat\.\s?Ann/.test(a.display) && forum === "nj-state")
        findings.push({ ...at, severity: "info", code: "STATE_FORM", message: `New Jersey state courts cite "N.J.S.A." rather than "${a.display.split("§")[0].trim()}".` });
    }
  return findings;
}

/** Quotations of five words or more, each paired with the authority cited right after it. */
export function findQuotes(text: string): { quote: string; key: string; name?: string }[] {
  const auths = findAuthorities(text).filter((a) => a.kind === "case");
  const out: { quote: string; key: string; name?: string }[] = [];
  for (const m of text.matchAll(/[“"]([^“”"]{25,1200})[”"]/g)) {
    if (m[1].trim().split(/\s+/).length < 5) continue;
    const end = m.index! + m[0].length;
    const next = auths.find((a) => a.start >= end && a.start - end < 260);
    if (!next) continue;
    const full = next.short ? auths.find((a) => !a.short && a.volume === next.volume && a.reporter === next.reporter) : next;
    out.push({ quote: m[1].trim(), key: full?.key ?? next.key, name: full?.name });
  }
  return out;
}
