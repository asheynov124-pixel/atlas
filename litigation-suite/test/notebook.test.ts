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
