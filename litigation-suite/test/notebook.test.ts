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

test("deposition prep: exhibits that name the witness, the witness's own statement, other testimony, and elements from the complaint", async () => {
  const { witnessPrep, witnessPrepDocx } = await import("../src/depoprep.ts");
  const { mapClaims } = await import("../src/claimmap.ts");
  const doc = (label: string, title: string, kind: "transcript" | "document", text: string) => ({ label, title, aliases: [title], file: `${title}.pdf`, kind, pages: [{ n: 1, text, lines: [] }] }) as never;
  const record = [
    doc("A", "Rivera Dep", "transcript", "Q. Who inspected the sidewalk? A. Mr. Okafor inspected the sidewalk in March and told me the slab was raised."),
    doc("B", "Okafor Cert", "document", "CERTIFICATION OF DANIEL OKAFOR 1. I am the Township's superintendent of public works and have held that position since 2015. 2. The Township received no complaint about the sidewalk before the fall."),
    doc("C", "Incident Report", "document", "Reported by D. Okafor: the raised slab was a dangerous condition and the department had notice of it from a resident's call in January."),
    doc("D", "Okafor Dep", "transcript", "Q. State your name. A. Daniel Okafor."),
  ];
  const P = (num: string | undefined, text: string) => ({ num, text });
  const map = await mapClaims([P("1", "Plaintiff fell on a raised sidewalk slab owned by the Township on March 3, 2025."), P(undefined, "COUNT ONE"), P(undefined, "DANGEROUS CONDITION OF PUBLIC PROPERTY, N.J.S.A. 59:4-2"), P("2", "The raised slab was a dangerous condition of public property."), P("3", "The Township had actual or constructive notice of the condition.")]);
  const w = witnessPrep("Daniel Okafor", record, "nj-state", map);
  assert.match(w.own ?? "", /Ex\. D/, "the witness's own transcript is set aside");
  assert.deepEqual(w.exhibits.map((x) => [x.label, x.own]), [["B", true], ["C", false]]);
  assert.ok(w.exhibits[0].passages.every((q) => !/^CERTIFICATION OF/.test(q.text)) && w.exhibits[0].passages.some((q) => /received no complaint/.test(q.text)), "a caption is not a passage; the sworn statements are");
  assert.match(w.exhibits[1].foundation.join(" "), /N\.J\.R\.E\. 901/); assert.match(w.exhibits[1].foundation.join(" "), /803\(c\)\(6\)/);
  assert.match(w.said[0].cite + w.said[0].text, /Rivera Dep 1.*Okafor inspected/);
  assert.ok(w.topics.some((t) => /notice/i.test(t.element) && t.passages.some((q) => q.cite === "Ex. C at 1")), "the incident report ties the witness to notice");
  assert.match(witnessPrep("Okafor", record, "dnj").exhibits[1].foundation.join(" "), /Fed\. R\. Evid\. 803\(6\)/);
  assert.ok((await witnessPrepDocx(w)).length > 2000);
  assert.throws(() => witnessPrep(" ", record, "nj-state"));
});
