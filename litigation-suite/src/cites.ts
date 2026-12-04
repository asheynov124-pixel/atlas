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
export function findRecordCites(text: string, record: RecordDoc[] = []): RecordCite[] {
  const aliases = record.flatMap((d) => d.aliases).filter((a) => a.length > 2).sort((a, b) => b.length - a.length);
  const aliasAlt = aliases.length ? `|(${aliases.map((a) => esc(a.replace(/\.$/, ""))).join("|")})\\.?` : "";
  const anchor = new RegExp(`\\bEx(?:h(?:ibit)?)?\\.?\\s+["“]?([A-Z]{1,2}|\\d{1,3})["”]?(?![A-Za-z0-9])${aliasAlt}`, "g");
  const out: RecordCite[] = [];
  for (const m of text.matchAll(anchor)) {
    const start = m.index!;
    let end = start + m[0].length;
    const base = m[1] ? { label: m[1] } : { alias: m[2] };
    let found = locatorAt(text.slice(end));
    if (!found) { out.push({ raw: m[0], start, end, ...base, loc: { kind: "whole" } }); continue; }
    while (found) {
      const citeEnd: number = end + found.len;
      out.push({ raw: text.slice(start, citeEnd), start, end: citeEnd, ...base, loc: found.loc });
      end = citeEnd;
      const more = text.slice(end).match(MORE);
      if (!more) break;
      found = locatorAt(text.slice(end + more[0].length));
      if (found) end += more[0].length;
    }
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
