// Trial motions and the charge. The issue spotter reads the record for evidence that usually draws a motion in
// limine and reports each spot with its cite. The charge outline turns an element map into requests to charge.
import { Document, Packer, Paragraph, TextRun } from "docx";
import { sentences, stripCourtStamp } from "./citator.ts";
import type { Claim } from "./elements.ts";
import type { RecordDoc } from "./types.ts";

interface Issue { id: string; rule: string; label: string; re: RegExp; note: string }

/** Rule numbers are the same in N.J.R.E. and Fed. R. Evid. for these topics; the text differs in places, so read the rule for the forum. */
const ISSUES: Issue[] = [
  { id: "remedial", rule: "Rule 407", label: "Subsequent remedial measures", re: /\b(?:repair(?:ed|s)?|replac(?:ed|ement)|fix(?:ed)?|ground down|patch(?:ed)?|resurfac(?:ed|ing)|install(?:ed)?|remov(?:ed|al))\b[^.]{0,80}\b(?:after|following|since|later|subsequent(?:ly)?)\b|\b(?:after|following)\b[^.]{0,60}\b(?:the )?(?:incident|accident|fall|injury)\b[^.]{0,80}\b(?:repair|replac|fix|ground|patch|resurfac|install|remov)/i, note: "Repairs made after the event are not admissible to prove negligence or culpable conduct; they may come in for another purpose such as ownership, control or impeachment." },
  { id: "settlement", rule: "Rule 408", label: "Settlement offers and negotiations", re: /\b(?:settle(?:ment)?|offer(?:ed)? to (?:pay|settle|resolve)|compromise|demand letter)\b/i, note: "Offers of compromise and statements in negotiations are not admissible to prove liability or amount." },
  { id: "medical-pay", rule: "Rule 409", label: "Payment of medical expenses", re: /\b(?:offer(?:ed)?|agree(?:d)?|promis(?:ed)?) to pay\b[^.]{0,60}\b(?:medical|hospital|bills?)\b/i, note: "Offers to pay medical expenses are not admissible to prove liability." },
  { id: "insurance", rule: "Rule 411", label: "Liability insurance", re: /\b(?:insur(?:ance|er|ed)|joint insurance fund|JIF|carrier|adjuster|claim number)\b/i, note: "Whether a party was insured is not admissible on negligence or wrongdoing." },
  { id: "conviction", rule: "Rule 609", label: "Criminal history", re: /\b(?:convict(?:ed|ion)|arrest(?:ed)?|plead(?:ed)? guilty|pled guilty|probation|parole|incarcerat|indict)/i, note: "A conviction may impeach credibility only within the rule's limits; an arrest alone ordinarily may not." },
  { id: "character", rule: "Rule 404", label: "Other acts or character", re: /\b(?:prior|previous|other|earlier)\s+(?:accidents?|falls?|incidents?|complaints?|lawsuits?|claims?|discipline|write-?ups?)\b/i, note: "Other incidents are not admissible to show a propensity; they may be admissible for notice or another proper purpose if substantially similar." },
  { id: "hearsay-report", rule: "Rules 801-803", label: "Hearsay within a report", re: /\b(?:stated|said|told|reported|advised|according to|complainant states?)\b[^.]{0,40}\bthat\b/i, note: "A report may be a business or public record, but a statement by an outsider recorded in it needs its own exception." },
  { id: "collateral", rule: "N.J.S.A. 2A:15-97 (collateral source, recalled from memory)", label: "Collateral source payments", re: /\b(?:Medicare|Medicaid|health insurance|workers'? compensation|disability benefits|PIP|paid by (?:her|his|their) (?:insurer|insurance))\b/i, note: "Benefits received from other sources bear on the molding of a verdict, not on what the jury hears, subject to the statute." },
  { id: "intoxication", rule: "Rule 403", label: "Alcohol or drug use", re: /\b(?:alcohol|intoxicat|drinking|drunk|marijuana|cannabis|opioid|narcotic|BAC)\b/i, note: "Evidence of alcohol or drug use is prejudicial; admissibility usually turns on proof that it actually impaired the person." },
];

export interface LimineSpot { issue: string; rule: string; note: string; cite: string; text: string }

/** Evidence in the record that commonly draws a motion in limine, each with its cite. Deterministic. */
export function spotLimineIssues(record: RecordDoc[]): LimineSpot[] {
  const out: LimineSpot[] = [];
  for (const d of record)
    for (const p of d.pages) {
      const lines = p.lines ? Object.entries(p.lines).map(([l, t]) => ({ l: +l, t })) : undefined;
      for (const s of sentences(stripCourtStamp(p.text.replace(/\n/g, " ")))) {
        // An officer reciting training and assignments mentions arrests and narcotics without anyone having been arrested or impaired.
        const resume = /\b(?:training|trained|course|curriculum|instruction|academy|seminar|assigned to|certifi(?:ed|cation)|I learned)\b/i.test(s);
        for (const i of ISSUES) {
          if (resume && (i.id === "conviction" || i.id === "intoxication")) continue;
          const m = s.match(i.re);
          if (!m) continue;
          // Hearsay-in-report applies to documents, not to a witness's own testimony.
          if (i.id === "hearsay-report" && d.kind === "transcript") continue;
          const line = lines?.find((x) => x.t.includes(m[0].split(/\s+/)[0]))?.l;
          out.push({ issue: i.label, rule: i.rule, note: i.note, cite: `Ex. ${d.label} at ${p.n}${line ? `:${line}` : ""}`, text: s.trim().slice(0, 300) });
        }
      }
    }
  return out;
}

/** A motion in limine skeleton for one issue, with the record spots filled in and the argument left for the lawyer. */
export async function limineDocx(spots: LimineSpot[], movant: string): Promise<Buffer> {
  const P = (text: string, o: { bold?: boolean; italics?: boolean } = {}) => new Paragraph({ children: [new TextRun({ text, ...o })], spacing: { after: 180 } });
  const by = new Map<string, LimineSpot[]>();
  for (const s of spots) by.set(s.issue, [...(by.get(s.issue) ?? []), s]);
  const body: Paragraph[] = [P(`${movant.toUpperCase()}'S MOTIONS IN LIMINE: WORKING LIST`, { bold: true }), P("[Each heading is a candidate, not a recommendation. Whether to move depends on which side the evidence helps.]", { italics: true })];
  for (const [issue, list] of by) {
    body.push(P(`${issue} (${list[0].rule})`, { bold: true }), P(list[0].note));
    for (const s of list) body.push(P(`${s.cite}: "${s.text}"`));
    body.push(P("[Argument: why the evidence should be excluded or admitted, and for what limited purpose.]", { italics: true }));
  }
  return Packer.toBuffer(new Document({ sections: [{ children: body }] }));
}

/** Requests to charge, one per element, each tied to its authority. The lawyer matches them to the current Model Civil Jury Charges. */
export async function chargeDocx(claim: Claim, party: string): Promise<Buffer> {
  const P = (text: string, o: { bold?: boolean; italics?: boolean } = {}) => new Paragraph({ children: [new TextRun({ text, ...o })], spacing: { after: 180 } });
  const body: Paragraph[] = [P(`${party.toUpperCase()}'S REQUESTS TO CHARGE`, { bold: true }), P(claim.name, { bold: true }),
    P("[Start from the current Model Civil Jury Charge for this claim and conform each request to it. The elements below come from the statute and cases cited; entries marked unverified were not re-checked.]", { italics: true })];
  let n = 1;
  for (const e of claim.elements) body.push(P(`Request No. ${n++}`, { bold: true }), P(`To find for the plaintiff on this element, you must find by a preponderance of the evidence that: ${e.text.replace(/^[A-Z]/, (c) => c.toLowerCase()).replace(/\.$/, "")}.`), P(`Authority: ${e.authority.replace(/^from memory: /, "")}${e.checked ? "" : " (unverified)"}`, { italics: true }));
  for (const e of claim.defenses) body.push(P(`Request No. ${n++} (defense)`, { bold: true }), P(e.text), P(`Authority: ${e.authority.replace(/^from memory: /, "")}${e.checked ? "" : " (unverified)"}`, { italics: true }));
  body.push(P("VERDICT SHEET QUESTIONS", { bold: true }));
  claim.elements.forEach((e, i) => body.push(P(`${i + 1}. Has the plaintiff proven that ${e.text.replace(/^[A-Z]/, (c) => c.toLowerCase()).replace(/\.$/, "")}?   YES ___   NO ___   [If NO, cease deliberations and return your verdict.]`)));
  return Packer.toBuffer(new Document({ sections: [{ children: body }] }));
}
