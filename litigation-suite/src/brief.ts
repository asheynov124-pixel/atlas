// Brief writing. The structure screen is deterministic. The drafter writes an argument section from two inputs
// only, verified facts and verified authorities, and anything it cites outside them is struck.
import { z } from "zod";
import { findAuthorities } from "./authorities.ts";
import { findRecordCites } from "./cites.ts";
import { type ModelProvider, quoteAppears } from "./model.ts";
import type { MemoPoint } from "./research.ts";
import type { ProposedFact } from "./sumf.ts";
import type { Finding, Forum, Para, RecordDoc } from "./types.ts";

/** Length limits recalled from R. 1:6-5 and L. Civ. R. 7.2(b); confirm against the current rule and the judge's preferences. */
export const LIMITS: Record<Forum, { brief: number; reply: number; rule: string }> = {
  "nj-state": { brief: 40, reply: 15, rule: "R. 1:6-5" },
  dnj: { brief: 40, reply: 15, rule: "L. Civ. R. 7.2(b)" },
};

const HEADING = /^(?:POINT\s+[IVXLC\d]+|[IVXLC]+\.|[A-Z]\.)\s*\S/;
const SECTION = { prelim: /^PRELIMINARY STATEMENT\b/i, facts: /^(?:COUNTER-?|PRELIMINARY )?STATEMENT OF (?:MATERIAL )?FACTS\b|^FACTUAL BACKGROUND\b|^STATEMENT OF FACTS AND PROCEDURAL HISTORY\b/i, argument: /^(?:LEGAL )?ARGUMENT\b/i, conclusion: /^CONCLUSION\b/i };

export interface BriefShape { sections: Partial<Record<keyof typeof SECTION, number>>; headings: { para: number; text: string }[]; words: number }

export function shapeOf(paras: Para[]): BriefShape {
  const sections: BriefShape["sections"] = {};
  const headings: BriefShape["headings"] = [];
  for (const p of paras) {
    let t = p.text.trim();
    if (/\.{5,}/.test(t) || /^TABLE OF /i.test(t)) continue; // a table of contents repeats every heading; read the body
    // "POINT II" alone on its line: the heading's words are the capitalised lines under it.
    if (/^POINT\s+[IVXLC\d]+\.?$/i.test(t)) for (let j = p.index + 1; paras[j] && /^[^a-z]{8,}$/.test(paras[j].text.trim()) && !/^POINT\s/i.test(paras[j].text.trim()); j++) t += " " + paras[j].text.trim();
    for (const [k, re] of Object.entries(SECTION) as [keyof typeof SECTION, RegExp][]) if (sections[k] === undefined && re.test(t) && t.length < 90) sections[k] = p.index;
    if (HEADING.test(t) && t.length < 400 && (/^POINT/i.test(t) || t === t.toUpperCase() || sections.argument !== undefined)) headings.push({ para: p.index, text: t });
  }
  // Many briefs go straight from the facts to "POINT I" with no "LEGAL ARGUMENT" banner; the first point is where argument starts.
  if (sections.argument === undefined) { const first = headings.find((h) => /^POINT/i.test(h.text)); if (first) sections.argument = first.para - 1; }
  return { sections, headings, words: paras.reduce((n, p) => n + p.text.split(/\s+/).filter(Boolean).length, 0) };
}

/** Structure and support screen for a motion brief. `pages` is the page count of the filed PDF, when known. */
export function checkBrief(paras: Para[], record: RecordDoc[], forum: Forum, opts: { reply?: boolean; pages?: number } = {}): Finding[] {
  const out: Finding[] = [];
  const s = shapeOf(paras);
  const lim = LIMITS[forum];
  const miss = (k: keyof typeof SECTION, label: string) => { if (s.sections[k] === undefined) out.push({ para: 0, severity: k === "argument" ? "error" : "warn", code: "NO_SECTION", message: `No "${label}" heading was found.` }); };
  miss("prelim", "Preliminary Statement"); if (!opts.reply) miss("facts", "Statement of Facts"); miss("argument", "Legal Argument"); miss("conclusion", "Conclusion");
  const max = opts.reply ? lim.reply : lim.brief;
  if (opts.pages !== undefined && opts.pages > max) out.push({ para: 0, severity: "error", code: "OVER_LENGTH", message: `${opts.pages} pages; the limit recalled from ${lim.rule} is ${max} for ${opts.reply ? "a reply" : "a brief"}, exclusive of tables. Confirm the rule, then cut or move for leave.` });
  else if (opts.pages === undefined && s.words > max * 300) out.push({ para: 0, severity: "warn", code: "LIKELY_OVER_LENGTH", message: `About ${s.words.toLocaleString("en-US")} words, likely more than ${max} pages (${lim.rule}, as recalled).` });
  // Facts: every paragraph of the statement of facts should cite the record.
  const end = s.sections.argument ?? paras.length;
  if (s.sections.facts !== undefined)
    for (const p of paras.filter((x) => x.index > s.sections.facts! && x.index < end && x.text.trim().split(/\s+/).length >= 12))
      if (!findRecordCites(p.text, record).length && !HEADING.test(p.text.trim())) out.push({ para: p.index, severity: "warn", code: "FACT_WITHOUT_CITE", message: "A paragraph in the statement of facts cites nothing in the record." });
  // Argument: a point with no authority, and headings that are labels rather than arguments.
  const arg = s.headings.filter((h) => s.sections.argument === undefined || h.para > s.sections.argument);
  arg.forEach((h, i) => {
    const stop = arg[i + 1]?.para ?? s.sections.conclusion ?? paras.length;
    const body = paras.filter((p) => p.index > h.para && p.index < stop).map((p) => p.text).join("\n");
    if (body.trim() && !findAuthorities(body).length) out.push({ para: h.para, severity: "warn", code: "POINT_WITHOUT_AUTHORITY", message: `This point cites no authority: "${h.text.slice(0, 90)}"` });
    if (/^POINT/i.test(h.text) && h.text.replace(/^POINT\s+[IVXLC\d]+[.:]?\s*/i, "").split(/\s+/).length < 6) out.push({ para: h.para, severity: "info", code: "WEAK_HEADING", message: `Point heading is a label, not an argument: "${h.text}". A heading should state the conclusion and the reason, so the table of contents reads as the argument in miniature.` });
  });
  if (s.sections.conclusion !== undefined && !/\b(?:grant|deny|dismiss|enter|affirm|reverse|bar|compel|strike)\w*\b/i.test(paras.filter((p) => p.index > s.sections.conclusion!).map((p) => p.text).join(" ")))
    out.push({ para: s.sections.conclusion, severity: "warn", code: "NO_RELIEF", message: "The conclusion does not say what the court should do." });
  return out;
}

const Draft = z.object({ heading: z.string().describe("A point heading that states the conclusion and the reason, in capitals."), paragraphs: z.array(z.string()) });
export interface ArgumentDraft { heading: string; paragraphs: string[]; struck: string[] }

/**
 * Draft one argument point. The model may cite only the authorities and record facts handed to it. Afterwards any
 * sentence citing an authority or exhibit outside those lists, or quoting words that are in none of the verified
 * quotations, is struck and reported.
 */
export async function draftArgument(point: string, facts: ProposedFact[], authorities: MemoPoint[], forum: Forum, model: ModelProvider): Promise<ArgumentDraft> {
  const res = await model.json({
    schema: Draft,
    system: `You draft one point of a ${forum === "dnj" ? "District of New Jersey" : "New Jersey Superior Court"} motion brief. Plain English, short sentences, no adverbs doing the work of evidence, no string cites, no "clearly". Lead with the rule, apply it to the record, meet the adversary's best authority head on. Cite ONLY the authorities and record facts listed, exactly as given; quote only words that appear in the quotations provided. If the materials do not support a step in the argument, leave the step out. Do not add a case from memory under any circumstances.`,
    user: `POINT TO ARGUE: ${point}\n\nRECORD FACTS (cite as shown):\n${facts.map((f) => `- ${f.fact} ${f.cite}`).join("\n")}\n\nAUTHORITIES (cite as shown; quotation is verified):\n${authorities.map((a) => `- ${a.authority}${a.adverse ? " [ADVERSE: address it]" : ""}: ${a.proposition} "${a.quote}"`).join("\n")}`,
  });
  const okCites = new Set(authorities.flatMap((a) => findAuthorities(a.authority).map((x) => x.key)));
  const okExhibits = new Set(facts.flatMap((f) => findRecordCites(f.cite).map((c) => c.label)));
  const quotes = authorities.map((a) => a.quote).join(" \n ") + facts.map((f) => f.quote).join(" \n ");
  const struck: string[] = [];
  const paragraphs = res.paragraphs.map((p) => {
    const bad = findAuthorities(p).some((a) => a.kind === "case" && !okCites.has(a.key) && !(a.short && [...okCites].some((k) => k.startsWith(a.key))))
      || findRecordCites(p).some((c) => c.label && !okExhibits.has(c.label))
      || [...p.matchAll(/[“"]([^“”"]{20,})[”"]/g)].some((m) => !quoteAppears(m[1], quotes));
    if (bad) { struck.push(p); return ""; }
    return p;
  }).filter(Boolean);
  return { heading: res.heading, paragraphs, struck };
}
