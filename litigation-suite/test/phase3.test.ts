import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, test } from "node:test";
import JSZip from "jszip";
import { makeSample } from "../scripts/make-sample.ts";
import { checkBrief, draftArgument, shapeOf } from "../src/brief.ts";
import { claimById } from "../src/elements.ts";
import { checkPremises, expertDepoTopics, expertMotionOutline, screenExpertReport } from "../src/experts.ts";
import { graph } from "../src/graph.ts";
import { chargeDocx, limineDocx, spotLimineIssues } from "../src/limine.ts";
import { fakeProvider } from "../src/model.ts";
import { indexMatter } from "../src/record.ts";
import { compareVersions, mapStatute, parseStatute, readStatute } from "../src/statute.ts";
import { assessCase, assessmentText, ladTimeline, tcaTimeline } from "../src/strategy.ts";
import type { RecordDoc } from "../src/types.ts";

let record: RecordDoc[];
before(async () => { const dir = await mkdtemp(join(tmpdir(), "ls-p3-")); await makeSample(dir); record = await indexMatter(dir); });
const docText = async (buf: Buffer) => (await (await JSZip.loadAsync(buf)).file("word/document.xml")!.async("string")).replace(/<[^>]+>/g, " ").replace(/&apos;/g, "'");
const codes = (f: { code: string }[]) => f.map((x) => x.code).sort();

test("Tort Claims Act timeline: late notice, late motion, premature and time-barred suits", () => {
  assert.ok(codes(tcaTimeline({ accrual: "2023-03-03", noticeServed: "2023-05-30", suitFiled: "2024-01-15" })).includes("TCA_NOTICE_TIMELY"));
  assert.ok(codes(tcaTimeline({ accrual: "2023-03-03", noticeServed: "2023-07-14" })).includes("TCA_LATE_NOTICE"));
  assert.ok(codes(tcaTimeline({ accrual: "2023-03-03", noticeServed: "2023-07-14", lateNoticeMotion: "2023-09-01" })).includes("TCA_LATE_WITH_MOTION"));
  assert.ok(codes(tcaTimeline({ accrual: "2023-03-03", noticeServed: "2024-04-01", lateNoticeMotion: "2024-04-01" })).includes("TCA_LATE_MOTION"));
  assert.ok(codes(tcaTimeline({ accrual: "2023-03-03", noticeServed: "2023-05-30", suitFiled: "2023-08-01" })).includes("TCA_PREMATURE"));
  assert.ok(codes(tcaTimeline({ accrual: "2023-03-03", noticeServed: "2023-05-30", suitFiled: "2025-03-10" })).includes("TCA_TWO_YEARS"));
  assert.match(tcaTimeline({ accrual: "2023-03-03" })[0].message, /90th day 2023-06-01/);
  assert.equal(ladTimeline("2022-06-01", "2024-06-03")[0].code, "LAD_TIME_BARRED");
  assert.equal(ladTimeline("2022-06-01", "2024-05-31")[0].code, "LAD_TIMELY");
});

test("case assessment keeps only elements on the claim's map", async () => {
  const claim = claimById("tca-dangerous-condition")!;
  const model = fakeProvider(() => ({ ourTheory: "o", theirTheory: "t", elements: [{ element: "dc-notice", ourPosition: "winning", why: "w", needed: "nothing" }, { element: "made-up", ourPosition: "losing", why: "", needed: "" }], motions: [{ motion: "Summary judgment", basis: "No notice", odds: "strong", when: "after discovery" }], risks: ["r"], nextSteps: ["s"] }));
  const a = await assessCase(claim, [{ element: "dc-notice", evidence: [], assessment: "strong", note: "" }], "the Township", "discovery closed", model);
  assert.equal(a.elements.length, 1);
  assert.match(assessmentText(a, claim), /THEIR THEORY[\s\S]*\[WINNING\]/);
});

const REPORT = [
  { n: 1, text: "I was retained by plaintiff's counsel. I have reviewed the complaint and photographs. In my opinion, the sidewalk was dangerous. The Township should have known." },
  { n: 2, text: "I measured the height differential at 1.75 inches on April 24, 2023. In my opinion, the slab violated the standard of care because ASTM F1637 calls for changes in level over one-quarter inch to be ramped. The plaintiff reported the defect to the Township twice in 2022." },
];

test("expert report screen: bare opinions and missing federal report contents", () => {
  const nj = screenExpertReport(REPORT, "nj-state");
  const bare = nj.filter((f) => f.code === "BARE_OPINION");
  assert.equal(bare.length, 1);
  assert.equal(bare[0].para, 1);
  assert.ok(!nj.some((f) => f.code === "NO_STANDARD" || f.code === "NO_METHOD"));
  assert.ok(nj.some((f) => f.code === "NO_CERTAINTY"));
  const fed = codes(screenExpertReport(REPORT, "dnj"));
  for (const c of ["NO_QUALIFICATIONS", "NO_PRIOR_TESTIMONY", "NO_COMPENSATION"]) assert.ok(fed.includes(c), c);
  assert.deepEqual(codes(screenExpertReport([{ n: 1, text: "The slab was bad. It is my opinion that the Township was negligent." }], "nj-state")).filter((c) => c.startsWith("NO_")), ["NO_CERTAINTY", "NO_MATERIALS", "NO_METHOD", "NO_STANDARD"]);
});

test("expert premises are tested against the record and feed the deposition topics", async () => {
  const report: RecordDoc = { label: "D", title: "Expert Report", aliases: ["Expert Report"], file: "", kind: "document", pages: REPORT };
  const model = fakeProvider(() => ({ premises: [
    { reportPage: 2, assumed: "The plaintiff reported the defect to the Township twice in 2022.", status: "contradicted", exhibit: "A", page: 44, record: "No, I did not.", why: "Plaintiff testified she never reported it." },
    { reportPage: 2, assumed: "I measured the height differential at 1.75 inches", status: "not in record", exhibit: "", page: 0, record: "", why: "No measurement in the record." },
    { reportPage: 1, assumed: "The expert admitted guessing.", status: "contradicted", exhibit: "A", page: 44, record: "No, I did not.", why: "Invented premise." },
    { reportPage: 2, assumed: "The plaintiff reported the defect to the Township twice in 2022.", status: "supported", exhibit: "A", page: 44, record: "I called them every week.", why: "Invented record quote." },
  ] }));
  const p = await checkPremises(report, [...record, report], model);
  assert.equal(p.length, 2);
  assert.equal(p[0].recordCite, "Ex. A at 44");
  const topics = expertDepoTopics(screenExpertReport(REPORT, "nj-state"), p);
  assert.ok(topics.some((t) => t.includes("contradicted by the record") && t.includes("Ex. A at 44")));
  assert.ok(topics.some((t) => t.includes("no source in the record")));
  assert.ok(topics.some((t) => t.startsWith("Basis for the opinion on page 1")));
});

const BRIEF = [
  "PRELIMINARY STATEMENT", "Plaintiff tripped on a sidewalk slab she had seen for weeks and never reported.",
  "STATEMENT OF FACTS", "Plaintiff walked the route almost every day for two years and noticed the raised slab weeks before she fell. Ex. A at 44:8-12.", "The Township had received no complaint about the sidewalk and its last inspection found no defect, as its records show plainly.",
  "LEGAL ARGUMENT", "POINT I: NOTICE", "The Township had no notice. Everyone agrees about that and nothing more need be said on the subject at all.",
  "POINT II: THE TOWNSHIP IS ENTITLED TO SUMMARY JUDGMENT BECAUSE ITS CONDUCT WAS NOT PALPABLY UNREASONABLE", "A public entity is liable only on the statutory terms. N.J.S.A. 59:4-2.",
  "CONCLUSION", "For these reasons the Court should think about it.",
].map((text, index) => ({ index, text }));

test("brief screen: uncited fact, point without authority, label heading, conclusion without relief, length", () => {
  const s = shapeOf(BRIEF);
  assert.deepEqual(Object.keys(s.sections).sort(), ["argument", "conclusion", "facts", "prelim"]);
  assert.equal(s.headings.length, 2);
  const f = checkBrief(BRIEF, record, "nj-state", { pages: 44 });
  assert.deepEqual(codes(f), ["FACT_WITHOUT_CITE", "NO_RELIEF", "OVER_LENGTH", "POINT_WITHOUT_AUTHORITY", "WEAK_HEADING"]);
  assert.equal(f.find((x) => x.code === "FACT_WITHOUT_CITE")!.para, 4);
  assert.ok(codes(checkBrief(BRIEF.slice(5), record, "dnj", { reply: true })).includes("NO_SECTION"));
});

test("argument drafter strikes paragraphs that cite outside the verified materials", async () => {
  const facts = [{ element: "dc-notice", fact: "Plaintiff did not report the slab.", cite: "Ex. A at 44:13-14", quote: "No, I did not." }];
  const auth = [{ proposition: "Liability needs notice.", authority: "Pell v. County of Marsh, 210 N.J. 50 (N.J. 2012)", quote: "not palpably unreasonable merely because it failed to repair every depression", adverse: false }];
  const model = fakeProvider(() => ({ heading: "THE TOWNSHIP HAD NO NOTICE", paragraphs: [
    "Plaintiff never reported the slab. Ex. A at 44:13-14. An entity is \"not palpably unreasonable merely because it failed to repair every depression.\" Pell v. County of Marsh, 210 N.J. 50 (2012).",
    "The rule is settled. See Imaginary v. Township, 999 N.J. 1 (2020).",
    "The inspection log proves it. Ex. Q at 3.",
    "As Pell held, \"townships are never liable for sidewalks.\" Pell, 210 N.J. at 60.",
  ] }));
  const d = await draftArgument("No notice", facts, auth, "nj-state", model);
  assert.equal(d.paragraphs.length, 1);
  assert.equal(d.struck.length, 3);
});

test("in limine spotter finds the usual suspects with cites, and the documents open", async () => {
  const extra: RecordDoc = { label: "E", title: "Work Order", aliases: [], file: "", kind: "document", pages: [{ n: 1, text: "The slab was ground down and repaired after the incident on March 10, 2023. The claim was sent to the joint insurance fund adjuster. There were two prior falls at the library entrance." }] };
  const spots = spotLimineIssues([...record, extra]);
  const mine = spots.filter((s) => s.cite.startsWith("Ex. E"));
  assert.deepEqual([...new Set(mine.map((s) => s.issue))].sort(), ["Liability insurance", "Other acts or character", "Subsequent remedial measures"]);
  assert.ok(spots.every((s) => /^Ex\. [A-Z] at \d+/.test(s.cite)));
  assert.match(await docText(await limineDocx(mine, "Defendant")), /Subsequent remedial measures \(Rule 407\)/);
  const charge = await docText(await chargeDocx(claimById("tca-dangerous-condition")!, "Defendant"));
  assert.match(charge, /Request No\. 5/);
  assert.match(charge, /palpably unreasonable\?\s+YES/);
});

const S_OLD = `d. No damages shall be awarded against a public entity or public employee for pain and suffering resulting from any injury; provided, however, that this limitation shall not apply in cases of permanent loss of a bodily function. e. The court may reduce the award.`;
const S_NEW = `d. (1) Except as provided in this subsection, no damages shall be awarded against a public entity or public employee for pain and suffering resulting from any injury. (2) The limitation shall not apply: (a) in cases of permanent loss of a bodily function; or (b) to an action filed pursuant to N.J.S.A. 59:2-1.3. e. The court may reduce the award.`;

test("statute parser, map and version comparison", () => {
  assert.deepEqual(parseStatute(S_NEW).map((s) => s.path), ["d", "d(1)", "d(2)", "d(2)(a)", "d(2)(b)", "e"]);
  const m = mapStatute(S_NEW);
  assert.ok(m.crossRefs.includes("N.J.S.A. 59:2-1.3"));
  assert.ok(m.mandatory.some((x) => x.word === "shall not" && x.path === "d(2)"));
  assert.ok(m.exceptions.some((x) => x.path === "d(1)"));
  assert.equal(mapStatute(`As used in this act: "Dangerous condition" means a condition of property that creates a substantial risk of injury.`).definitions[0].term, "Dangerous condition");
  const diff = compareVersions(S_OLD, S_NEW);
  assert.ok(diff.some((c) => c.kind === "changed" && c.path === "d"));
  assert.ok(diff.some((c) => c.kind === "added" && c.path === "d(2)(b)"));
  assert.ok(!diff.some((c) => c.path === "e"));
});

test("statute reading drops elements whose quoted words are not in the text", async () => {
  const model = fakeProvider(() => ({ plainMeaning: "p", elements: [{ element: "Permanent loss", quote: "permanent loss of a bodily function" }, { element: "Invented", quote: "gross negligence of the entity" }], ambiguities: [{ words: "any injury", readingA: "a", readingB: "b", canons: "c" }], application: "x" }));
  const r = await readStatute("N.J.S.A. 59:9-2(d)", S_NEW, "Wrist fracture, healed.", model);
  assert.equal(r.elements.length, 1);
  assert.equal(r.dropped, 1);
});

test("SharePoint / OneDrive: lists with paging, downloads new files only, never sends the token to the download host", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ls-graph-"));
  await writeFile(join(dir, "Ex. B - Cert.txt"), "12345");
  const seen: { url: string; auth: boolean }[] = [];
  const fake = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url); seen.push({ url: u, auth: !!(init?.headers as Record<string, string> | undefined)?.Authorization });
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
    if (u.includes("/children") && !u.includes("page2")) return json({ value: [{ id: "1", name: "Ex. A - Dep.pdf", size: 3, lastModifiedDateTime: "2026-01-01T00:00:00Z", file: {}, "@microsoft.graph.downloadUrl": "https://dl.example/a" }, { id: "2", name: "Sub", folder: {} }], "@odata.nextLink": "https://graph.microsoft.com/v1.0/page2" });
    if (u.includes("page2")) return json({ value: [{ id: "3", name: "Ex. B - Cert.txt", size: 5, lastModifiedDateTime: "2020-01-01T00:00:00Z", file: {}, "@microsoft.graph.downloadUrl": "https://dl.example/b" }] });
    if (u === "https://dl.example/a") return new Response("abc");
    return new Response("", { status: 404 });
  }) as typeof fetch;
  const g = graph({ token: "t", fetchFn: fake });
  const r = await g.pull("me/drive/root:/Matters/Rivera", dir);
  assert.deepEqual(r, { downloaded: ["Ex. A - Dep.pdf"], skipped: ["Ex. B - Cert.txt"] });
  assert.equal(await readFile(join(dir, "Ex. A - Dep.pdf"), "utf8"), "abc");
  assert.match(seen[0].url, /root:\/Matters\/Rivera:\/children/);
  assert.equal(seen.find((s) => s.url.startsWith("https://dl.example"))!.auth, false);
});

test("a motion to bar is outlined from the screen: the forum's standard, then each ground with its pages", () => {
  const bare = [{ n: 3, text: "The slab was bad. It is my opinion that the Township was negligent." }];
  const nj = expertMotionOutline("Smith Report", screenExpertReport(bare, "nj-state"), "nj-state")!;
  assert.match(nj.standard.join(" "), /Townsend v\. Pierre, 221 N\.J\. 36/);
  assert.match(nj.standard.join(" "), /why and wherefore/);
  assert.ok(nj.grounds.some((g) => /No objective standard/.test(g.ground)));
  assert.ok(nj.grounds.flatMap((g) => g.points).some((t) => /^Page 3: "/.test(t)), "a flagged passage is quoted with its page");
  const fed = expertMotionOutline("Smith Report", screenExpertReport(bare, "dnj"), "dnj")!;
  assert.match(fed.standard.join(" "), /qualifications, reliability and fit.*Schneider v\. Fried, 320 F\.3d 396/);
  assert.equal(expertMotionOutline("Clean", [], "dnj"), undefined, "nothing to argue, no outline");
});

test("a drafted section says only what its sources say: invented cites and quotes are thrown out, gaps are marked", async () => {
  const { draftSection, recordFacts, vet } = await import("../src/draft.ts");
  const record = [{ label: "B", title: "Okafor Cert", aliases: ["Okafor Cert."], file: "b.txt", kind: "document", pages: [{ n: 1, text: "The Township received no complaint about the Maple Avenue sidewalk before the fall. The inspection on October 12, 2022 recorded no defect on the sidewalk.", lines: [] }] }] as never;
  const facts = recordFacts("The Township had no actual or constructive notice of the sidewalk condition", record);
  assert.ok(facts.length >= 1 && facts[0].cite === "Ex. B at 1" && /sidewalk/.test(facts[0].text));
  const A = [{ id: "A1", kind: "authority" as const, cite: "Polzo v. County of Essex, 209 N.J. 51 (2012)", text: "A public entity is deemed to have constructive notice of a dangerous condition only if the condition had existed for such a period of time and was of such an obvious nature that the public entity should have discovered it." }];
  const sources = new Map([...A, ...facts].map((x) => [x.id, x]));
  assert.match((vet({ text: "Constructive notice requires a condition that had existed long enough to be discovered", source: "A1" }, sources) as { ok: string }).ok, /discovered\. See Polzo v\. County of Essex, 209 N\.J\. 51 \(2012\)\.$/);
  assert.match((vet({ text: "The Township received no complaint before the fall.", source: facts[0].id }, sources) as { ok: string }).ok, /before the fall \(Ex\. B at 1\)\.$/);
  assert.ok("dropped" in vet({ text: "Notice is \"presumed whenever a defect exists for a week.\"", source: "A1" }, sources), "a quotation the source does not contain");
  assert.ok("dropped" in vet({ text: "See also Smith v. Jones, 123 N.J. 456, which holds the same.", source: "A1" }, sources), "a citation of the model's own");
  assert.ok("dropped" in vet({ text: "The log shows nothing.", source: "F9" }, sources), "a source that was never provided");
  assert.ok("unsupported" in vet({ text: "The Township therefore had no notice" }, sources));
  const model = { name: "stub", json: async () => ({ paragraphs: [{ sentences: [
    { text: "A public entity has constructive notice only if the condition \"had existed for such a period of time and was of such an obvious nature\" that it should have been found.", source: "A1" },
    { text: "The Township received no complaint before the fall.", source: facts[0].id },
    { text: "As held in Doe v. Roe, 1 N.J. 1, notice is never presumed.", source: "A1" },
    { text: "Plaintiff therefore cannot show notice." }] }] }) } as never;
  const d = await draftSection("THE TOWNSHIP HAD NO NOTICE", "nj-state", "the defendant Township", A, facts, model);
  assert.equal(d.paragraphs.length, 1);
  assert.match(d.paragraphs[0], /obvious nature" that it should have been found\. Polzo v\. County of Essex, 209 N\.J\. 51 \(2012\)\. The Township received no complaint before the fall \(Ex\. B at 1\)\. Plaintiff therefore cannot show notice\. \[SUPPORT NEEDED\]$/);
  assert.equal(d.dropped.length, 1); assert.equal(d.unsupported.length, 1); assert.equal(d.ai, "stub");
  const plain = await draftSection("THE TOWNSHIP HAD NO NOTICE", "nj-state", "x", A, facts);
  assert.equal(plain.ai, null); assert.match(plain.paragraphs[0], /^"A public entity is deemed.*" Polzo v\. County of Essex, 209 N\.J\. 51 \(2012\)\.$/);
});
