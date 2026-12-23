// Writes a one-page "scan" (a picture of typed text, no text in the file) for checking that a build can read pictures of pages.
import { writeFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";

type Host = { canvasFactory: { create(w: number, h: number): { canvas: { toBuffer(t: string): Buffer }; context: { fillStyle: string; font: string; fillRect(x: number, y: number, w: number, h: number): void; fillText(t: string, x: number, y: number): void } } } };
const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
const blank = await PDFDocument.create(); blank.addPage([612, 792]);
const host = await getDocument({ data: await blank.save(), verbosity: 0 }).promise as unknown as Host;
const { canvas, context: g } = host.canvasFactory.create(1224, 1584);
g.fillStyle = "#fff"; g.fillRect(0, 0, 1224, 1584); g.fillStyle = "#000"; g.font = "28px serif";
["SUPERIOR COURT OF NEW JERSEY", "1. Plaintiff Maria Rivera lives in Eastfield, New Jersey.", "2. Plaintiff fell on Maple Avenue on March 3, 2023."].forEach((l, i) => g.fillText(l, 140, 180 + i * 52));
const out = await PDFDocument.create(), img = await out.embedPng(canvas.toBuffer("image/png"));
out.addPage([612, 792]).drawImage(img, { x: 0, y: 0, width: 612, height: 792 });
await writeFile(process.argv[2] ?? "scan.pdf", await out.save());
