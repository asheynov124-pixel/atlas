import { basename, extname } from "node:path";
import type { Para } from "./types.ts";
import { Document, LeaderType, Packer, Paragraph, TabStopType, TextRun } from "docx";
import { collectAuthorities, tableOfAuthorities, type Authority, type Unit } from "./authorities.ts";
import { readDocx, withNumbers } from "./docx.ts";
import { NUMBERS, ORDINALS } from "./counts.ts";
import { pdfLines, unreadNote, type Unread } from "./record.ts";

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
const HEADING_LINE = /^[A-Z][A-Z .,'’&-]{8,}$/;
/** A complaint's count headings ("COUNT IX", "FIRST COUNT", "(VIOLATION OF THE FAMILY AND MEDICAL LEAVE ACT)") and its demand for judgment. */
const COUNT_LINE = new RegExp(`^(?:(?:AS AND FOR (?:A|THE) )?(?:${ORDINALS}) (?:COUNT|CAUSE OF ACTION|CLAIM(?: FOR RELIEF)?)|(?:COUNT|CLAIM) (?:${NUMBERS}))\\b(?![^.]{0,90}\\b(?:of the|alleges?|asserts?|fails?|is|are|was|should|must)\\b)[^.]{0,90}$|^COUNT$|^\\([A-Z][A-Z0-9 .,'’&§:;/-]{6,}\\)$`, "i");
/** New Jersey's e-filing stamp, printed across every page of a filed pleading: "HNT-L-000214-26 05/06/2026 2:34:31 PM Pg 29 of 65 Trans ID: LCV20261219665". */
const ECOURTS_STAMP = /\b[A-Z]{3}-[A-Z]{1,3}-\d{6}-\d{2}\s+\d{2}\/\d{2}\/\d{4}\s+\d{1,2}:\d{2}(?::\d{2})?\s*[AP]M\s+Pg \d+ of \d+\s+Trans ID:\s*\S+/g;
const DEMAND_LINE = /^WHEREFORE\b/;
/** Lines that open a new unit in a brief or in discovery responses: "POINT II", "INTERROGATORY NO. 4", "RESPONSE:", "DOCUMENT REQUEST 18". */
const MARKER_LINE = /^(?:POINT\s+[IVXLC\d]+\b|(?:(?:RESPONSE|ANSWER|OBJECTIONS?(?: AND RESPONSES?)?)(?:\s+TO)?\s+)?(?:DOCUMENT\s+)?(?:INTERROGATORY|REQUEST|DEMAND)(?:\s+FOR\s+[A-Z]+)?\s*(?:NO\.?|NUMBER|#)?\s*\d+\b|(?:RESPONSE|ANSWER|OBJECTIONS?(?: AND RESPONSES?)?)\s*:)/i;

export async function readParas(file: string, note: (message: string) => void = (m) => process.stderr.write(`${m}\n`)): Promise<Para[]> {
  if (extname(file).toLowerCase() !== ".pdf") return readDocx(file);
  let unread: Unread | undefined;
  const pages = await pdfLines(file, (u) => { unread = u; });
  // A scanned filing is pictures of pages. Saying so beats reporting that it has no counts, cites or paragraphs.
  if (pages.length && pages.flat().join("").replace(/Case \d:\d{2}-cv-\S+|Document \d+(?:-\d+)?|Filed \d+\/\d+\/\d+|Page \d+ of \d+|PageID:? ?\d+|\s/g, "").length < 40 * pages.length)
    throw new Error(`${basename(file)} is a scan, and its ${pages.length} pages could not be read here${unread?.why ? ` (${unread.why})` : ""}. In Acrobat choose Scan & OCR > Recognize Text, save, and run this again.`);
  if (unread) note(unreadNote(basename(file), unread));
  const lines = pages.flat().map((l) => l.replace(ECOURTS_STAMP, " ").replace(/\s+/g, " ").trim()).filter((t) => t && !/^(?:Case \d:\d{2}-cv-|Page \d+ of \d+|\d{1,3}$)/.test(t)); // drop ECF headers and page numbers
  const numAt = lines.map((t) => +(t.match(/^(\d{1,4})\.\s+\S/)?.[1] ?? NaN));
  const paras: string[] = [];
  let last = 0, afterHeading = false;
  lines.forEach((t, i) => {
    // A numbered paragraph must continue the count. "13." opening a wrapped line is usually an exhibit number, and a
    // "1." after paragraph 24 is a sub-heading unless the lines after it count 2, 3 before the old count resumes.
    const n = numAt[i];
    let numbered = n === last + 1;
    // One misread or missing number must not swallow every paragraph after it: 18 after 16 is still a paragraph when 19 follows.
    if (!numbered && n > last + 1 && n <= last + 4 && last > 0) numbered = numAt.slice(i + 1).find((x) => x === last + 1 || x === n + 1) === n + 1;
    // A count that never starts cleanly (a scan that lost "1." through "5.") is picked up where it first runs true:
    // a number followed by the next two in order is a paragraph, wherever the count stood.
    if (!numbered && n > last + 1) { const next = numAt.slice(i + 1).filter((x) => !Number.isNaN(x)).slice(0, 2); numbered = next[0] === n + 1 && next[1] === n + 2; }
    if (!numbered && n === 1 && last > 1) { const next = numAt.slice(i + 1).find((x) => x === 2 || x === last + 1); numbered = next === 2 && last + 1 !== 2; }
    if (numbered) last = n;
    // A heading stands alone: the line after it opens a new paragraph instead of running on from the heading.
    // In capitals a marker opens a unit wherever it sits; in ordinary case ("Interrogatory No. 22, Exhibit C") it does only when it is the whole line.
    const mk = t.match(MARKER_LINE);
    const demand = DEMAND_LINE.test(t);
    const heading = HEADING_LINE.test(t) || COUNT_LINE.test(t) || (!!mk && (mk[0] === mk[0].toUpperCase() || /^\s*[:.]?\s*$/.test(t.slice(mk[0].length))));
    if (numbered || heading || demand || afterHeading || !paras.length) paras.push(t);
    else paras[paras.length - 1] += (/-$/.test(paras[paras.length - 1]) ? "" : " ") + t;
    afterHeading = heading && !numbered;
  });
  return withNumbers(paras.map((text) => ({ text })));
}


export interface FiledStamp { date: string; court: string }
/**
 * The filing date the court printed on the pleading. Only a stamp that dates this pleading is used: New Jersey's
 * e-filing stamp, or a federal stamp on document 1 itself. A complaint attached to a notice of removal ("Document 1-1")
 * carries the removal's date, which is not the date suit was filed, so that stamp is ignored.
 */
export async function filedStamp(file: string): Promise<FiledStamp | undefined> {
  if (extname(file).toLowerCase() !== ".pdf") return undefined;
  return stampIn((await pdfLines(file)).slice(0, 2).flat().join("\n"));
}
export function stampIn(text: string): FiledStamp | undefined {
  const nj = text.match(/\b[A-Z]{3}-[A-Z]{1,3}-\d{6}-\d{2}\s+(\d{2})\/(\d{2})\/(\d{4})\s+\d{1,2}:\d{2}/);
  if (nj) return { date: `${nj[3]}-${nj[1]}-${nj[2]}`, court: "New Jersey e-filing stamp" };
  const fed = text.match(/Case \d:\d{2}-cv-\S+\s+Document\s+1\s+Filed\s+(\d{2})\/(\d{2})\/(\d{2})\b/);
  return fed ? { date: `20${fed[3]}-${fed[1]}-${fed[2]}`, court: "federal court's stamp" } : undefined;
}
