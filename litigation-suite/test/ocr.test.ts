import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { splitCounts } from "../src/claimmap.ts";
import { readParas } from "../src/toa.ts";

// A scanned filing made here: each page is typed onto a picture, and the PDF holds only the pictures.
async function scannedPdf(pages: string[][]): Promise<Uint8Array> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const blank = await PDFDocument.create(); blank.addPage([612, 792]);
  const host = await getDocument({ data: await blank.save(), verbosity: 0 }).promise as unknown as { canvasFactory: { create(w: number, h: number): { canvas: { toBuffer(t: string): Buffer }; context: { fillStyle: string; font: string; fillRect(x: number, y: number, w: number, h: number): void; fillText(t: string, x: number, y: number): void } } } };
  const out = await PDFDocument.create();
  for (const lines of pages) {
    const { canvas, context: g } = host.canvasFactory.create(1224, 1584);
    g.fillStyle = "#fff"; g.fillRect(0, 0, 1224, 1584); g.fillStyle = "#000"; g.font = "28px serif";
    lines.forEach((l, i) => g.fillText(l, 140, 180 + i * 52));
    const img = await out.embedPng(canvas.toBuffer("image/png")), page = out.addPage([612, 792]);
    page.drawImage(img, { x: 0, y: 0, width: 612, height: 792 });
  }
  return out.save();
}

test("a scanned complaint is read on this computer: paragraphs, counts and all", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ls-ocr-"));
  process.env.LS_OCR = join(dir, "cache");
  const file = join(dir, "Scanned complaint.pdf");
  await writeFile(file, await scannedPdf([
    ["SUPERIOR COURT OF NEW JERSEY", "1. Plaintiff Maria Rivera lives in Eastfield, New Jersey.", "2. Defendant Township of Eastfield is a public entity.", "3. On March 3, 2025, plaintiff fell on a pothole on Maple Avenue.", "COUNT ONE", "DANGEROUS CONDITION OF PUBLIC PROPERTY", "4. The pothole was a dangerous condition under N.J.S.A. 59:4-2."],
    ["5. The Township had notice of the pothole and failed to repair it.", "COUNT TWO", "NEGLIGENCE", "6. The Township owed plaintiff a duty of care and breached it.", "7. As a result plaintiff was injured."],
  ]));
  const paras = await readParas(file);
  const text = paras.map((p) => p.text).join("\n");
  assert.match(text, /Plaintiff Maria Rivera lives in Eastfield/);
  assert.match(text, /59:4-2/);
  assert.deepEqual(paras.filter((p) => p.num).map((p) => p.num), ["1", "2", "3", "4", "5", "6", "7"]);
  const { counts, common } = splitCounts(paras);
  assert.deepEqual(counts.map((c) => c.label.toUpperCase()), ["COUNT ONE", "COUNT TWO"]);
  assert.match(counts[0].title, /DANGEROUS CONDITION/);
  assert.equal(common.filter((p) => p.num).length, 3);
  // The second read comes from the saved copy, not from recognizing the pictures again.
  const t = Date.now(); await readParas(file);
  assert.ok(Date.now() - t < 1500, "cached read");
});
