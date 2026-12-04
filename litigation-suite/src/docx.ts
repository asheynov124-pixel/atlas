import JSZip from "jszip";
import { readFile } from "node:fs/promises";
import type { Para } from "./types.ts";

const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** Number a paragraph list: a leading "12." in the text wins; otherwise count Word's automatic list items. */
export function withNumbers(paras: { text: string; listKey?: string }[]): Para[] {
  const counters = new Map<string, number>();
  return paras.map((p, index) => {
    let num: string | undefined;
    const m = p.text.match(/^\s*(\d{1,4})\.\s+\S/);
    if (m) num = m[1];
    else if (p.listKey && p.text.trim()) {
      const n = (counters.get(p.listKey) ?? 0) + 1;
      counters.set(p.listKey, n);
      num = String(n);
    }
    return { index, text: p.text, num };
  });
}

/** Read the paragraphs of a .docx, counting Word's automatic list numbers (which are not in the text). */
export async function readDocx(file: string): Promise<Para[]> {
  const zip = await JSZip.loadAsync(await readFile(file));
  const xml = await zip.file("word/document.xml")?.async("string");
  if (!xml) throw new Error(`${file} is not a Word document`);
  const out: { text: string; listKey?: string }[] = [];
  for (const m of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const p = m[0];
    let text = "";
    for (const t of p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g)) text += t[1] !== undefined ? decode(t[1]) : " ";
    const num = p.match(/<w:numPr>[\s\S]*?<\/w:numPr>/)?.[0];
    const numId = num?.match(/<w:numId w:val="(\d+)"/)?.[1];
    const lvl = num?.match(/<w:ilvl w:val="(\d+)"/)?.[1] ?? "0";
    out.push({ text, listKey: numId && numId !== "0" && lvl === "0" ? numId : undefined });
  }
  return withNumbers(out);
}
