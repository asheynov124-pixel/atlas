// Expert work: a screen of an expert report for the gaps that support a motion to bar, a check of the facts the
// expert assumed against the record, and an outline for the expert's deposition.
import { z } from "zod";
import { sentences } from "./citator.ts";
import { type ModelProvider, quoteAppears } from "./model.ts";
import type { Finding, Forum, RecordDoc } from "./types.ts";

const OPINION = /\b(?:in my (?:professional )?opinion|it is my (?:professional |expert )?opinion|I (?:conclude|opine|believe|find) that|my conclusion is|I am of the opinion)\b/i;
const BASIS = /\bbecause\b|\bbased (?:up)?on\b|\bas (?:shown|demonstrated|measured|documented|reflected)\b|\bpursuant to\b|\baccording to\b|\bin accordance with\b|\bmeasur(?:ed|ement)|\btest(?:ed|ing)\b|\bstandards?\b|\bcodes?\b|\bsection\b|§|\bBates\b|\bDoc\.\s|\bdeposition\b|\btestified\b|\bASTM\b|\bANSI\b|\bOSHA\b|\bMUTCD\b|\bliterature\b|\bstud(?:y|ies)\b|\bdata\b/i;

/**
 * Screen an expert report. In New Jersey an expert must give the why and wherefore of the opinion, not a bare
 * conclusion (the net-opinion rule, applied under N.J.R.E. 703; recalled from memory and not re-checked). In
 * federal court the report must contain the six items listed in Fed. R. Civ. P. 26(a)(2)(B).
 */
export function screenExpertReport(pages: { n: number; text: string }[], forum: Forum): Finding[] {
  const out: Finding[] = [];
  const all = pages.map((p) => p.text).join("\n");
  pages.forEach((p) => {
    const ss = sentences(p.text.replace(/\n/g, " "));
    ss.forEach((s, i) => {
      if (!OPINION.test(s)) return;
      const around = `${ss[i - 1] ?? ""} ${s} ${ss[i + 1] ?? ""}`;
      // "Based upon my training, background and education" names the witness, not a reason. Set that clause aside and see what is left.
      const sayso = /\bbased (?:up)?on\b[^.;]{0,260}?\b(?:training|experience|education|background)\b(?:[^.;]{0,200}?\b(?:nationwide|nationally|experience|education|field)\b)?/gi;
      if (sayso.test(s) && !BASIS.test(s.replace(sayso, " ")) && !BASIS.test(`${ss[i + 1] ?? ""}`))
        out.push({ para: p.n, severity: "warn", code: "EXPERIENCE_ONLY", message: `Page ${p.n}: the only basis given for this opinion is the expert's own training and experience; no standard, source, measurement or record fact is tied to it. Candidate for a net-opinion or Rule 702 challenge.`, passage: s });
      else if (!BASIS.test(around))
        out.push({ para: p.n, severity: "warn", code: "BARE_OPINION", message: `Page ${p.n}: an opinion is stated with no reason, measurement, standard or source beside it. Candidate for a net-opinion challenge.`, passage: s });
    });
  });
  const need = (code: string, re: RegExp, message: string, severity: Finding["severity"] = "warn") => { if (!re.test(all)) out.push({ para: 0, severity, code, message }); };
  need("NO_STANDARD", /\b(?:standards?|codes?|regulations?|guidelines?|ASTM|ANSI|OSHA|MUTCD|AASHTO|IBC|BOCA|N\.J\.A\.C\.|peer[- ]reviewed|literature|treatise)\b/i, "The report cites no objective standard, code, regulation or literature. An opinion resting only on the expert's say-so is the classic net opinion.");
  need("NO_MATERIALS", /\b(?:documents?|materials?|records?) (?:reviewed|considered|relied)\b|\bI (?:have )?reviewed\b|\breview of\b/i, "The report does not list the facts, data or materials the expert considered.");
  need("NO_METHOD", /\bmethod(?:ology)?\b|\binspect(?:ed|ion)\b|\bmeasur(?:ed|ement)|\btest(?:ed|ing)\b|\bexamin(?:ed|ation)\b|\bcalculat|\b(?:site |in-? ?person )?visit(?:ed)?\b|\baudit(?:ed)?\b/i, "The report describes no method: no inspection, visit, measurement, testing, examination or calculation.");
  need("NO_CERTAINTY", /reasonable (?:degree of )?(?:\w+ ){0,3}(?:certainty|probability)/i, "No opinion is stated to a reasonable degree of certainty or probability in the expert's field.", "info");
  if (forum === "dnj") {
    need("NO_QUALIFICATIONS", /\bcurriculum vitae\b|\bC\.?V\.?\b|\bqualifications\b|\bpublications?\b/i, "Fed. R. Civ. P. 26(a)(2)(B)(iv): no statement of qualifications or list of publications from the previous 10 years.");
    need("NO_PRIOR_TESTIMONY", /\b(?:I|witness) (?:have |has )?(?:previously )?testified\b|\btestified as an expert\b|\b(?:prior|previous|expert) testimony\b|\bcases in which\b|\btestimony (?:history|list)\b|\bdepositions? and (?:court|trial) testimony\b/i, "Fed. R. Civ. P. 26(a)(2)(B)(v): no list of cases in which the witness testified in the previous 4 years.");
    need("NO_COMPENSATION", /\bcompensat|\bhourly rate\b|\bfee(?:s| schedule)?\b|\$\s?\d+\s*(?:per|\/)\s*hour/i, "Fed. R. Civ. P. 26(a)(2)(B)(vi): no statement of the compensation to be paid.");
    need("NO_EXHIBITS", /\bexhibits?\b|\bphotographs?\b|\bfigures?\b|\bappendix\b/i, "Fed. R. Civ. P. 26(a)(2)(B)(iii): no exhibits identified that will be used to summarize or support the opinions.", "info");
  }
  return out;
}

const Premises = z.object({ premises: z.array(z.object({
  reportPage: z.number().int(), assumed: z.string().describe("The fact the expert assumed, quoted exactly from the report."),
  status: z.enum(["supported", "contradicted", "not in record"]),
  exhibit: z.string().describe("Exhibit label of the record source, or empty."), page: z.number().int(), record: z.string().describe("The exact record words that support or contradict it, or empty."),
  why: z.string(),
})) });
export interface Premise { reportCite: string; assumed: string; status: "supported" | "contradicted" | "not in record"; recordCite?: string; record?: string; why: string }

/** Test each fact the expert assumed against the record. A "contradicted" or "supported" finding survives only if both quotations check out. */
export async function checkPremises(report: RecordDoc, record: RecordDoc[], model: ModelProvider): Promise<Premise[]> {
  const others = record.filter((d) => d.label !== report.label);
  const res = await model.json({
    schema: Premises,
    system: "You test an expert report for a litigator. List each fact the expert assumed or relied on (what happened, measurements, dates, conditions, what a witness said) and compare it with the record: supported, contradicted, or not in the record at all. An opinion built on a fact the record contradicts, or on a fact found nowhere in it, can be barred. Quote the report and the record exactly.",
    user: `EXPERT REPORT (Ex. ${report.label})\n${report.pages.map((p) => `--- page ${p.n} ---\n${p.text}`).join("\n")}\n\nRECORD\n${others.map((d) => `=== Ex. ${d.label} (${d.title}) ===\n${d.pages.map((p) => `--- page ${p.n} ---\n${p.text}`).join("\n")}`).join("\n\n")}`,
  });
  const out: Premise[] = [];
  for (const p of res.premises) {
    const rp = report.pages.find((x) => x.n === p.reportPage) ?? report.pages.find((x) => quoteAppears(p.assumed, x.text));
    if (!rp || !quoteAppears(p.assumed, rp.text)) continue;
    const base = { reportCite: `Ex. ${report.label} at ${rp.n}`, assumed: p.assumed, why: p.why };
    if (p.status === "not in record") { out.push({ ...base, status: p.status }); continue; }
    const doc = others.find((d) => d.label.toLowerCase() === p.exhibit.replace(/^Ex(?:hibit)?\.?\s*/i, "").toLowerCase());
    const page = doc?.pages.find((x) => x.n === p.page && quoteAppears(p.record, x.text)) ?? doc?.pages.find((x) => quoteAppears(p.record, x.text));
    if (!doc || !page) continue;
    out.push({ ...base, status: p.status, recordCite: `Ex. ${doc.label} at ${page.n}`, record: p.record });
  }
  return out;
}

/** Topics for the expert's deposition, built from the screen and the premise check. Deterministic. */
export function expertDepoTopics(screen: Finding[], premises: Premise[]): string[] {
  const t = ["Qualifications: training and experience specific to this kind of condition or claim; prior exclusions or limitations of testimony", "Engagement: when retained, by whom, what was provided, what was asked for and not provided, time spent, fees"];
  if (screen.some((f) => f.code === "NO_METHOD")) t.push("Method: what the expert did personally (site visit, measurements, testing, photographs) and what was not done and why");
  if (screen.some((f) => f.code === "NO_STANDARD")) t.push("Standards: each written standard, code or publication that supports each opinion; whether any applies to this defendant; whether the opinion is the expert's personal view");
  for (const f of screen.filter((x) => x.code === "BARE_OPINION")) t.push(`Basis for the opinion on page ${f.para}: "${(f.passage ?? "").slice(0, 160)}"`);
  for (const p of premises.filter((x) => x.status === "contradicted")) t.push(`Assumed fact contradicted by the record (${p.reportCite} against ${p.recordCite}): "${p.assumed}". Would the opinion change if the record is right?`);
  for (const p of premises.filter((x) => x.status === "not in record")) t.push(`Assumed fact with no source in the record (${p.reportCite}): "${p.assumed}". Where did it come from?`);
  t.push("Alternative causes considered and ruled out, and on what basis", "Every opinion the expert will give at trial; confirm there are no others");
  return t;
}

/** The standard a motion to bar is argued under, each sentence read in the decision it cites (checked 2026-12-06). */
export const EXPERT_STANDARD: Record<Forum, string[]> = {
  "nj-state": [
    "N.J.R.E. 702 and N.J.R.E. 703 frame the analysis. The net opinion rule is a corollary of N.J.R.E. 703: it forbids the admission into evidence of an expert's conclusions that are not supported by factual evidence or other data. Townsend v. Pierre, 221 N.J. 36 (2015).",
    "The expert must \"give the why and wherefore that supports the opinion, rather than a mere conclusion.\" Townsend, 221 N.J. 36 (quoting Borough of Saddle River v. 66 E. Allendale, LLC, 216 N.J. 115, 144 (2013)).",
    "For scientific testimony the court is a gatekeeper of method: New Jersey tests reliability by the soundness of the expert's methodology, not by general acceptance alone. In re Accutane Litigation, 234 N.J. 340 (2018).",
    "When the evidence ruling decides a summary judgment motion, the court addresses the evidence question first. Townsend, 221 N.J. 36.",
  ],
  dnj: [
    "Fed. R. Evid. 702 imposes three restrictions: qualifications, reliability and fit. Schneider v. Fried, 320 F.3d 396 (3d Cir. 2003); In re Paoli R.R. Yard PCB Litigation, 35 F.3d 717, 741-43 (3d Cir. 1994).",
    "The district court acts as a gatekeeper, preventing opinion testimony that does not meet those requirements from reaching the jury. Schneider, 320 F.3d 396 (citing Daubert v. Merrell Dow Pharmaceuticals, Inc., 509 U.S. 579 (1993)).",
    "A report that omits what Fed. R. Civ. P. 26(a)(2)(B) requires may be excluded under Fed. R. Civ. P. 37(c)(1) unless the failure was substantially justified or harmless (rule text as recalled; confirm before filing).",
  ],
};

const GROUND: Record<string, string> = {
  BARE_OPINION: "Opinions stated with no reason beside them",
  EXPERIENCE_ONLY: "Opinions resting only on the expert's own training and experience",
  NO_STANDARD: "No objective standard, code or literature",
  NO_METHOD: "No method described",
  NO_MATERIALS: "No statement of the facts and data considered",
  NO_CERTAINTY: "No opinion held to a reasonable degree of certainty or probability",
  NO_QUALIFICATIONS: "Rule 26(a)(2)(B): qualifications and publications missing",
  NO_PRIOR_TESTIMONY: "Rule 26(a)(2)(B): prior testimony missing",
  NO_COMPENSATION: "Rule 26(a)(2)(B): compensation missing",
};

/** An outline for a motion to bar or limit the expert: the standard, then each ground with the pages that support it. Undefined when the screen found nothing to argue. */
export function expertMotionOutline(title: string, screen: Finding[], forum: Forum): { heading: string; standard: string[]; grounds: { ground: string; points: string[] }[] } | undefined {
  const by = new Map<string, string[]>();
  for (const f of screen) {
    if (!GROUND[f.code] || (f.severity === "info" && f.code !== "NO_CERTAINTY")) continue;
    const quote = (f as Finding & { passage?: string }).passage;
    by.set(f.code, [...(by.get(f.code) ?? []), quote ? `Page ${f.para}: "${quote.replace(/\s+/g, " ").trim().slice(0, 260)}"` : f.message]);
  }
  if (!by.size) return undefined;
  return { heading: `MOTION TO BAR OR LIMIT THE TESTIMONY OF ${title.toUpperCase()}: OUTLINE`, standard: EXPERT_STANDARD[forum], grounds: [...by].map(([code, points]) => ({ ground: GROUND[code], points })) };
}
