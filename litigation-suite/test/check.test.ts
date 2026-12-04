import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, test } from "node:test";
import { checkDocument, checkResponse } from "../src/check.ts";
import { findRecordCites, findUnpublished } from "../src/cites.ts";
import { readDocx, withNumbers } from "../src/docx.ts";
import { indexMatter, parseTranscriptPage } from "../src/record.ts";
import { draftResponse } from "../src/respond.ts";
import type { Finding, Para, RecordDoc } from "../src/types.ts";
import { makeSample } from "../scripts/make-sample.ts";

let dir: string, record: RecordDoc[], sumf: Para[], findings: Finding[];
const codes = (num: string) => findings.filter((f) => f.num === num && f.code !== "PASSAGE").map((f) => f.code);

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "matter-"));
  await makeSample(dir);
  record = await indexMatter(dir);
  sumf = await readDocx(join(dir, "Plaintiff SUMF.docx"));
  findings = checkDocument(sumf, record, { forum: "nj-state", mode: "sumf" });
});

test("indexes exhibits and reads printed transcript page numbers from a PDF", () => {
  assert.deepEqual(record.map((d) => [d.label, d.kind]), [["A", "transcript"], ["B", "document"], ["C", "document"]]);
  assert.deepEqual(record[0].pages.map((p) => p.n), [44, 45]);
  assert.equal(record[0].pages[1].lines![10], "A. A fractured left wrist.");
});

test("counts Word's automatic paragraph numbers, which are not in the text", () => {
  assert.deepEqual(sumf.filter((p) => p.num).map((p) => p.num), ["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
});

test("parses the cite forms litigators use", () => {
  const c = findRecordCites("See Ex. A at 44:1-4, 45:9-10; Exhibit C at 2; Okafor Cert. ¶ 4; Rivera Dep. 44:24-45:2; Ex. B.", record);
  assert.deepEqual(c.map((x) => x.loc), [
    { kind: "pageline", p1: 44, l1: 1, p2: 44, l2: 4 }, { kind: "pageline", p1: 45, l1: 9, p2: 45, l2: 10 },
    { kind: "page", p1: 2, p2: 2 }, { kind: "para", n1: 4, n2: 4 }, { kind: "pageline", p1: 44, l1: 24, p2: 45, l2: 2 }, { kind: "whole" },
  ]);
  assert.equal(c[3].alias, "Okafor Cert");
});

test("a sound paragraph produces no complaint and returns the record text", () => {
  assert.deepEqual(codes("1"), []);
  assert.deepEqual(codes("7"), []);
  assert.match(findings.find((f) => f.num === "7" && f.code === "PASSAGE")!.passage!, /April 24, 2023/);
});

test("catches each planted defect", () => {
  assert.deepEqual(codes("2"), ["FIGURE_NOT_IN_PASSAGE"]);   // wrong date
  assert.deepEqual(codes("3"), ["NO_RECORD_CITE"]);          // no cite
  assert.deepEqual(codes("6"), ["UNKNOWN_EXHIBIT"]);         // exhibit not in record
  assert.deepEqual(codes("8"), ["CITE_NOT_FOUND"]);          // page outside transcript
  assert.deepEqual(codes("9"), ["WEAK_SUPPORT"]);            // passage is about something else
});

test("known limit: a cite whose passage says the opposite passes the deterministic screen", () => {
  assert.deepEqual(codes("4"), []); // needs the AI comparison layer
});

test("flags unpublished opinions under R. 1:36-3 in state court", () => {
  assert.deepEqual(findUnpublished("Doe v. Roe, 2021 WL 123456 (D.N.J. Jan. 5, 2021); 2020 N.J. Super. Unpub. LEXIS 99; No. A-1234-21"), ["2021 WL 123456", "2020 N.J. Super. Unpub. LEXIS 99", "No. A-1234-21"]);
  assert.ok(findings.some((f) => f.code === "UNPUBLISHED" && f.severity === "warn"));
  assert.equal(findUnpublished("Brill v. Guardian Life Ins. Co. of Am., 142 N.J. 520 (1995)").length, 0);
});

test("transcript parser tells a printed page number from a blank numbered line", () => {
  const p = parseTranscriptPage(["12", "1  Q. Name?", "2  A. Sam.", "3", "4  Q. Age?"]);
  assert.equal(p.printed, 12);
  assert.deepEqual(Object.keys(p.lines), ["1", "2", "3", "4"]);
});

test("responding statement: unanswered facts and uncited disputes are errors", () => {
  const response = withNumbers([
    { text: "1. Admitted." }, { text: "2. Disputed. The incident occurred on March 3, 2023. Ex. C at 1." }, { text: "3. Denied." }, { text: "4. Plaintiff objects." },
  ]);
  const f = checkResponse(sumf, response, record, "nj-state");
  const by = (num: string) => f.filter((x) => x.num === num).map((x) => x.code);
  assert.deepEqual(by("1"), []);
  assert.deepEqual(by("2"), []);
  assert.deepEqual(by("3"), ["DISPUTE_WITHOUT_CITE"]);
  assert.deepEqual(by("4"), ["UNCLEAR_RESPONSE"]);
  assert.deepEqual(by("5"), ["UNANSWERED"]);
});

test("drafts a responding statement shell that Word can open, one response per fact", async () => {
  const out = join(dir, "response.docx");
  await writeFile(out, await draftResponse(sumf, record, "dnj"));
  const text = (await readDocx(out)).map((p) => p.text);
  assert.match(text[0], /L\. CIV\. R\. 56\.1/);
  assert.equal(text.filter((t) => t.startsWith("RESPONSE:")).length, 9);
  assert.ok(text.some((t) => t.includes("No. I wore a cast for six weeks")));
});

test("real-record cite forms: parenthetical before the pinpoint, Id., and plural exhibits", async () => {
  const { findRecordCites } = await import("../src/cites.ts");
  const a = findRecordCites("TECS is CBP’s main database. Exh. 13 (CBP 30(b)(6) depo.) at 46:9– 11. It shares records. Id. at 47:5 – 15. See also id. at 104:11 – 14, 106:8 – 16.");
  assert.deepEqual(a.map((c) => [c.label, c.loc.kind === "pageline" && `${c.loc.p1}:${c.loc.l1}-${c.loc.p2}:${c.loc.l2}`]), [["13", "46:9-46:11"], ["13", "47:5-47:15"], ["13", "104:11-104:14"], ["13", "106:8-106:16"]]);
  const carried = findRecordCites("She arrived at JFK. Id. at ¶ 19.", [], a[0]);
  assert.equal(carried[0].label, "13");
  assert.equal(findRecordCites("Id. at 5:1.").length, 0);
  const two = findRecordCites("Officers searched the phone. Exhs. 15 & 16 (Answer and Complaint) at ¶ 74.");
  assert.deepEqual(two.map((c) => c.label), ["15", "16"]);
  assert.deepEqual(findRecordCites("Exhibit A and I went home.").map((c) => c.label), ["A"]);
});
