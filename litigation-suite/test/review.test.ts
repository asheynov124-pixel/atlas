// Faults found when this branch was read end to end before release. Each test is built from the input that showed it.
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { answerShell } from "../src/answer.ts";
import { checkAuthority } from "../src/citator.ts";
import { mapClaims, splitCounts, suesPublicEntity } from "../src/claimmap.ts";
import { withNumbers } from "../src/docx.ts";
import { writeKeeping } from "../src/keep.ts";
import { buildLibrary, libraryMeta, librarySource, snapshotToBuild, type BulkFile } from "../src/library.ts";
import { indexMatter } from "../src/record.ts";
import { stampIn } from "../src/toa.ts";

const paras = (t: string) => withNumbers(t.trim().split("\n").map((text) => ({ text })));
const tmp = () => mkdtemp(join(tmpdir(), "ls-review-"));

test("a supermarket fall is not a Tort Claims Act case because someone lives in a township", async () => {
  const m = await mapClaims(paras(`JANE ROE, Plaintiff,
v.
BIG FOODS SUPERMARKET, INC., Defendant. COMPLAINT Plaintiff, Jane Roe, of 12 Elm Street, City of Eastfield, County of Marsh, State of New Jersey, by way of complaint says:
1. Plaintiff resides in the Township of Eastfield, County of Marsh, State of New Jersey.
2. Defendant is a corporation of the State of New Jersey that owned the premises. The Eastfield Police Department responded.
3. On March 3, 2023, plaintiff slipped on a dangerous condition and was injured.
FIRST COUNT
(NEGLIGENCE)
4. Defendant owed plaintiff a duty of care and negligently allowed a dangerous condition on its premises.`));
  assert.equal(m.publicEntity, false);
  assert.equal(m.counts[0].claim?.id, "negligence");
  assert.ok(!m.counts[0].defenses.some((d) => d.element.id.startsWith("tca-")));
  assert.ok(!m.timeline.some((f) => f.code.startsWith("TCA")));
});

test("a public defendant is still seen: in the caption, by name, as employer, as the subject of an allegation", () => {
  for (const t of ["ANN ROE,\nv.\nTOWNSHIP OF EASTFIELD,\n1. Plaintiff fell.", "1. Defendant City of Eastfield owns the road.", "1. Officer Poe was employed by the Borough of Hillcrest.", "1. The County of Marsh maintains the road.", "1. Plaintiff served a notice under N.J.S.A. 59:8-8.", "ANN ROE v. JOHN POE and EASTFIELD POLICE DEPARTMENT\n1. x fell."])
    assert.equal(suesPublicEntity(paras(t)), true, t);
});

test("an age claim that pleads age is not reported as failing to plead it", async () => {
  const m = await mapClaims(paras("COUNT I\n(ADEA)\n1. Plaintiff's age was the reason for the termination."));
  assert.ok(m.counts[0].elements.find((e) => e.element.id === "adea-age")!.alleged.length);
});

test("counts past the fifteenth are counts, in words, tens and numerals", () => {
  const heads = ["FIFTEENTH COUNT", "SIXTEENTH COUNT", "TWENTIETH COUNT", "TWENTY-FIRST COUNT", "COUNT SIXTEEN", "COUNT TWENTY-TWO", "COUNT XVIII", "COUNT 24"];
  assert.deepEqual(splitCounts(paras(heads.map((h, i) => `${h}\n${i + 1}. Defendant breached a duty.`).join("\n"))).counts.map((c) => c.label), heads);
});

test("a fact that opens 'Under the agreement' or 'Pursuant to its policy' is left for the lawyer to admit or deny", async () => {
  const ps = paras(`1. Under the agreement, defendant states it will pay plaintiff monthly.
2. Pursuant to its written policy, the hospital requires two nurses on every shift.
3. Pursuant to N.J.S.A. 34:19-3, an employer is prohibited from retaliating; the statute provides a remedy.
4. Under the Law Against Discrimination Act, the statute prohibits discrimination.`);
  assert.deepEqual(answerShell(ps, await mapClaims(ps)).lines.map((l) => l.kind), ["decide", "decide", "law", "law"]);
});

test("two decisions on one page: the report is about the one the brief names", async () => {
  const op = (id: string, name: string) => ({ id, name, court: "N.J.", text: "x" });
  let asked = "";
  await checkAuthority({ kind: "case", key: "9 N.J. 9", display: "", name: "Smith v. Jones", volume: 9, reporter: "N.J.", page: 9, refs: [], pinpoints: [] },
    { name: "t", lookup: async () => [op("1", "Alpha v. Beta"), op("2", "Smith v. Jones")], citing: async (o) => { asked = o.id; return []; } });
  assert.equal(asked, "2");
});

test("the filing date comes from the court's stamp on this pleading, never from a notice of removal's exhibit", async () => {
  assert.equal(stampIn("HNT-L-000214-26 05/06/2026 2:34:31 PM Pg 1 of 65 Trans ID: LCV1")?.date, "2026-05-06");
  assert.equal(stampIn("Case 3:22-cv-00001 Document 1 Filed 09/29/22 Page 1 of 26 PageID: 1")?.date, "2022-09-29");
  assert.equal(stampIn("Case 3:22-cv-00001 Document 1-1 Filed 09/29/22 Page 1 of 26 PageID: 1"), undefined);
  const m = await mapClaims(paras("COUNT I\n(FMLA INTERFERENCE)\n1. Defendant denied plaintiff FMLA leave and interfered with it."), { filed: "2026-05-06", filedFrom: "New Jersey e-filing stamp" });
  assert.ok(m.timeline.some((f) => f.code === "FILED_ASSUMED" && /2026-05-06/.test(f.message)));
  assert.ok(m.timeline.some((f) => f.code === "LOOKBACK" && /FMLA.*2024-05-06/.test(f.message)));
});

test("a draft the lawyer has edited is kept when the suite writes the same file again; an untouched one is replaced", async () => {
  const dir = await tmp(), file = join(dir, "Answer (draft shell).docx");
  process.env.LS_WRITTEN = join(dir, "ledger", "written.json");
  assert.equal(await writeKeeping(file, Buffer.from("one")), undefined);
  assert.equal(await writeKeeping(file, Buffer.from("two")), undefined);
  await writeFile(file, "two, with the lawyer's edits");
  const kept = await writeKeeping(file, Buffer.from("three"));
  assert.match(kept!, /^Answer \(draft shell\) \(your version, kept .+\)\.docx$/);
  assert.equal(await readFile(join(dir, kept!), "utf8"), "two, with the lawyer's edits");
  assert.equal(await readFile(file, "utf8"), "three");
  assert.ok(!(await readFile(process.env.LS_WRITTEN, "utf8")).includes("Answer")); // fingerprints only
  delete process.env.LS_WRITTEN;
});

test("a scanned page that cannot be read is reported, not passed off as an empty exhibit", async () => {
  const dir = await tmp(), pdf = await PDFDocument.create();
  pdf.addPage([612, 792]);
  await writeFile(join(dir, "Ex. A - Scan.pdf"), await pdf.save());
  process.env.LS_NO_OCR = "1";
  try { const [d] = await indexMatter(dir); assert.deepEqual(d.unread?.pages, [1]); } finally { delete process.env.LS_NO_OCR; }
});

const FILES = (extra: boolean): Record<BulkFile, string> => ({
  courts: 'id,citation_string\n"nj","N.J."\n', dockets: 'id,court_id\n"1","nj"\n',
  "opinion-clusters": `id,case_name,date_filed,docket_id\n"1","Old v. Rule","2000-01-01","1"\n${extra ? '"2","New v. Rule","2026-11-01","1"\n' : ""}`,
  citations: 'id,volume,reporter,page,cluster_id\n"1","1","N.J.","1","1"\n',
  opinions: `id,plain_text,cluster_id\n"1","The old rule stands.","1"\n${extra ? '"2","We overrule Old v. Rule, 1 N.J. 1.","2"\n' : ""}`,
  "citation-map": `id,cited_opinion_id,citing_opinion_id\n${extra ? '"1","1","2"\n' : ""}`,
});
test("rebuilding the library from newer files brings in the newer decisions; the old one serves until then", async () => {
  const dir = await tmp();
  const from = (f: Record<BulkFile, string>, fail?: BulkFile) => (name: BulkFile) => (async function* () { if (name === fail) throw new Error("dropped"); yield Buffer.from(f[name]); })();
  await buildLibrary({ dir, snapshot: "2026-09-30", courts: ["nj"], open: from(FILES(false)) });
  // The download drops partway: the September library is untouched and still says September.
  await assert.rejects(buildLibrary({ dir, snapshot: "2026-12-31", courts: ["nj"], open: from(FILES(true), "opinions") }), /dropped/);
  assert.equal((await libraryMeta(dir))!.snapshot, "2026-09-30");
  assert.equal((await (await librarySource(dir)).lookup(1, "N.J.", 1)).length, 1);
  // Resuming keeps to the files it started with even if newer ones have appeared.
  assert.equal(await snapshotToBuild(dir, async () => "2027-03-31"), "2026-12-31");
  await buildLibrary({ dir, snapshot: "2026-12-31", courts: ["nj"], open: from(FILES(true)) });
  const lib = await librarySource(dir);
  assert.equal(lib.meta.snapshot, "2026-12-31");
  const e = await checkAuthority({ kind: "case", key: "1 N.J. 1", display: "", name: "Old v. Rule", volume: 1, reporter: "N.J.", page: 1, refs: [], pinpoints: [] }, lib);
  assert.equal(e.status, "negative");
  assert.ok(!(await readdir(dir)).includes("next"));
  assert.equal(await snapshotToBuild(dir, async () => "2027-03-31"), "2027-03-31");
});
