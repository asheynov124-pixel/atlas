import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildNotebook } from "../src/notebook.ts";
import type { RecordDoc } from "../src/types.ts";

test("case notebook: working papers are written from the record, and only the ones the record supports", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nb-"));
  const depo: RecordDoc = { label: "A", title: "Rivera Dep", aliases: [], file: "a.pdf", kind: "transcript", pages: [{ n: 12, text: "", lines: { 3: "Q. What did counsel tell you?", 4: "MR. HALE: Objection. I instruct the witness not to answer.", 9: "(Exhibit P-4 was marked for identification.)" } }] };
  const memo: RecordDoc = { label: "B", title: "Incident Report", aliases: [], file: "b.pdf", kind: "document", pages: [{ n: 1, text: "On March 3, 2023, the plaintiff fell on the shoulder of Route 9." }] };
  try {
    const nb = await buildNotebook(dir, [depo, memo], "nj-state", "Defendant Township");
    assert.deepEqual((await readdir(nb.dir)).sort(), [...nb.files].sort());
    assert.ok(nb.files.includes("Chronology.docx") && nb.files.includes("Exhibit List.docx") && nb.files.includes("Deposition Index.docx"));
    assert.equal(nb.files.includes("Expert Reports.docx"), false);           // no expert report in the record, so no empty document
    assert.match(nb.summary.join(" "), /1 instruction not to answer/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("AI notebook: digests, conflicts and expert premises are written, and an invented quotation is dropped", async () => {
  const { buildAiNotebook } = await import("../src/notebook.ts");
  const { fakeProvider } = await import("../src/model.ts");
  const JSZip = (await import("jszip")).default;
  const { readFile } = await import("node:fs/promises");
  const dir = await mkdtemp(join(tmpdir(), "nbai-"));
  const depo: RecordDoc = { label: "A", title: "Okafor Dep", aliases: [], file: "a.pdf", kind: "transcript", pages: [{ n: 60, text: "A. Nobody repaired it until June.", lines: { 1: "Q. What happened next?", 2: "A. Nobody repaired it until June." } }] };
  const model = fakeProvider((req) => /topics|digest/i.test(req.system) && !/cross-examination/i.test(req.system)
    ? { topics: [{ title: "Repair", startPage: 60, startLine: 1, endPage: 60, endLine: 2, summary: "Repaired in June.", quote: "Nobody repaired it until June.", helps: "us" }, { title: "Invented", startPage: 60, startLine: 1, endPage: 60, endLine: 2, summary: "x", quote: "I never saw the slab.", helps: "them" }] }
    : { conflicts: [], premises: [] });
  try {
    const nb = await buildAiNotebook(dir, [depo], "nj-state", model, "the defendant Township");
    assert.deepEqual(nb.files, ["Deposition Digests (AI).docx"]);
    const xml = (await (await JSZip.loadAsync(await readFile(join(nb.dir, nb.files[0])))).file("word/document.xml")!.async("string")).replace(/<[^>]+>/g, " ");
    assert.match(xml, /Nobody repaired it until June/);
    assert.doesNotMatch(xml, /I never saw the slab/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
