import { readdir, readFile } from "node:fs/promises";
import { join, extname, basename } from "node:path";
import { readDocx } from "./docx.ts";
import type { Locator, RecordDoc, RecordPage } from "./types.ts";

/** Text lines of each PDF page, top to bottom. */
const STAMP = /Case \d:\d{2}-cv-\S+|Document ?\d+(?:-\d+)?|Filed \d+\/\d+\/\d+|Page \d+ of \d+|Page ?ID:? ?\d+|\s/g;

/** Pages that are pictures and gave up no words, and why if the reader itself failed. Silence here would pass for an empty exhibit. */
export interface Unread { pages: number[]; why?: string }
export const unreadNote = (name: string, u: Unread) => `${name}: ${u.pages.length === 1 ? `page ${u.pages[0]} is a picture` : `pages ${ranges(u.pages)} are pictures`} with no words read from ${u.pages.length === 1 ? "it" : "them"}${u.why ? ` (the page reader failed: ${u.why})` : ""}. Nothing below reflects ${u.pages.length === 1 ? "that page" : "those pages"}; look at ${u.pages.length === 1 ? "it" : "them"}.`;
const ranges = (ns: number[]) => ns.reduce<number[][]>((r, n) => { const l = r[r.length - 1]; if (l && l[1] === n - 1) l[1] = n; else r.push([n, n]); return r; }, []).map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(", ");

export async function pdfLines(file: string, unread: (u: Unread) => void = () => {}): Promise<string[][]> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const bytes = new Uint8Array(await readFile(file));
  const pdf = await getDocument({ data: bytes.slice(), useSystemFonts: true, verbosity: 0 }).promise;
  const pages: string[][] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    const rows = new Map<number, { x: number; w: number; h: number; s: string }[]>();
    for (const it of content.items as { str: string; transform: number[]; width?: number; height?: number }[]) {
      if (!it.str.trim()) continue;
      const y = Math.round(it.transform[5] / 3) * 3;
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y)!.push({ x: it.transform[4], w: it.width ?? 0, h: it.height || Math.abs(it.transform[3]) || 10, s: it.str });
    }
    // Some PDFs store a word as several runs of letters. Runs that touch are one word; a space goes only where the
    // page shows a gap.
    const join = (r: { x: number; w: number; h: number; s: string }[]) => {
      let line = "", end = -Infinity;
      for (const c of r.sort((a, b) => a.x - b.x)) {
        const touching = c.w > 0 && end > -Infinity && c.x - end < Math.max(0.5, c.h * 0.1);
        line += !line || touching || /\s$/.test(line) || /^\s/.test(c.s) ? c.s : ` ${c.s}`;
        end = c.w > 0 ? c.x + c.w : -Infinity;
      }
      return line.replace(/\s+/g, " ").trim();
    };
    pages.push([...rows.entries()].sort((a, b) => b[0] - a[0]).map(([, r]) => join(r)));
  }
  // A page whose only text is the court's filing stamp is a photograph of a page: read the photograph.
  const scanned = pages.map((l, i) => (l.join("").replace(STAMP, "").length < 40 ? i + 1 : 0)).filter(Boolean);
  let why: string | undefined, got = new Map<number, string[]>();
  if (scanned.length && process.env.LS_NO_OCR !== "1") {
    const { readScannedPages } = await import("./ocr.ts");
    got = await readScannedPages(bytes, pdf, scanned, (m) => process.stderr.write(`${basename(file)}: ${m}\n`)).catch((e) => { why = String((e as Error)?.message ?? e).split("\n")[0].slice(0, 160); return new Map<number, string[]>(); });
    for (const [n, lines] of got) if (lines.length) pages[n - 1] = lines;
  }
  const blank = scanned.filter((n) => !got.get(n)?.length);
  if (blank.length) unread({ pages: blank, why });
  return pages;
}

/** Split a page into numbered transcript lines (1-25) and find the page number printed on it. */
export function parseTranscriptPage(lines: string[]): { printed?: number; lines: Record<number, string> } {
  const out: Record<number, string> = {};
  let printed: number | undefined;
  let expect = 1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const solo = line.match(/^\s*(Page\s+)?(\d{1,4})\s*$/i);
    if (solo) {
      const n = +solo[2];
      const nextStartsSame = new RegExp(`^\\s*${n}\\s+\\S`).test(lines[i + 1] ?? "");
      // A bare number is a blank transcript line only if it is the next line number expected.
      if (solo[1] || n !== expect || nextStartsSame || expect > 25) printed ??= n;
      else { out[n] = ""; expect = n + 1; }
      continue;
    }
    const m = line.match(/^\s*(\d{1,2})\s+(\S.*)$/);
    if (m && +m[1] === expect) { out[expect] = m[2].trim(); expect++; }
  }
  return { printed, lines: out };
}

function toPages(raw: string[][]): { kind: RecordDoc["kind"]; pages: RecordPage[] } {
  const parsed = raw.map(parseTranscriptPage);
  const transcriptPages = parsed.filter((p) => Object.keys(p.lines).length >= 8).length;
  if (transcriptPages >= Math.max(1, raw.length / 2)) {
    // Printed page numbers govern; fill gaps by counting on from the last one seen.
    let last: number | undefined;
    const pages = parsed.map((p, i) => {
      const n: number = p.printed ?? (last !== undefined ? last + 1 : i + 1);
      last = n;
      return { n, text: Object.values(p.lines).join(" "), lines: p.lines };
    });
    return { kind: "transcript", pages };
  }
  return { kind: "document", pages: raw.map((l, i) => ({ n: i + 1, text: l.join("\n") })) };
}

interface ManifestEntry { file: string; label?: string; title?: string; aliases?: string[] }

/** Index every exhibit in a matter folder. Files are named "Ex. A - Rivera Dep.pdf"; exhibits.json can override. */
export async function indexMatter(dir: string): Promise<RecordDoc[]> {
  let manifest: ManifestEntry[] = [];
  try { manifest = JSON.parse(await readFile(join(dir, "exhibits.json"), "utf8")); } catch { /* optional */ }
  const docs: RecordDoc[] = [];
  for (const name of (await readdir(dir)).sort()) {
    const ext = extname(name).toLowerCase();
    if (![".pdf", ".txt", ".docx"].includes(ext)) continue;
    const entry = manifest.find((e) => e.file === name);
    const m = basename(name, ext).match(/^Ex(?:h(?:ibit)?)?\.?\s*([A-Z]{1,2}|\d{1,3})\s*[-–_ ]\s*(.+)$/i);
    const label = entry?.label ?? m?.[1]?.toUpperCase();
    if (!label) continue; // not an exhibit (for example the brief itself)
    const title = entry?.title ?? m?.[2]?.trim() ?? name;
    const file = join(dir, name);
    let raw: string[][], unread: Unread | undefined;
    if (ext === ".pdf") raw = await pdfLines(file, (u) => { unread = u; });
    else if (ext === ".docx") raw = [(await readDocx(file)).map((p) => (p.num && !/^\s*\d+\./.test(p.text) ? `${p.num}. ` : "") + p.text)];
    else raw = (await readFile(file, "utf8")).split("\f").map((pg) => pg.split(/\r?\n/));
    docs.push({ label, title, aliases: [title, ...(entry?.aliases ?? [])], file, ...toPages(raw), ...(unread ? { unread } : {}) });
  }
  return docs;
}

export type Resolved = { ok: true; passage: string } | { ok: false; reason: string };

/** Fetch the text a locator points at, or say exactly why it cannot be found. */
export function resolve(doc: RecordDoc, loc: Locator): Resolved {
  const page = (n: number) => doc.pages.find((p) => p.n === n);
  const range = doc.pages.length ? `${doc.pages[0].n}-${doc.pages[doc.pages.length - 1].n}` : "none";
  if (loc.kind === "whole") return { ok: true, passage: "" };
  if (loc.kind === "page") {
    const parts: string[] = [];
    for (let n = loc.p1; n <= loc.p2; n++) {
      const p = page(n);
      if (!p) return { ok: false, reason: `page ${n} is not in Ex. ${doc.label} (pages ${range})` };
      parts.push(p.text);
    }
    return { ok: true, passage: parts.join("\n") };
  }
  if (loc.kind === "pageline") {
    if (doc.kind !== "transcript") return { ok: false, reason: `Ex. ${doc.label} has no line numbers; cite a page or paragraph` };
    const parts: string[] = [];
    for (let n = loc.p1; n <= loc.p2; n++) {
      const p = page(n);
      if (!p?.lines) return { ok: false, reason: `page ${n} is not in Ex. ${doc.label} (pages ${range})` };
      const from = n === loc.p1 ? loc.l1 : 1;
      const to = n === loc.p2 ? loc.l2 : 25;
      if (n === loc.p1 && !(from in p.lines)) return { ok: false, reason: `line ${from} does not exist on page ${n} of Ex. ${doc.label}` };
      if (n === loc.p2 && !(to in p.lines)) return { ok: false, reason: `line ${to} does not exist on page ${n} of Ex. ${doc.label}` };
      for (let l = from; l <= to; l++) if (p.lines[l]) parts.push(p.lines[l]);
    }
    return { ok: true, passage: parts.join(" ") };
  }
  const all = doc.pages.map((p) => p.text).join("\n").split(/\r?\n/);
  const parts: string[] = [];
  for (let n = loc.n1; n <= loc.n2; n++) {
    const at = all.findIndex((l) => new RegExp(`^\\s*${n}\\.\\s`).test(l));
    if (at < 0) return { ok: false, reason: `paragraph ${n} not found in Ex. ${doc.label}` };
    let end = all.findIndex((l, i) => i > at && /^\s*\d+\.\s/.test(l));
    if (end < 0) end = all.length;
    parts.push(all.slice(at, end).join(" ").trim());
  }
  return { ok: true, passage: parts.join(" ") };
}
