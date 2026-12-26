import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { createHandler } from "../src/server.ts";
import { asBlocks, draftName, fromDocx, headingPages, openDraft, pageUnits, printHtml, roman, saveDraftFile, textOf, toDocx, toPdf, type Block } from "../src/write.ts";

process.env.LS_WRITTEN = join(await mkdtemp(join(tmpdir(), "ls-led-")), "written.json");
const BRIEF: Block[] = [
  { s: "single", a: "center", r: [{ t: "PRELIMINARY STATEMENT", b: true }] },
  { s: "heading", r: [{ t: "POINT I. THE TOWNSHIP HAD NO NOTICE" }] },
  { s: "body", r: [{ t: "Notice is required. " }, { t: "Polzo v. Cnty. of Essex", i: true }, { t: ", 209 N.J. 51, 67 (2012); N.J.S.A. 59:4-2 & “more” <b>\n\tsecond line" }] },
  { s: "subheading", r: [{ t: "A. No actual notice" }] },
  { s: "quote", r: [{ t: "a quoted passage", u: true }] },
  { s: "body", r: [] },
];

test("a draft survives the trip to a Word file and back", async () => {
  const { blocks, notes } = await fromDocx(await toDocx(BRIEF));
  assert.deepEqual(blocks, BRIEF);
  assert.deepEqual(notes, []);
});

test("Word's automatic numbers are written out and what cannot be held is reported", async () => {
  const JSZip = (await import("jszip")).default, z = new JSZip();
  const li = (t: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr></w:pPr><w:r><w:rPr><w:b w:val="0"/></w:rPr><w:t>${t}</w:t></w:r></w:p>`;
  z.file("word/document.xml", `<w:document><w:body>${li("First.")}${li("Second &amp; last.")}<w:p><w:del w:id="1"><w:r><w:delText>gone</w:delText></w:r></w:del><w:r><w:t>Kept</w:t></w:r></w:p></w:body></w:document>`);
  z.file("word/footnotes.xml", `<w:footnotes><w:footnote w:type="separator" w:id="0"/><w:footnote w:id="1"><w:p/></w:footnote></w:footnotes>`);
  const { blocks, notes } = await fromDocx(await z.generateAsync({ type: "uint8array" }));
  assert.deepEqual(blocks.map(textOf), ["1. First.", "2. Second & last.", "Kept"]);
  assert.ok(!blocks[0].r.some((r) => r.b));
  assert.match(notes.join("; "), /1 footnote was not brought in.*tracked changes/);
  await assert.rejects(fromDocx(Buffer.from("not a zip")), /not a Word file/);
});

test("saving renames, never overwrites another draft, and keeps an edit made elsewhere", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ls-wr-")), b = (t: string): Block[] => [{ s: "body", r: [{ t }] }];
  await saveDraftFile(dir, "Brief", b("one"));
  await saveDraftFile(dir, "Other", b("other"));
  await assert.rejects(saveDraftFile(dir, "Other", b("x"), "Brief"), /already a draft/);
  await assert.rejects(saveDraftFile(dir, "Brief", b("x")), /already a draft/);
  await saveDraftFile(dir, "Reply Brief", b("two"), "Brief");
  assert.deepEqual((await readdir(join(dir, "Drafts"))).sort(), ["Other.docx", "Reply Brief.docx"]);
  await saveDraftFile(dir, "reply brief", b("three"), "Reply Brief");
  await writeFile(join(dir, "Drafts", "reply brief.docx"), await toDocx(b("edited in Word")));
  const r = await saveDraftFile(dir, "reply brief", b("four"), "reply brief");
  assert.match(r.kept!, /your version, kept/);
  assert.equal(textOf((await openDraft(dir, r.kept!.slice(0, -5))).blocks[0]), "edited in Word");
  assert.equal(textOf((await openDraft(dir, "reply brief")).blocks[0]), "four");
  assert.equal(draftName("../../etc/pass:wd"), "etc pass wd");
  assert.throws(() => draftName(" .. "), /name/);
});

test("tables take their page numbers from the printed pages", async () => {
  assert.deepEqual(pageUnits(["as held in Polzo v. Cnty. of Essex, 209 N.J.", "51, 67 (2012). Next."]).map((u) => /209 N\.J\. 51/.test(u.text)), [true, false]);
  assert.deepEqual(headingPages(BRIEF, ["contents", "POINT I. THE TOWNSHIP HAD NO NOTICE text", "A. No actual notice"]).map((h) => h.page), [2, 3]);
  assert.deepEqual([1, 4, 9, 14].map(roman), ["i", "iv", "ix", "xiv"]);
  const asked: string[] = [];
  const print = async (html: string) => {
    asked.push(html);
    const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.TimesRoman);
    for (const t of asked.length === 1 ? ["Opening page.", "Polzo v. Cnty. of Essex, 209 N.J. 51, 67 (2012)."] : ["TABLE OF AUTHORITIES"]) pdf.addPage([612, 792]).drawText(t, { x: 72, y: 700, size: 12, font });
    return pdf.save();
  };
  const r = await toPdf([{ s: "body", r: [{ t: "x" }] }], print);
  assert.deepEqual([r.pages, r.front, r.authorities], [2, 1, 1]);
  assert.match(asked[1], /<i>Polzo v\. Cnty\. of Essex<\/i>, 209 N\.J\. 51 \(2012\)<\/span><span class="d"><\/span><span>2<\/span>/);
  assert.equal((await PDFDocument.load(r.bytes)).getPageCount(), 3);
});

test("nothing typed in a draft can become markup", () => {
  assert.ok(!/<script|<img/.test(printHtml(asBlocks([{ s: "x\" onload=", a: "left;}", r: [{ t: "<script>1</script><img src=x>" }, { t: 5 }] }]))));
});

test("the service saves, lists, opens and refuses other sites", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ls-ws-"));
  const server = http.createServer(createHandler(dir)).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`, send = (path: string, body: BodyInit, headers = {}) => fetch(base + path, { method: "POST", body, headers });
  try {
    assert.equal((await send("/api/drafts/save", JSON.stringify({ name: "A", blocks: BRIEF }))).status, 200);
    assert.deepEqual((await (await fetch(`${base}/api/drafts`)).json()).map((d: { name: string }) => d.name), ["A"]);
    assert.deepEqual((await (await fetch(`${base}/api/drafts/open?name=A`)).json()).blocks, BRIEF);
    assert.deepEqual((await (await send("/api/drafts/import", await readFile(join(dir, "Drafts", "A.docx")))).json()).blocks, BRIEF);
    assert.equal((await send("/api/drafts/pdf", JSON.stringify({ name: "A", blocks: BRIEF }))).status, 409);
    assert.equal((await send("/api/drafts/save", "{}", { origin: "https://evil.example" })).status, 403);
    for (const f of ["write.html", "panel.css"]) assert.equal((await fetch(`${base}/${f}`)).status, 200);
  } finally { server.close(); }
});
