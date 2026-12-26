// Writing without Word. A draft is a list of blocks; the page in the app edits them, and they are saved as an ordinary
// Word file in the matter's Drafts folder, so the draft is never locked in here. A PDF is printed from the same blocks,
// and its tables are read off the printed pages, so the page numbers are the real ones.
import { AlignmentType, Document, Footer, Packer, PageNumber, Paragraph, TextRun } from "docx";
import JSZip from "jszip";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { collectAuthorities, findAuthorities, tableOfAuthorities, type Unit } from "./authorities.ts";
import { withNumbers } from "./docx.ts";
import { writeKeeping } from "./keep.ts";
import { squash } from "./model.ts";
import { pdfLines } from "./record.ts";

export interface Run { t: string; b?: boolean; i?: boolean; u?: boolean }
export const STYLES = ["body", "heading", "subheading", "quote", "single"] as const;
export type Style = (typeof STYLES)[number];
export type Align = "left" | "center" | "right" | "justify";
export interface Block { s: Style; a?: Align; r: Run[] }
/** Prints a page of HTML to PDF. The app supplies one; without it there is no PDF. */
export type Printer = (html: string) => Promise<Uint8Array>;

export const DRAFTS = "Drafts";
export const textOf = (b: Block) => b.r.map((r) => r.t).join("");
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/\u00a0/g, " ");

/** What arrives from the page is checked, not trusted. */
export function asBlocks(v: unknown): Block[] {
  if (!Array.isArray(v)) throw new Error("That is not a draft.");
  return v.map((x: Partial<Block>) => ({
    s: STYLES.includes(x?.s as Style) ? x.s as Style : "body",
    ...(["left", "center", "right", "justify"].includes(x?.a as string) ? { a: x.a } : {}),
    r: (Array.isArray(x?.r) ? x.r : []).filter((r) => typeof r?.t === "string" && r.t).map((r) => ({ t: clean(r.t), ...(r.b ? { b: true } : {}), ...(r.i ? { i: true } : {}), ...(r.u ? { u: true } : {}) })),
  }));
}

/** A name the lawyer typed, made safe as a file name. */
export function draftName(v: unknown): string {
  const name = String(v ?? "").replace(/[/\\:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 100).trim();
  if (!name) throw new Error("Give the draft a name.");
  return name;
}

const decode = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const on = (props: string, tag: string) => { const m = props.match(new RegExp(`<w:${tag}(?: w:val="([^"]*)"| [^>]*)?/>`)); return !!m && !/^(?:0|false|none|off)$/.test(m[1] ?? ""); };

/** Reads a Word file into blocks. What a draft here cannot hold is reported, never dropped in silence. */
export async function fromDocx(bytes: Uint8Array): Promise<{ blocks: Block[]; notes: string[] }> {
  const zip = await JSZip.loadAsync(bytes).catch(() => { throw new Error("That is not a Word file (.docx). An older .doc has to be saved as .docx first."); });
  const xml = await zip.file("word/document.xml")?.async("string");
  if (!xml) throw new Error("That is not a Word file (.docx).");
  const found: { block: Block; text: string; listKey?: string }[] = [];
  for (const [p] of xml.matchAll(/<w:p(?: [^>]*)?>[\s\S]*?<\/w:p>/g)) {
    const props = p.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? "", style = props.match(/<w:pStyle w:val="([^"]+)"/)?.[1] ?? "";
    const jc = props.match(/<w:jc w:val="([^"]+)"/)?.[1], line = +(props.match(/<w:spacing [^>]*w:line="(\d+)"/)?.[1] ?? 0);
    const s: Style = /^(?:Heading1|Title)$/i.test(style) ? "heading" : /^Heading[2-9]$/i.test(style) ? "subheading" : /quote/i.test(style) ? "quote" : /^Single$/i.test(style) || (line > 0 && line <= 276) ? "single" : "body";
    const a = jc === "center" ? "center" : jc === "right" || jc === "end" ? "right" : jc === "both" ? "justify" : undefined;
    const r: Run[] = [];
    for (const [run] of p.replace(props, "").matchAll(/<w:r(?: [^>]*)?>[\s\S]*?<\/w:r>/g)) {
      const rp = run.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
      let t = "";
      for (const m of run.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|(<w:tab\/>)|<w:(?:br|cr)(?: [^>]*)?\/>|(<w:noBreakHyphen\/>)/g)) t += m[1] !== undefined ? decode(m[1]) : m[2] ? "\t" : m[3] ? "-" : /w:type="page"/.test(m[0]) ? "" : "\n";
      if (!t) continue;
      // The heading style is already bold; carrying it twice would stick to words later moved out of the heading.
      const x: Run = { t, ...(on(rp, "b") && s !== "heading" && s !== "subheading" ? { b: true } : {}), ...(on(rp, "i") ? { i: true } : {}), ...(on(rp, "u") ? { u: true } : {}) };
      const last = r[r.length - 1];
      if (last && !!last.b === !!x.b && !!last.i === !!x.i && !!last.u === !!x.u) last.t += t; else r.push(x);
    }
    if (r[0]) r[0].t = r[0].t.replace(/^\t+/, ""); // the page indents by itself
    const num = props.match(/<w:numPr>[\s\S]*?<\/w:numPr>/)?.[0], id = num?.match(/<w:numId w:val="(\d+)"/)?.[1];
    const block: Block = { s, ...(a ? { a: a as Align } : {}), r: r.filter((x) => x.t) };
    found.push({ block, text: textOf(block), listKey: id && id !== "0" && (num!.match(/<w:ilvl w:val="(\d+)"/)?.[1] ?? "0") === "0" ? id : undefined });
  }
  // Word keeps automatic numbers outside the text; here they are written out, so ¶ 12 stays ¶ 12.
  withNumbers(found).forEach((p, i) => { if (p.num && found[i].listKey && !/^\s*\d{1,4}\.\s/.test(p.text)) found[i].block.r.unshift({ t: `${p.num}. ` }); });
  const feet = (await zip.file("word/footnotes.xml")?.async("string"))?.match(/<w:footnote (?![^>]*w:type=)[^>]*>/g)?.length ?? 0;
  const notes = [
    feet && `${feet} footnote${feet === 1 ? " was" : "s were"} not brought in, and any cites in ${feet === 1 ? "it were" : "them were"} not checked`,
    /<w:tbl[ >]/.test(xml) && "tables came in as plain paragraphs (a caption may need straightening)",
    /<w:(?:ins|del) /.test(xml) && "tracked changes were read as if accepted",
    /<w:drawing[ >]|<w:pict[ >]/.test(xml) && "pictures were left out",
    zip.file("word/comments.xml") && "comments were left out",
  ].filter((x): x is string => !!x);
  return { blocks: found.map((f) => f.block), notes };
}

const JC = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED };
export async function toDocx(blocks: Block[]): Promise<Buffer> {
  const id = { body: undefined, heading: "Heading1", subheading: "Heading2", quote: "BlockQuote", single: "Single" };
  const font = "Times New Roman", plain = { font, size: 24, color: "000000" };
  const children = blocks.map((b) => new Paragraph({
    style: id[b.s], alignment: b.a && JC[b.a],
    indent: b.s === "body" && (!b.a || b.a === "left" || b.a === "justify") && !/^\s*\d{1,4}\.\s/.test(textOf(b)) ? { firstLine: 720 } : undefined,
    children: b.r.flatMap((r) => r.t.split("\n").map((t, i) => new TextRun({ text: t, break: i ? 1 : undefined, bold: r.b, italics: r.i, underline: r.u ? {} : undefined }))),
  }));
  return Packer.toBuffer(new Document({
    styles: {
      default: {
        document: { run: plain, paragraph: { spacing: { line: 480 } } },
        heading1: { run: { ...plain, bold: true }, paragraph: { spacing: { line: 240, before: 240, after: 240 }, keepNext: true } },
        heading2: { run: { ...plain, bold: true }, paragraph: { spacing: { line: 240, before: 120, after: 240 }, indent: { left: 720 }, keepNext: true } },
      },
      paragraphStyles: [
        { id: "BlockQuote", name: "Block Quote", basedOn: "Normal", paragraph: { spacing: { line: 240, after: 240 }, indent: { left: 720, right: 720 } } },
        { id: "Single", name: "Single", basedOn: "Normal", paragraph: { spacing: { line: 240 } } },
      ],
    },
    sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } }, children,
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT] })] })] }) } }],
  }));
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const PRINT = `@page{size:8.5in 11in;margin:1in}body{margin:0;font:12pt "Times New Roman","Liberation Serif",Times,serif;color:#000}p{margin:0;line-height:2;white-space:pre-wrap;overflow-wrap:anywhere;orphans:2;widows:2}
.indent{text-indent:.5in}.heading,.subheading{font-weight:bold;line-height:1.15;margin:12pt 0;break-after:avoid;break-inside:avoid}.subheading{margin-left:.5in}.quote{line-height:1.15;margin:0 .5in 12pt}.single{line-height:1.15}
h1{font-size:12pt;text-align:center;margin:0 0 18pt;break-after:avoid}h2{font-size:12pt;margin:14pt 0 6pt;break-after:avoid}.t{display:flex;align-items:flex-end;margin:0 0 7pt;line-height:1.15;break-inside:avoid}.t .n{max-width:78%;padding-left:.3in;text-indent:-.3in}.t .d{flex:1;border-bottom:1.5px dotted #000;margin:0 4px 3px}.sub{margin-left:.4in}.new{break-before:page}`;
const page = (body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${PRINT}</style></head><body>${body}</body></html>`;
export function printHtml(blocks: Block[]): string {
  return page(blocks.map((b) => {
    const indent = b.s === "body" && (!b.a || b.a === "left" || b.a === "justify") && !/^\s*\d{1,4}\.\s/.test(textOf(b));
    return `<p class="${b.s}${indent ? " indent" : ""}"${b.a ? ` style="text-align:${b.a}"` : ""}>${b.r.map((r) => { let h = esc(r.t); if (r.u) h = `<u>${h}</u>`; if (r.i) h = `<i>${h}</i>`; if (r.b) h = `<b>${h}</b>`; return h; }).join("") || "&#8203;"}</p>`;
  }).join("\n"));
}

/** Pages as citable units. A citation split by a page break is put back together on the page where it starts. */
export function pageUnits(pages: string[]): Unit[] {
  const text = [...pages];
  for (let i = 0; i + 1 < text.length; i++) {
    const at = text[i].length;
    const joined = `${text[i]} ${text[i + 1]}`, span = findAuthorities(joined).find((a) => a.start < at && a.end > at + 1);
    if (span) { text[i] = joined.slice(0, span.end); text[i + 1] = joined.slice(span.end); }
  }
  return text.map((t, i) => ({ ref: i + 1, text: t }));
}

/** The page each heading sits on, searching forward so a phrase repeated later in the brief is not mistaken for it. */
export function headingPages(blocks: Block[], pages: string[]): { text: string; sub: boolean; page: number }[] {
  const flat = pages.map(squash);
  let from = 0, pos = 0;
  return blocks.filter((b) => (b.s === "heading" || b.s === "subheading") && textOf(b).trim()).flatMap((b) => {
    const text = textOf(b).replace(/\s+/g, " ").trim(), want = squash(text);
    for (let i = from; i < flat.length; i++) {
      const hit = flat[i].indexOf(want, i === from ? pos : 0);
      if (hit >= 0) { from = i; pos = hit + want.length; return [{ text, sub: b.s === "subheading", page: i + 1 }]; }
    }
    return [];
  });
}

const row = (html: string, ref: string, sub = false) => `<div class="t${sub ? " sub" : ""}"><span class="n">${html}</span><span class="d"></span><span>${esc(ref)}</span></div>`;
const caseName = (display: string) => { const m = display.match(/^(.+?),(?= \d)/); return m && /\bv\.|^In re|^Matter of/.test(m[1]) ? `<i>${esc(m[1])}</i>${esc(display.slice(m[1].length))}` : esc(display); };
export const roman = (n: number) => { let out = ""; for (const [v, s] of [[50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]] as [number, string][]) while (n >= v) { out += s; n -= v; } return out; };

async function pagesOf(pdf: Uint8Array): Promise<string[]> {
  const dir = await mkdtemp(join(tmpdir(), "ls-draft-"));
  try { const f = join(dir, "draft.pdf"); await writeFile(f, pdf); return (await pdfLines(f)).map((l) => l.join(" ")); } finally { await rm(dir, { recursive: true, force: true }); }
}

/** Prints the draft, reads the printed pages to build the tables, and binds them in front with roman page numbers. */
export async function toPdf(blocks: Block[], print: Printer, tables = true): Promise<{ bytes: Uint8Array; pages: number; front: number; authorities: number }> {
  const body = await PDFDocument.load(await print(printHtml(blocks)));
  const out = await PDFDocument.create();
  let front = 0, authorities = 0;
  if (tables) {
    const pages = await pagesOf(await body.save()), heads = headingPages(blocks, pages), groups = tableOfAuthorities(collectAuthorities(pageUnits(pages)), "Page");
    authorities = groups.reduce((n, g) => n + g.entries.length, 0);
    const parts: string[] = [];
    if (heads.length > 1) parts.push(`<h1>TABLE OF CONTENTS</h1>${heads.map((h) => row(esc(h.text), String(h.page), h.sub)).join("")}`);
    if (authorities) parts.push(`<h1${parts.length ? ' class="new"' : ""}>TABLE OF AUTHORITIES</h1>${groups.map((g) => `<h2>${esc(g.heading)}</h2>${g.entries.map((e) => row(caseName(e.display), e.refs)).join("")}`).join("")}`);
    if (parts.length) { const f = await PDFDocument.load(await print(page(parts.join("")))); front = f.getPageCount(); for (const p of await out.copyPages(f, f.getPageIndices())) out.addPage(p); }
  }
  for (const p of await out.copyPages(body, body.getPageIndices())) out.addPage(p);
  const font = await out.embedFont(StandardFonts.TimesRoman);
  out.getPages().forEach((p, i) => { const t = i < front ? roman(i + 1) : String(i - front + 1); p.drawText(t, { x: (p.getWidth() - font.widthOfTextAtSize(t, 12)) / 2, y: 36, size: 12, font }); });
  return { bytes: await out.save(), pages: body.getPageCount(), front, authorities };
}

const fileOf = (matter: string, name: string, ext = "docx") => join(matter, DRAFTS, `${name}.${ext}`);
export async function listDrafts(matter: string): Promise<{ name: string; changed: string }[]> {
  const names = (await readdir(join(matter, DRAFTS)).catch(() => [] as string[])).filter((f) => /\.docx$/i.test(f) && !/^[.~]/.test(f));
  const all = await Promise.all(names.map(async (f) => ({ name: f.slice(0, -5), changed: (await stat(join(matter, DRAFTS, f))).mtime.toISOString() })));
  return all.sort((a, b) => b.changed.localeCompare(a.changed));
}
export const openDraft = async (matter: string, name: string) => fromDocx(await readFile(fileOf(matter, draftName(name))).catch(() => { throw new Error(`There is no draft called "${name}" in this matter.`); }));

/** Saves a draft. `was` is the name it was open under; a different name renames it. Another draft is never overwritten. */
export async function saveDraftFile(matter: string, name: string, blocks: Block[], was?: string): Promise<{ name: string; kept?: string }> {
  name = draftName(name);
  const file = fileOf(matter, name), old = was ? fileOf(matter, draftName(was)) : undefined;
  if (file !== old && existsSync(file) && file.toLowerCase() !== old?.toLowerCase()) throw new Error(`There is already a draft called "${name}" in this matter. Choose another name.`);
  await mkdir(join(matter, DRAFTS), { recursive: true });
  const bytes = await toDocx(blocks);
  const renaming = old && old !== file && existsSync(old);
  // Written under the old name first, so an edit made in Word meanwhile is noticed and kept; then moved to the new one.
  const kept = await writeKeeping(renaming ? old : file, bytes);
  if (renaming) {
    const caseOnly = file.toLowerCase() === old.toLowerCase(); // on a Mac these are the same file
    if (caseOnly) await rm(old);
    await writeKeeping(file, bytes);
    if (!caseOnly) await rm(old);
  }
  return { name, kept };
}
export async function savePdf(matter: string, name: string, blocks: Block[], print: Printer, tables: boolean) {
  const { bytes, ...counts } = await toPdf(blocks, print, tables);
  await mkdir(join(matter, DRAFTS), { recursive: true });
  const file = `${draftName(name)}.pdf`, kept = await writeKeeping(join(matter, DRAFTS, file), bytes);
  return { file, kept, ...counts };
}
