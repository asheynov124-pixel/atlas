// The companion PDF workspace's engine. Everything it writes is a standard PDF feature (page text, highlight
// annotations, bookmarks), so Acrobat or any other reader shows it without a plug-in.
import { readFile } from "node:fs/promises";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString, StandardFonts, rgb } from "pdf-lib";
import { squash } from "./model.ts";

export interface BatesOptions { prefix: string; start?: number; digits?: number; /** Printed bottom-left, e.g. "CONFIDENTIAL". */ legend?: string }
export interface BatesResult { file: string; first: string; last: string; pages: number; pdf: Uint8Array }

/** Stamp a production set with consecutive Bates numbers across files, bottom-right of every page. */
export async function batesStamp(files: { name: string; data: Uint8Array }[], opts: BatesOptions): Promise<{ results: BatesResult[]; next: number }> {
  let n = opts.start ?? 1;
  const digits = opts.digits ?? 6;
  const label = (i: number) => `${opts.prefix}${String(i).padStart(digits, "0")}`;
  const results: BatesResult[] = [];
  for (const f of files) {
    const pdf = await PDFDocument.load(f.data);
    const font = await pdf.embedFont(StandardFonts.HelveticaBold);
    const first = n;
    for (const page of pdf.getPages()) {
      const { width } = page.getSize();
      const text = label(n++);
      page.drawText(text, { x: width - font.widthOfTextAtSize(text, 9) - 28, y: 18, size: 9, font, color: rgb(0, 0, 0) });
      if (opts.legend) page.drawText(opts.legend, { x: 28, y: 18, size: 9, font, color: rgb(0, 0, 0) });
    }
    results.push({ file: f.name, first: label(first), last: label(n - 1), pages: n - first, pdf: await pdf.save() });
  }
  return { results, next: n };
}

/** A production index a lawyer can paste into a cover letter. */
export const batesIndex = (r: BatesResult[]) => ["Bates range,Document,Pages", ...r.map((x) => `${x.first}${x.first === x.last ? "" : "-" + x.last},"${x.file.replace(/"/g, '""')}",${x.pages}`)].join("\n");

export interface TextBox { page: number; text: string; x: number; y: number; w: number; h: number }

/** Every text run in the PDF with its position (page is 1-based; y is the baseline, measured from the bottom). */
export async function textBoxes(data: Uint8Array): Promise<TextBox[]> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({ data: new Uint8Array(data), useSystemFonts: true, verbosity: 0 }).promise;
  const out: TextBox[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    for (const it of content.items as { str: string; transform: number[]; width: number; height: number }[])
      if (it.str.trim()) out.push({ page: i, text: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height || Math.abs(it.transform[3]) || 10 });
  }
  return out;
}

export interface Mark { page: number; /** Boxes to highlight, one per line of text. */ rects: { x: number; y: number; w: number; h: number }[]; note: string; author?: string; color?: [number, number, number] }

/** Find the lines on a page that contain a passage, so it can be highlighted. Matches across line breaks. */
export function locate(boxes: TextBox[], page: number, passage: string): Mark["rects"] {
  const lines = new Map<number, TextBox[]>();
  for (const b of boxes.filter((x) => x.page === page)) {
    const y = Math.round(b.y / 3) * 3;
    lines.set(y, [...(lines.get(y) ?? []), b]);
  }
  const rows = [...lines.entries()].sort((a, b) => b[0] - a[0]).map(([, bs]) => bs.sort((a, b) => a.x - b.x));
  const texts = rows.map((r) => squash(r.map((b) => b.text).join(" ")));
  const want = squash(passage);
  if (!want) return [];
  // Grow a window of consecutive lines until it contains the passage, then shrink from the top.
  for (let i = 0; i < rows.length; i++) {
    let joined = "";
    for (let j = i; j < rows.length && j < i + 40; j++) {
      joined = joined ? `${joined} ${texts[j]}` : texts[j];
      if (!joined.includes(want)) continue;
      let from = i;
      while (from < j && texts.slice(from + 1, j + 1).join(" ").includes(want)) from++;
      return rows.slice(from, j + 1).map((r) => {
        const x = Math.min(...r.map((b) => b.x)), right = Math.max(...r.map((b) => b.x + b.w)), h = Math.max(...r.map((b) => b.h));
        return { x, y: r[0].y - h * 0.2, w: right - x, h: h * 1.15 };
      });
    }
  }
  return [];
}

/** Write highlight annotations with pop-up notes. They appear in Acrobat's comment pane and can be edited or deleted there. */
export async function addHighlights(data: Uint8Array, marks: Mark[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(data);
  for (const m of marks) {
    const page = pdf.getPage(m.page - 1);
    if (!m.rects.length) continue;
    const quad: number[] = [];
    for (const r of m.rects) quad.push(r.x, r.y + r.h, r.x + r.w, r.y + r.h, r.x, r.y, r.x + r.w, r.y);
    const x0 = Math.min(...m.rects.map((r) => r.x)), y0 = Math.min(...m.rects.map((r) => r.y));
    const x1 = Math.max(...m.rects.map((r) => r.x + r.w)), y1 = Math.max(...m.rects.map((r) => r.y + r.h));
    const annot = pdf.context.obj({
      Type: "Annot", Subtype: "Highlight", Rect: [x0, y0, x1, y1], QuadPoints: quad, C: m.color ?? [1, 0.92, 0.23], CA: 0.45, F: 4,
      Contents: PDFHexString.fromText(m.note), T: PDFHexString.fromText(m.author ?? "Litigation Suite"), M: PDFString.fromDate(new Date()),
    });
    const ref = pdf.context.register(annot);
    const existing = page.node.lookup(PDFName.of("Annots"));
    if (existing instanceof PDFArray) existing.push(ref);
    else page.node.set(PDFName.of("Annots"), pdf.context.obj([ref]));
  }
  return pdf.save();
}

export interface Bookmark { title: string; page: number }

/** Replace the PDF's bookmarks with a flat list (for a deposition digest: one bookmark per topic). */
export async function setBookmarks(data: Uint8Array, marks: Bookmark[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(data);
  if (!marks.length) return pdf.save();
  const outlineRef = pdf.context.nextRef();
  const refs = marks.map(() => pdf.context.nextRef());
  marks.forEach((m, i) => {
    const page = pdf.getPage(Math.min(Math.max(m.page, 1), pdf.getPageCount()) - 1);
    const item = pdf.context.obj({ Title: PDFHexString.fromText(m.title), Parent: outlineRef, Dest: [page.ref, "Fit"] }) as PDFDict;
    if (i > 0) item.set(PDFName.of("Prev"), refs[i - 1]);
    if (i < marks.length - 1) item.set(PDFName.of("Next"), refs[i + 1]);
    pdf.context.assign(refs[i], item);
  });
  pdf.context.assign(outlineRef, pdf.context.obj({ Type: "Outlines", First: refs[0], Last: refs[refs.length - 1], Count: PDFNumber.of(marks.length) }));
  pdf.catalog.set(PDFName.of("Outlines"), outlineRef);
  pdf.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
  return pdf.save();
}

/** Read back the highlights and bookmarks in a PDF (used by tests and by the workspace to list existing marks). */
export async function readMarks(data: Uint8Array): Promise<{ highlights: { page: number; note: string }[]; bookmarks: string[] }> {
  const pdf = await PDFDocument.load(data);
  const highlights: { page: number; note: string }[] = [];
  pdf.getPages().forEach((p, i) => {
    const annots = p.node.lookup(PDFName.of("Annots"));
    if (!(annots instanceof PDFArray)) return;
    for (let k = 0; k < annots.size(); k++) {
      const a = annots.lookup(k);
      if (a instanceof PDFDict && a.get(PDFName.of("Subtype")) === PDFName.of("Highlight")) {
        const c = a.lookup(PDFName.of("Contents"));
        highlights.push({ page: i + 1, note: c instanceof PDFHexString || c instanceof PDFString ? c.decodeText() : "" });
      }
    }
  });
  const bookmarks: string[] = [];
  const outlines = pdf.catalog.lookup(PDFName.of("Outlines"));
  let cur = outlines instanceof PDFDict ? outlines.get(PDFName.of("First")) : undefined;
  while (cur instanceof PDFRef) {
    const item = pdf.context.lookup(cur) as PDFDict;
    const t = item.lookup(PDFName.of("Title"));
    bookmarks.push(t instanceof PDFHexString || t instanceof PDFString ? t.decodeText() : "");
    cur = item.get(PDFName.of("Next"));
  }
  return { highlights, bookmarks };
}

export const loadPdf = (file: string) => readFile(file).then((b) => new Uint8Array(b));
