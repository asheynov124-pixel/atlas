// Builds a statement of material facts from the record, and maps facts to the elements of a claim.
// The model proposes; the record disposes. A proposed fact survives only if its cite resolves and its
// supporting quotation is really at that cite.
import { Document, Packer, Paragraph, TextRun } from "docx";
import { z } from "zod";
import { docFor, findRecordCites } from "./cites.ts";
import type { Claim } from "./elements.ts";
import { type ModelProvider, quoteAppears } from "./model.ts";
import { resolve } from "./record.ts";
import type { Forum, RecordDoc } from "./types.ts";

const Facts = z.object({ facts: z.array(z.object({
  element: z.string().describe("The id of the element or defense this fact goes to."),
  fact: z.string().describe("One fact, one sentence, neutral in tone, no argument, no cite."),
  cite: z.string().describe('Record cite in the form "Ex. A at 44:1-4" for transcripts, "Ex. B ¶ 4" for certifications, "Ex. C at 2" for documents.'),
  quote: z.string().describe("The exact words at that cite that establish the fact."),
})) });

export interface ProposedFact { element: string; fact: string; cite: string; quote: string }
export interface SumfDraft { facts: ProposedFact[]; rejected: (ProposedFact & { reason: string })[]; gaps: string[] }

const recordText = (record: RecordDoc[]) => record.map((d) => `=== Ex. ${d.label} (${d.title}; ${d.kind}) ===\n${d.pages.map((p) => `--- page ${p.n} ---\n${p.lines ? Object.entries(p.lines).map(([l, t]) => `${l}  ${t}`).join("\n") : p.text}`).join("\n")}`).join("\n\n");

/** Draft the facts for a summary judgment motion on one claim. `position` says what the moving party must show. */
export async function buildSumf(record: RecordDoc[], claim: Claim, position: string, model: ModelProvider): Promise<SumfDraft> {
  const res = await model.json({
    schema: Facts,
    system: `You draft statements of material facts for summary judgment. From the record alone, state each fact the moving party needs, one fact per paragraph, each tied to one element or defense and to a pinpoint record cite. State facts, not conclusions: "Plaintiff did not report the pothole before June 3" and never "the Township lacked notice". Prefer the adversary's own testimony. Never state a fact the record does not establish; if an element has no support, leave it out and it will be reported as a gap.`,
    user: `CLAIM: ${claim.name}\nMOVING PARTY'S POSITION: ${position}\n\nELEMENTS AND DEFENSES:\n${[...claim.elements, ...claim.defenses].map((e) => `[${e.id}] ${e.text}`).join("\n")}\n\nRECORD:\n${recordText(record)}`,
  });
  const facts: ProposedFact[] = [], rejected: SumfDraft["rejected"] = [];
  for (const f of res.facts) {
    const [cite] = findRecordCites(f.cite, record);
    const doc = cite && docFor(cite, record);
    const r = doc && cite.loc.kind !== "whole" ? resolve(doc, cite.loc) : undefined;
    if (!cite || !doc) rejected.push({ ...f, reason: "cite does not point to an exhibit in the record" });
    else if (!r) rejected.push({ ...f, reason: "cite has no pinpoint" });
    else if (!r.ok) rejected.push({ ...f, reason: r.reason });
    else if (!quoteAppears(f.quote, r.passage)) rejected.push({ ...f, reason: "the quoted words are not at the cited spot" });
    else facts.push(f);
  }
  const covered = new Set(facts.map((f) => f.element));
  const gaps = [...claim.elements, ...claim.defenses].filter((e) => !covered.has(e.id)).map((e) => e.text);
  return { facts, rejected, gaps };
}

/** The statement as a Word document, with a drafting page listing gaps and rejected proposals. */
export async function sumfDocx(draft: SumfDraft, claim: Claim, forum: Forum): Promise<Buffer> {
  const order = [...claim.elements, ...claim.defenses];
  const P = (runs: TextRun[], after = 160) => new Paragraph({ children: runs, spacing: { after } });
  const body: Paragraph[] = [P([new TextRun({ text: forum === "dnj" ? "STATEMENT OF MATERIAL FACTS NOT IN DISPUTE PURSUANT TO L. CIV. R. 56.1" : "STATEMENT OF MATERIAL FACTS PURSUANT TO R. 4:46-2(a)", bold: true })], 280)];
  let n = 1;
  for (const e of order) for (const f of draft.facts.filter((x) => x.element === e.id)) body.push(P([new TextRun(`${n++}. ${f.fact.replace(/\.?\s*$/, ".")} ${f.cite}.`)]));
  body.push(P([new TextRun({ text: "DRAFTING NOTES (delete before filing)", bold: true, color: "AA0000" })], 160));
  for (const g of draft.gaps) body.push(P([new TextRun({ text: `No record support found for: ${g}`, italics: true, color: "AA0000" })]));
  for (const r of draft.rejected) body.push(P([new TextRun({ text: `Proposed and rejected (${r.reason}): ${r.fact} [${r.cite}]`, italics: true, color: "666666" })]));
  return Packer.toBuffer(new Document({ sections: [{ children: body }] }));
}
