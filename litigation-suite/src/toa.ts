import { extname } from "node:path";
import type { Para } from "./types.ts";
import { Document, LeaderType, Packer, Paragraph, TabStopType, TextRun } from "docx";
import { collectAuthorities, tableOfAuthorities, type Authority, type Unit } from "./authorities.ts";
import { readDocx, withNumbers } from "./docx.ts";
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

/**
 * Reads a filing as paragraphs whether it arrives as Word or as a filed PDF. In a PDF, a line that opens with "12."
 * starts a new numbered paragraph; a filed PDF has lost Word's own numbering, so this is the only signal there is.
 */
export async function readParas(file: string): Promise<Para[]> {
  if (extname(file).toLowerCase() !== ".pdf") return readDocx(file);
  const lines = (await pdfLines(file)).flat().map((l) => l.trim()).filter((t) => t && !/^(?:Case \d:\d{2}-cv-|Page \d+ of \d+|\d{1,3}$)/.test(t)); // drop ECF headers and page numbers
  const numAt = lines.map((t) => +(t.match(/^(\d{1,4})\.\s+\S/)?.[1] ?? NaN));
  const paras: string[] = [];
  let last = 0;
  lines.forEach((t, i) => {
    // A numbered paragraph must continue the count. "13." opening a wrapped line is usually an exhibit number, and a
    // "1." after paragraph 24 is a sub-heading unless the lines after it count 2, 3 before the old count resumes.
    const n = numAt[i];
    let numbered = n === last + 1;
    if (!numbered && n === 1 && last > 1) { const next = numAt.slice(i + 1).find((x) => x === 2 || x === last + 1); numbered = next === 2 && last + 1 !== 2; }
    if (numbered) last = n;
    if (numbered || /^[A-Z][A-Z .,'’&-]{8,}$/.test(t) || !paras.length) paras.push(t);
    else paras[paras.length - 1] += (/-$/.test(paras[paras.length - 1]) ? "" : " ") + t;
  });
  return withNumbers(paras.map((text) => ({ text })));
}
