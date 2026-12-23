// Reading scanned pages. A scanned filing is a stack of photographs: there is no text in it to search, cite or map.
// This turns each photographed page back into lines of text on this computer. Nothing is uploaded, and a page is
// only ever read once: the result is kept beside the other working files and reused the next time the PDF is opened.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const cacheDir = () => process.env.LS_OCR ?? join(homedir(), ".litigation-suite", "ocr");

type Page = { getViewport(o: { scale: number }): { width: number; height: number }; render(o: unknown): { promise: Promise<void> } };
type Pdf = { getPage(n: number): Promise<Page>; canvasFactory: { create(w: number, h: number): { canvas: { toBuffer(t: string): Buffer; width: number }; context: unknown } } };

/**
 * Repairs the two misreadings that matter to a pleading. The rule down the middle of a caption reads as a stray colon
 * at the end of the line. And a roman numeral in capitals reads as its lookalikes: "COUNT IT" is COUNT II, "COUNT 111"
 * is COUNT III.
 */
export const tidy = (line: string): string => line.replace(/\s+[:;|]$/, "").replace(/\s+/g, " ").trim()
  .replace(/^(COUNT|POINT) ([IVXT1l|]{1,6})$/, (_, w: string, n: string) => `${w} ${n.replace(/[T1l|]/g, "I")}`);

/** The words on a page that carry no text, as the lines a reader would see. `wanted` are 1-based page numbers. */
export async function readScannedPages(bytes: Uint8Array, pdf: unknown, wanted: number[], log: (s: string) => void = () => {}): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  if (!wanted.length) return out;
  const file = join(cacheDir(), `${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}.json`);
  let kept: Record<string, string[]> = {};
  try { kept = JSON.parse(await readFile(file, "utf8")); } catch { /* first time this PDF is read */ }
  const todo = wanted.filter((n) => !kept[n]);
  if (todo.length) {
    const require = createRequire(import.meta.url);
    const { createWorker } = await import("tesseract.js");
    const worker = await createWorker("eng", 1, { langPath: join(dirname(require.resolve("@tesseract.js-data/eng/package.json")), "4.0.0"), cachePath: cacheDir(), gzip: true });
    await mkdir(cacheDir(), { recursive: true });
    try {
      for (const [i, n] of todo.entries()) {
        const page = await (pdf as Pdf).getPage(n), view = page.getViewport({ scale: 2 });
        const surface = (pdf as Pdf).canvasFactory.create(Math.ceil(view.width), Math.ceil(view.height));
        await page.render({ canvasContext: surface.context, viewport: view, canvas: surface.canvas }).promise;
        const { data } = await worker.recognize(surface.canvas.toBuffer("image/png"));
        kept[n] = data.text.split("\n").map(tidy).filter(Boolean);
        surface.canvas.width = 0;
        if ((i + 1) % 10 === 0 || i + 1 === todo.length) { log(`read ${i + 1} of ${todo.length} scanned pages`); await writeFile(`${file}.tmp`, JSON.stringify(kept)); await rename(`${file}.tmp`, file); }
      }
    } finally { await worker.terminate(); }
  }
  for (const n of wanted) out.set(n, kept[n] ?? []);
  return out;
}
