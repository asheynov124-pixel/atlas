import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, test } from "node:test";
import JSZip from "jszip";
import { makeSample } from "../scripts/make-sample.ts";
import type { AuthoritySource, Opinion } from "../src/citator.ts";
import { digestDeposition, draftOutline, findImpeachment, indexTranscript, searchTranscript } from "../src/depo.ts";
import { checkPrivilegeLog, checkResponses, computeDeadline, deadlinesFor, deficiencyLetter, parseCsv } from "../src/discovery.ts";
import { claimById, CLAIMS } from "../src/elements.ts";
import { fakeProvider } from "../src/model.ts";
import { addHighlights, batesIndex, batesStamp, loadPdf, locate, readMarks, setBookmarks, textBoxes } from "../src/pdfwork.ts";
import { indexMatter } from "../src/record.ts";
import { memoText, researchMemo, type SearchableSource } from "../src/research.ts";
import { buildSumf, sumfDocx } from "../src/sumf.ts";
import { chronology, chronologyDocx, exhibitListDocx, proofChart } from "../src/trial.ts";
import type { RecordDoc } from "../src/types.ts";

let dir: string, record: RecordDoc[], depo: RecordDoc;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ls-wf-"));
  await makeSample(dir);
  record = await indexMatter(dir);
  depo = record.find((d) => d.kind === "transcript")!;
});
const docText = async (buf: Buffer) => (await (await JSZip.loadAsync(buf)).file("word/document.xml")!.async("string")).replace(/<[^>]+>/g, " ").replace(/&apos;/g, "'");

test("Bates stamping numbers pages consecutively across files and the stamp is readable text", async () => {
  const a = await loadPdf(join(dir, "Ex. A - Rivera Dep.pdf")), c = await loadPdf(join(dir, "Ex. C - Incident Report.pdf"));
  const { results, next } = await batesStamp([{ name: "Rivera Dep.pdf", data: a }, { name: "Incident Report.pdf", data: c }], { prefix: "TWP", start: 101, legend: "CONFIDENTIAL" });
  assert.equal(results[0].first, "TWP000101");
  assert.equal(results[1].first, `TWP${String(101 + results[0].pages).padStart(6, "0")}`);
  assert.equal(next, 101 + results[0].pages + results[1].pages);
  const boxes = await textBoxes(results[1].pdf);
  assert.ok(boxes.some((b) => b.text === results[1].first));
  assert.ok(boxes.some((b) => b.text === "CONFIDENTIAL"));
  assert.match(batesIndex(results), /TWP000101-TWP\d{6},"Rivera Dep.pdf",2/);
});

test("highlights and bookmarks are written as standard PDF annotations and outlines", async () => {
  const data = await loadPdf(join(dir, "Ex. A - Rivera Dep.pdf"));
  const boxes = await textBoxes(data);
  const line = depo.pages[0].lines![5];
  const rects = locate(boxes, 1, line);
  assert.equal(rects.length, 1);
  let out = await addHighlights(data, [{ page: 1, rects, note: "Admits no report before the fall" }]);
  out = await setBookmarks(out, [{ title: "Notice", page: 1 }, { title: "Injuries", page: 2 }]);
  const marks = await readMarks(out);
  assert.deepEqual(marks.highlights, [{ page: 1, note: "Admits no report before the fall" }]);
  assert.deepEqual(marks.bookmarks, ["Notice", "Injuries"]);
  assert.equal(locate(boxes, 1, "words that are nowhere on this page").length, 0);
});

test("deadlines skip the day of service and roll off weekends and holidays", () => {
  assert.equal(computeDeadline("2026-12-04", 30), "2027-01-04");          // Jan 3 is a Sunday
  assert.equal(computeDeadline("2026-11-25", 30, { holidays: ["2026-12-25"] }), "2026-12-28"); // Christmas Friday, then the weekend
  assert.equal(computeDeadline("2027-01-22", 28, { before: true, holidays: ["2026-12-25"] }), "2026-12-24"); // counting back: Dec 25 is closed
  assert.equal(deadlinesFor("nj-state", "2026-12-04", ["msj-reply"])[0].due, "2026-11-30"); // 4 court days back from a Friday, under R. 1:3-1
  const d = deadlinesFor("nj-state", "2026-12-04", ["rogs", "rfp"]);
  assert.deepEqual(d.map((x) => [x.id, x.due]), [["rogs", "2027-02-02"], ["rfp", "2027-01-08"]]);
});

test("privilege log screen: vague descriptions, missing lawyer, third-party recipients", () => {
  const rows = parseCsv(`Bates,Date,Author,Recipients,Privilege,Description
TWP001,2024-03-01,j.okafor@eastfield.example,counsel@lawfirm.example,Attorney-Client,"E-mail to counsel requesting legal advice on the notice of claim, with draft response"
TWP002,2024-03-02,j.okafor@eastfield.example,m.lee@eastfield.example,Attorney-Client,Legal advice
TWP003,,j.okafor@eastfield.example,"counsel@lawfirm.example; vendor@paving.example",Work Product,"Memo analysing road repair history, prepared at counsel's request"
TWP004,2024-03-05,counsel@lawfirm.example,j.okafor@eastfield.example,,Letter`);
  const f = checkPrivilegeLog(rows, { attorneys: ["counsel@lawfirm.example"], insideDomains: ["eastfield.example", "lawfirm.example"] });
  const codes = (n: string) => f.filter((x) => x.num === n).map((x) => x.code).sort();
  assert.deepEqual(codes("TWP001"), []);
  assert.deepEqual(codes("TWP002"), ["NO_LAWYER", "VAGUE_DESCRIPTION"]);
  assert.deepEqual(codes("TWP003"), ["NO_DATE", "THIRD_PARTY", "WP_NO_LITIGATION"]);
  assert.deepEqual(codes("TWP004"), ["NO_BASIS", "VAGUE_DESCRIPTION"]);
});

test("discovery response screen finds boilerplate and unstated withholding, and drafts the letter", async () => {
  const paras = [
    "GENERAL OBJECTIONS",
    "Plaintiff objects to each request to the extent it is overly broad.",
    "REQUEST NO. 1: All photographs of the scene.",
    "RESPONSE TO REQUEST NO. 1: Plaintiff objects to this request as overly broad, unduly burdensome and vague. Subject to and without waiving these objections, Plaintiff will produce responsive documents.",
    "REQUEST NO. 2: All medical records for treatment after June 3, 2024.",
    "RESPONSE TO REQUEST NO. 2: See documents produced herewith at RIV000001-RIV000212. No documents are being withheld.",
    "REQUEST NO. 3: All communications with the Township.",
    "RESPONSE TO REQUEST NO. 3: Plaintiff objects on the basis of attorney-client privilege.",
  ].map((text, index) => ({ index, text }));
  const f = checkResponses(paras, "dnj", "rfp");
  const codes = (n: string) => f.filter((x) => x.num === n).map((x) => x.code).sort();
  assert.ok(f.some((x) => x.code === "GENERAL_OBJECTIONS"));
  assert.deepEqual(codes("1"), ["BOILERPLATE", "NO_PRODUCTION_DATE", "WITHHOLDING_UNSTATED"]);
  assert.deepEqual(codes("2"), []);
  assert.deepEqual(codes("3"), ["NO_PRIVILEGE_LOG"]);
  const letter = await docText(await deficiencyLetter(f, "dnj", "rfp"));
  assert.match(letter, /Request No\. 1/);
  assert.match(letter, /34\(b\)\(2\)\(C\)/);
  assert.doesNotMatch(letter, /Request No\. 2/);
});

test("transcript index and search work without a model", () => {
  const hits = searchTranscript(depo, "raised slab");
  assert.ok(hits.length >= 1);
  assert.ok(hits.every((h) => h.page >= 44 && h.line >= 1));
  assert.ok(Array.isArray(indexTranscript(depo).objections));
});

test("deposition digest keeps verified quotations and drops topics that point at lines that do not exist", async () => {
  const first = depo.pages[0], l = Object.keys(first.lines!).map(Number);
  const real = first.lines![l[1]];
  const model = fakeProvider(() => ({ topics: [
    { title: "Notice", startPage: first.n, startLine: l[0], endPage: first.n, endLine: l[3], summary: "s", quote: real, helps: "us" },
    { title: "Invented quote", startPage: first.n, startLine: l[0], endPage: first.n, endLine: l[3], summary: "s", quote: "I admit everything, said the witness.", helps: "us" },
    { title: "Ghost", startPage: 900, startLine: 1, endPage: 900, endLine: 5, summary: "s", quote: "", helps: "neutral" },
  ] }));
  const d = await digestDeposition(depo, model, "the defendant Township");
  assert.equal(d.length, 2);
  assert.equal(d[0].quote, real);
  assert.equal(d[1].quote, undefined);
  assert.match(d[0].cite, new RegExp(`^Rivera Dep ${first.n}:${l[0]}-${l[3]}$`));
});

test("impeachment finder returns only conflicts whose two quotations are both in the record", async () => {
  const report = record.find((d) => d.label === "C")!;
  const depoWords = depo.pages[0].lines![Object.keys(depo.pages[0].lines!).map(Number)[1]];
  const reportWords = report.pages[0].text.split(/\n/).find((x) => x.trim().split(/\s+/).length > 4)!.trim();
  const model = fakeProvider(() => ({ conflicts: [
    { page: depo.pages[0].n, line: 2, testimony: depoWords, exhibit: "C", otherPage: 1, other: reportWords, why: "Dates differ." },
    { page: depo.pages[0].n, line: 2, testimony: depoWords, exhibit: "C", otherPage: 1, other: "The report says the road was perfect.", why: "Invented." },
    { page: depo.pages[0].n, line: 2, testimony: depoWords, exhibit: "Z", otherPage: 1, other: reportWords, why: "No such exhibit." },
  ] }));
  const c = await findImpeachment(depo, record, model);
  assert.equal(c.length, 1);
  assert.equal(c[0].other.cite, "Ex. C at 1");
});

test("outline drafter drops exhibits that are not in the record", async () => {
  const model = fakeProvider(() => ({ sections: [{ topic: "Notice", goal: "No prior complaints", questions: ["You never called the Township before June 3?"], exhibits: ["Ex. C", "Ex. Q"] }] }));
  const o = await draftOutline("Maria Rivera", "plaintiff", ["notice"], record, model);
  assert.deepEqual(o[0].exhibits, ["Ex. C"]);
});

test("statement-of-facts builder accepts only facts whose cite and quotation check out, and reports gaps", async () => {
  const claim = claimById("tca-dangerous-condition")!;
  const p = depo.pages[0], l = Object.keys(p.lines!).map(Number);
  const model = fakeProvider(() => ({ facts: [
    { element: "dc-notice", fact: "Plaintiff testified about the pothole", cite: `Ex. A at ${p.n}:${l[0]}-${l[3]}`, quote: p.lines![l[1]] },
    { element: "dc-palpable", fact: "The Township ignored ten complaints", cite: `Ex. A at ${p.n}:${l[0]}-${l[3]}`, quote: "We ignored ten complaints." },
    { element: "dc-cause", fact: "Something on a page that is not there", cite: "Ex. A at 300:1-4", quote: "x" },
  ] }));
  const draft = await buildSumf(record, claim, "The Township had no notice.", model);
  assert.equal(draft.facts.length, 1);
  assert.deepEqual(draft.rejected.map((r) => r.reason.includes("quoted words") || r.reason.includes("page 300")), [true, true]);
  assert.ok(draft.gaps.length >= 6);
  const text = await docText(await sumfDocx(draft, claim, "nj-state"));
  assert.match(text, /R\. 4:46-2\(a\)/);
  assert.match(text, /1\. Plaintiff testified about the pothole\. Ex\. A at 44:/);
  assert.match(text, /No record support found for/);
});

test("chronology reads dated statements off the record with their cites", async () => {
  const ev = chronology(record);
  assert.ok(ev.length >= 2);
  assert.deepEqual([...ev].sort((a, b) => a.date.localeCompare(b.date)).map((e) => e.date), ev.map((e) => e.date));
  assert.ok(ev.every((e) => /^Ex\. [A-Z] at \d+/.test(e.cite) && /^\d{4}-\d{2}-\d{2}$/.test(e.date)));
  assert.match(await docText(await chronologyDocx(ev)), /CHRONOLOGY/);
  assert.match(await docText(await exhibitListDocx(record, "Defendant")), /DEFENDANT'S EXHIBIT LIST/);
});

test("proof chart drops evidence cited to exhibits that do not exist", async () => {
  const claim = claimById("tca-dangerous-condition")!;
  const model = fakeProvider(() => ({ rows: [{ element: "dc-notice", evidence: [{ cite: "Ex. A at 44:1-4", what: "No prior report", witness: "Rivera" }, { cite: "Ex. Q at 3", what: "Phantom memo", witness: "Nobody" }], assessment: "strong", note: "" }] }));
  const rows = await proofChart(claim, record, "the defendant", model);
  assert.equal(rows[0].evidence.length, 1);
});

test("research memo cites only opinions it was given, verifies quotations, and puts adverse authority first", async () => {
  const mk = (id: string, name: string, cite: string, text: string): Opinion => ({ id, name, cite, court: "N.J.", year: 2012, text });
  const ops = [
    mk("10", "Pell v. County of Marsh", "210 N.J. 50", "A public entity is not palpably unreasonable merely because it failed to repair every depression in a roadway. Later text."),
    mk("11", "Quist v. Borough of Dale", "215 N.J. 300", "Constructive notice may be inferred where the defect existed for so long that the entity should have discovered it."),
  ];
  const source: SearchableSource = { name: "fixture", async search() { return ops; }, async lookup(v, r, p) { return ops.filter((o) => o.cite === `${v} ${r} ${p}`); }, async citing() { return []; } } satisfies AuthoritySource & { search: SearchableSource["search"] };
  const model = fakeProvider((req) => req.system.includes("research memos") ? {
    shortAnswer: "Probably not liable.",
    points: [
      { proposition: "Failure to fix every depression is not palpably unreasonable.", caseId: "10", quote: "not palpably unreasonable merely because it failed to repair every depression", adverse: false },
      { proposition: "Long-standing defects support constructive notice.", caseId: "11", quote: "Constructive notice may be inferred where the defect existed for so long", adverse: true },
      { proposition: "A case from memory.", caseId: "99", quote: "anything", adverse: false },
      { proposition: "A misquotation.", caseId: "10", quote: "entities are always immune", adverse: false },
    ],
    openQuestions: ["How long did this pothole exist?"],
  } : { items: [] });
  const memo = await researchMemo("Is a township liable for an unreported pothole?", "No liability", source, model);
  assert.equal(memo.supporting.length, 1);
  assert.equal(memo.adverse.length, 1);
  assert.equal(memo.dropped, 2);
  const text = memoText(memo);
  assert.ok(text.indexOf("AUTHORITY AGAINST US") < text.indexOf("AUTHORITY FOR US"));
  assert.match(text, /2 proposed point\(s\) were dropped/);
});

test("every element map entry names its authority, and unverified ones say so", () => {
  for (const c of CLAIMS) for (const e of [...c.elements, ...c.defenses]) { assert.ok(e.authority.length > 5, e.id); if (!e.checked) assert.match(e.authority, /^from memory/); }
});
