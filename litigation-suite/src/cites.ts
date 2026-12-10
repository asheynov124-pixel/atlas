import type { Locator, RecordCite, RecordDoc } from "./types.ts";

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const DASH = "(?:-|–|—|to)";
const PAGELINE = new RegExp(`^\\s*,?\\s*(?:at\\s+)?(?:T\\s?)?(\\d{1,4}):(\\d{1,2})(?:\\s*${DASH}\\s*(?:(\\d{1,4}):)?(\\d{1,2}))?`);
const PARA = new RegExp(`^\\s*,?\\s*(?:at\\s+)?(?:¶+|paras?\\.?|paragraphs?)\\s*(\\d{1,4})(?:\\s*${DASH}\\s*(\\d{1,4}))?`, "i");
const PAGE = new RegExp(`^\\s*,?\\s*(?:at\\s+(?:pp?\\.\\s*)?|pp?\\.\\s*)(\\d{1,4})(?:\\s*${DASH}\\s*(\\d{1,4}))(?![:\\d])|^\\s*,?\\s*(?:at\\s+(?:pp?\\.\\s*)?|pp?\\.\\s*)(\\d{1,4})(?![:\\d])`);
const MORE = /^\s*(?:,|;|and)\s*(?=(?:T\s?)?\d{1,4}:\d)/;

function locatorAt(rest: string): { loc: Locator; len: number } | undefined {
  let m = rest.match(PAGELINE);
  if (m) return { loc: { kind: "pageline", p1: +m[1], l1: +m[2], p2: +(m[3] ?? m[1]), l2: +(m[4] ?? m[2]) }, len: m[0].length };
  m = rest.match(PARA);
  if (m) return { loc: { kind: "para", n1: +m[1], n2: +(m[2] ?? m[1]) }, len: m[0].length };
  m = rest.match(PAGE);
  if (m) return { loc: { kind: "page", p1: +(m[1] ?? m[3]), p2: +(m[2] ?? m[1] ?? m[3]) }, len: m[0].length };
  return undefined;
}

/** Find every cite to the motion record: "Ex. A at 45:3-10", "Exhibit C at 2", "Okafor Cert. ¶ 4", "Rivera Dep. 44:1-45:6". */
/**
 * `carry` is the last cite of the paragraph before, so that an opening "Id. at ¶ 19" resolves to that exhibit.
 * "Exhs. 15 & 16" yields a cite to each exhibit.
 */
export function findRecordCites(text: string, record: RecordDoc[] = [], carry?: RecordCite): RecordCite[] {
  const aliases = record.flatMap((d) => d.aliases).filter((a) => a.length > 2).sort((a, b) => b.length - a.length);
  const aliasAlt = aliases.length ? `|(${aliases.map((a) => esc(a.replace(/\.$/, ""))).join("|")})\\.?` : "";
  const anchor = new RegExp(`\\bEx(?:h(?:ibit)?)?s?\\.?\\s+["“]?([A-Z]{1,2}|\\d{1,3})["”]?(?![A-Za-z0-9])((?:\\s*(?:,|&|and)\\s*["“]?(?:[A-Z]{1,2}|\\d{1,3})["”]?(?![A-Za-z0-9]))*)|\\b([Ii]d)\\s?\\.${aliasAlt}`, "g");
  const out: RecordCite[] = [];
  let consumed = 0;
  for (const m of text.matchAll(anchor)) {
    const start = m.index!;
    if (start < consumed) continue; // a document's name inside the parenthetical of a cite already read
    let end = start + m[0].length;
    const prev = out[out.length - 1] ?? carry;
    if (m[3] && !prev) continue; // "Id." with nothing before it
    const base: { label?: string; alias?: string } = m[1] ? { label: m[1] } : m[3] ? { label: prev!.label, alias: prev!.alias } : { alias: m[4] };
    // Only the plural form ("Exhs. 15 & 16", "Exhibits A and B") names more than one exhibit.
    const plural = /^Ex(?:h(?:ibit)?)?s/i.test(m[0]);
    const others = plural && m[2] ? [...m[2].matchAll(/[A-Z]{1,2}|\d{1,3}/g)].map((x) => x[0]) : [];
    if (!plural && m[2]) end -= m[2].length;
    // "Exh. 13 (CBP 30(b)(6) depo.) at 85:3-12": a describing parenthetical may sit between the label and the pinpoint.
    const paren = text.slice(end).match(/^\s*\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/);
    if (paren) { end += paren[0].length; consumed = end; }
    let found = locatorAt(text.slice(end));
    // A bare "Id." points where the cite before it pointed.
    if (!found) { out.push({ raw: m[0], start, end, ...base, loc: m[3] ? prev!.loc : { kind: "whole" } }); continue; }
    const first = out.length;
    while (found) {
      const citeEnd: number = end + found.len;
      out.push({ raw: text.slice(start, citeEnd), start, end: citeEnd, ...base, loc: found.loc });
      end = citeEnd;
      const more = text.slice(end).match(MORE);
      if (!more) break;
      found = locatorAt(text.slice(end + more[0].length));
      if (found) end += more[0].length;
    }
    // The same pinpoints apply to each further exhibit named with the first.
    for (const label of others) for (const c of out.slice(first)) out.push({ ...c, label, alias: undefined });
  }
  return out;
}

export function docFor(cite: RecordCite, record: RecordDoc[]): RecordDoc | undefined {
  if (cite.label) return record.find((d) => d.label === cite.label);
  const a = cite.alias!.toLowerCase();
  return record.find((d) => d.aliases.some((x) => x.replace(/\.$/, "").toLowerCase() === a));
}

/** Citations to opinions that are not in an official reporter. */
export function findUnpublished(text: string): string[] {
  const pats = [/\b(?:19|20)\d{2}\s+WL\s+\d{3,}/g, /\b(?:19|20)\d{2}\s+(?:[A-Z][A-Za-z.]*\s+){1,4}LEXIS\s+\d+/g, /\bNo\.\s+A-\d{3,4}-\d{2}(?:T\d)?\b/g];
  return pats.flatMap((p) => [...text.matchAll(p)].map((m) => m[0]));
}
