import { extname } from "node:path";
import { Document, LeaderType, Packer, Paragraph, TabStopType, TextRun } from "docx";
import { collectAuthorities, tableOfAuthorities, type Authority, type Unit } from "./authorities.ts";
import { readDocx } from "./docx.ts";
import { pdfLines } from "./record.ts";

/** Read a brief as citable units: pages of a PDF (so the table carries real page numbers) or paragraphs of a Word file. */
export async function briefUnits(file: string): Promise<{ units: Unit[]; refLabel: "Page" | "Paragraph" }> {
  if (extname(file).toLowerCase() === ".pdf") return { units: (await pdfLines(file)).map((l, i) => ({ ref: i + 1, text: l.join(" ") })), refLabel: "Page" };
  return { units: (await readDocx(file)).map((p) => ({ ref: p.index + 1, text: p.text })), refLabel: "Paragraph" };
}

/** A table of authorities as a Word document, with dot leaders to the page references. */
export async function toaDocx(auths: Authority[], refLabel: "Page" | "Paragraph"): Promise<Buffer> {
  const right = 9000;
  const body: Paragraph[] = [new Paragraph({ children: [new TextRun({ text: "TABLE OF AUTHORITIES", bold: true })], spacing: { after: 240 } })];
  if (refLabel === "Paragraph") body.push(new Paragraph({ children: [new TextRun({ text: "[References are paragraph numbers because this was built from a Word file. Build it from the final PDF for page numbers.]", italics: true, color: "AA0000" })], spacing: { after: 200 } }));
  for (const g of tableOfAuthorities(auths, refLabel)) {
    body.push(new Paragraph({ tabStops: [{ type: TabStopType.RIGHT, position: right }], children: [new TextRun({ text: g.heading, bold: true }), new TextRun({ text: `\t${refLabel}(s)`, bold: true })], spacing: { before: 240, after: 120 } }));
    for (const e of g.entries) body.push(new Paragraph({ tabStops: [{ type: TabStopType.RIGHT, position: right, leader: LeaderType.DOT }], indent: { left: 360, hanging: 360 }, children: [new TextRun(e.display), new TextRun(`\t${e.refs}`)], spacing: { after: 80 } }));
  }
  return Packer.toBuffer(new Document({ sections: [{ children: body }] }));
}

export const authoritiesOf = async (file: string) => { const { units, refLabel } = await briefUnits(file); return { units, refLabel, auths: collectAuthorities(units) }; };
