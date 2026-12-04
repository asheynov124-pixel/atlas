import { Document, Packer, Paragraph, TextRun } from "docx";
import { checkDocument } from "./check.ts";
import type { Forum, Para, RecordDoc } from "./types.ts";

/**
 * Draft the shell of a responding statement of material facts: each of the movant's numbered paragraphs
 * restated, a response slot, and bracketed drafting notes showing what the cited record actually says.
 * The notes are for the lawyer and must be deleted before filing.
 */
export async function draftResponse(movant: Para[], record: RecordDoc[], forum: Forum): Promise<Buffer> {
  const findings = checkDocument(movant, record, { forum, mode: "sumf" });
  const body: Paragraph[] = [
    new Paragraph({ children: [new TextRun({ text: forum === "dnj" ? "RESPONSIVE STATEMENT OF MATERIAL FACTS PURSUANT TO L. CIV. R. 56.1" : "RESPONSE TO STATEMENT OF MATERIAL FACTS PURSUANT TO R. 4:46-2(b)", bold: true })], spacing: { after: 240 } }),
  ];
  for (const p of movant.filter((x) => x.num)) {
    const mine = findings.filter((f) => f.para === p.index);
    const problems = mine.filter((f) => f.severity !== "info");
    body.push(new Paragraph({ children: [new TextRun({ text: `${p.num}. `, bold: true }), new TextRun(p.text.replace(/^\s*\d+\.\s+/, ""))], spacing: { before: 240 } }));
    const noSupport = problems.some((f) => ["NO_RECORD_CITE", "UNKNOWN_EXHIBIT", "CITE_NOT_FOUND"].includes(f.code));
    body.push(new Paragraph({ children: [new TextRun({ text: "RESPONSE: ", bold: true }), new TextRun(noSupport ? "[DISPUTED. The statement is not supported by the record citation given. Add any contrary record cite.]" : "[ADMITTED / DISPUTED, with record cite]")] }));
    for (const f of mine.filter((x) => x.code === "PASSAGE"))
      body.push(new Paragraph({ children: [new TextRun({ text: `[Drafting note, delete before filing. ${f.cite} reads: "${f.passage}"]`, italics: true, color: "666666" })] }));
    for (const f of problems)
      body.push(new Paragraph({ children: [new TextRun({ text: `[Drafting note, delete before filing. ${f.message}]`, italics: true, color: "AA0000" })] }));
  }
  return Packer.toBuffer(new Document({ sections: [{ children: body }] }));
}
