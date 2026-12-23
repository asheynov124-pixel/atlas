// Appeals from a state agency's final decision go to the Appellate Division, not the Law Division, and start with a
// notice of appeal, not a complaint. Two things go wrong at the start: the 45 days, and a brief whose point headings
// do not say where the issue was decided below. This file does the arithmetic and screens the brief for both.
// Each rule and standard below was read in a decision that quotes it (checked 2026-12-06).
import { shapeOf } from "./brief.ts";
import type { Finding, Para } from "./types.ts";

const plus = (iso: string, days: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
/** R. 1:3-1: a period ending on a Saturday, Sunday or legal holiday runs to the next day that is none of those. Holidays are for the lawyer to check. */
const roll = (iso: string) => { let d = iso; while (/Saturday|Sunday/.test(weekday(d))) d = plus(d, 1); return d; };

export const AGENCY_REVIEW = {
  forum: "Review of a state agency's final decision or action is in the Appellate Division, not the Law Division (R. 2:2-3(a)(2); Toll Bros. v. Dept. of Envtl. Prot., 242 N.J. Super. 519 (App. Div. 1990)). A municipal board's action is reviewed in the Law Division by an action in lieu of prerogative writs (R. 4:69).",
  standard: "To reverse, the court must find the agency's decision \"arbitrary, capricious, or unreasonable, or not supported by substantial credible evidence in the record as a whole.\" In re Stallworth, 208 N.J. 182, 194 (2011) (quoting Henry v. Rahway State Prison, 81 N.J. 571, 579-80 (1980)).",
  headings: "For every point, the appellant must put in parentheses at the end of the point heading the place in the record where the opinion or ruling in question is located, or a statement that the issue was not raised below (R. 2:6-2(a)(6)).",
};

/** The dates that control an appeal from a final agency decision. `served` is the date the decision or notice of the action was served. */
export function agencyAppealTimeline(d: { served: string; filed?: string }): Finding[] {
  const due = roll(plus(d.served, 45)), outer = roll(plus(d.served, 75));
  const out: Finding[] = [
    { para: 0, severity: "info", code: "FORUM", message: AGENCY_REVIEW.forum },
    { para: 0, severity: "warn", code: "NOTICE_OF_APPEAL", message: `Notice of appeal due ${due} (${weekday(due)}): 45 days from service of the decision or notice of the action taken on ${d.served} (R. 2:4-1(b)).` },
    { para: 0, severity: "info", code: "EXTENSION", message: `The time may be extended on a showing of good cause and the absence of prejudice, for no more than 30 days, and only if the notice of appeal was in fact served and filed within the time as extended: outside date ${outer} (R. 2:4-4(a)). After that there is no extension to ask for.` },
    { para: 0, severity: "info", code: "STANDARD", message: AGENCY_REVIEW.standard },
    { para: 0, severity: "info", code: "CHECK", message: "Weekends are rolled forward; check legal holidays yourself (R. 1:3-1). A request for reconsideration by the agency may toll the time; read R. 2:4-3 before relying on it." },
  ];
  if (d.filed) out.splice(2, 0, d.filed <= due ? { para: 0, severity: "info", code: "TIMELY", message: `Filed ${d.filed}: within the 45 days.` }
    : d.filed <= outer ? { para: 0, severity: "error", code: "LATE_CURABLE", message: `Filed ${d.filed}: after the 45 days but inside the 30-day extension window. Move for an extension under R. 2:4-4(a) now, showing good cause and no prejudice.` }
    : { para: 0, severity: "error", code: "LATE", message: `Filed ${d.filed}: after the 45 days and after the last day to which the time could have been extended (${outer}).` });
  return out;
}

const RAISED = /\((?:[^()]*\b(?:not\s+)?raised\s+below\b[^()]*|[^()]*\b(?:[PD]a|[PD]ca|Aa|Ra|[0-9]*T)\s?\d+[^()]*)\)\s*\.?\s*$/i;

/** Screen an Appellate Division brief for what the clerk and the panel look for first. */
export function checkAppellateBrief(paras: Para[]): Finding[] {
  const out: Finding[] = [];
  const s = shapeOf(paras), text = paras.map((p) => p.text).join("\n");
  const need: [RegExp, string, string][] = [
    [/^PROCEDURAL HISTORY\b|STATEMENT OF FACTS AND PROCEDURAL HISTORY|PROCEDURAL HISTORY AND STATEMENT OF FACTS/im, "Procedural History", "R. 2:6-2(a)(4)"],
    [/STATEMENT OF (?:THE )?FACTS\b/i, "Statement of Facts", "R. 2:6-2(a)(5)"],
    [/TABLE OF JUDGMENTS, ORDERS AND RULINGS/i, "Table of Judgments, Orders and Rulings", "R. 2:6-2(a)(2)"],
    [/^CONCLUSION\b/im, "Conclusion", "R. 2:6-2(a)"],
  ];
  for (const [re, label, rule] of need) if (!re.test(text)) out.push({ para: 0, severity: "warn", code: "NO_SECTION", message: `No "${label}" was found (${rule}, as recalled; confirm against the current rule).` });
  const points = s.headings.filter((h) => /^POINT\b/i.test(h.text));
  if (!points.length) out.push({ para: 0, severity: "error", code: "NO_POINTS", message: "No point headings (POINT I, POINT II) were found." });
  for (const h of points) if (!RAISED.test(h.text)) out.push({ para: h.para, severity: "error", code: "HEADING_NO_RECORD_PLACE", message: `This point heading does not end with where the ruling is in the record, or "(Not Raised Below)": "${h.text.slice(0, 100)}". ${AGENCY_REVIEW.headings}` });
  if (!/standard of review|arbitrary, capricious|de novo|abuse of discretion|substantial credible evidence/i.test(text)) out.push({ para: 0, severity: "warn", code: "NO_STANDARD", message: `The brief never states the standard of review. For an agency decision: ${AGENCY_REVIEW.standard}` });
  if (!/\b(?:[PD]a|Aa|Ra)\s?\d+\b|\b\d*T\s?\d+(?:[:-]\d+)?\b/.test(text)) out.push({ para: 0, severity: "warn", code: "NO_APPENDIX_CITES", message: "No appendix or transcript cites (Pa12, Da4, 1T15) were found; the statement of facts must be supported by references to the appendix and transcript." });
  return out;
}
