// Forms that real filings take and the sample matter did not: filed PDFs of briefs and discovery responses, a court's
// stamp across every page, a reporter's exhibit parenthetical, an officer's training recital. Each case below failed
// on a public filing before it was fixed. The text here is invented to the same shape; no filing is copied.
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { checkBrief } from "../src/brief.ts";
import { indexTranscript } from "../src/depo.ts";
import { checkResponses } from "../src/discovery.ts";
import { spotLimineIssues } from "../src/limine.ts";
import { readParas } from "../src/toa.ts";
import { chronology } from "../src/trial.ts";
import type { RecordDoc } from "../src/types.ts";

async function pdfOf(lines: string[]): Promise<string> {
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.TimesRoman);
  const page = pdf.addPage([612, 792]);
  lines.forEach((t, i) => page.drawText(t, { x: 72, y: 730 - i * 16, size: 11, font }));
  const file = join(await mkdtemp(join(tmpdir(), "ls-real-")), "filed.pdf");
  await writeFile(file, await pdf.save());
  return file;
}
const doc = (kind: RecordDoc["kind"], text: string, lines?: Record<number, string>): RecordDoc => ({ label: "7", title: "Doc", aliases: [], file: "x.pdf", kind, pages: [{ n: 3, text, lines }] });
const codes = (f: { code: string }[]) => f.map((x) => x.code);

test("a brief filed as a PDF: contents page ignored, bare POINT headings joined to their words, no ARGUMENT banner needed", async () => {
  const paras = await readParas(await pdfOf([
    "TABLE OF CONTENTS",
    "POINT I.................................................. 8",
    "PRELIMINARY STATEMENT OF FACTS",
    "The plaintiff fell on a sidewalk the Township had inspected the month before, as its own log shows in detail.",
    "POINT I",
    "THE TOWNSHIP HAD NO NOTICE OF THE CONDITION",
    "AND IS IMMUNE UNDER THE TORT CLAIMS ACT",
    "Notice is an element. Polzo v. County of Essex, 209 N.J. 51 (2012).",
    "CONCLUSION",
    "For these reasons the motion should be granted and the complaint dismissed with prejudice.",
  ]));
  const f = checkBrief(paras, [], "dnj");
  assert.ok(!f.some((x) => x.code === "NO_SECTION"), JSON.stringify(f));
  assert.ok(!codes(f).includes("WEAK_HEADING"), "the heading's words sit on the lines under POINT I");
  assert.ok(!codes(f).includes("POINT_WITHOUT_AUTHORITY") || !f.some((x) => /\.{5}/.test(x.message)), "contents lines are not points");
});

test("discovery responses filed as a PDF are split by request and screened", async () => {
  const paras = await readParas(await pdfOf([
    "DEFENDANT'S OBJECTIONS AND RESPONSES",
    "INTERROGATORY NO. 1",
    "Identify every inspection of the sidewalk.",
    "Defendant's Response: Defendant objects to this interrogatory as vague and overly broad.",
    "Defendant further objects to the extent it seeks information protected by the attorney-client privilege.",
    "Subject to these objections, Defendant states that it inspected the sidewalk in March.",
    "INTERROGATORY NO. 2",
    "State the name of the inspector.",
    "Defendant's Response: Dana Okafor. See her answer to Interrogatory No. 1, which",
    "Interrogatory No. 1, Exhibit C, also describes.",
  ]));
  const f = checkResponses(paras, "dnj", "rogs");
  assert.deepEqual(f.filter((x) => x.num === "1").map((x) => x.code).sort(), ["BOILERPLATE", "NO_PRIVILEGE_LOG", "WITHHOLDING_UNSTATED"]);
  assert.ok(!f.some((x) => x.num === "2" && x.code !== "VAGUE_REFERENCE"), "a wrapped mention of another interrogatory does not open a new one");
});

test("chronology: the court's filing stamp, an exhibit being marked and a request's own wording are not events", () => {
  const ev = chronology([doc("document", "Case 1:17-cv-11730-DJC Document 91-18 Filed 04/30/19 Page 2 of 13 The directive issued January 4, 2018. DOCUMENT REQUEST 18 Documents reflecting the search on January 9, 2016. (Exhibit 5, a report dated August 12, 2016, marked for identification.)")]);
  assert.deepEqual(ev.map((e) => e.date), ["2018-01-04"]);
});

test("in limine: a training recital is not criminal history or drug use; an arrest is", () => {
  const spots = spotLimineIssues([doc("document", "I attended a course at the academy on arrest, search and seizure and narcotic identification. A records check showed he was arrested in 2005 for possession of marijuana.")]);
  assert.deepEqual([...new Set(spots.map((s) => s.issue))].sort(), ["Alcohol or drug use", "Criminal history"]);
  assert.ok(spots.every((s) => /records check/.test(s.text)));
});

test("deposition index reads the reporter's exhibit parenthetical once per exhibit", () => {
  const lines = { 17: "(CBP Deposition Exhibit Number 5,", 18: "Privacy Impact Assessment,", 21: "marked for identification, as of", 22: "this date.)" };
  const ix = indexTranscript(doc("transcript", Object.values(lines).join("\n"), lines));
  assert.deepEqual(ix.exhibitsMarked.map((e) => `${e.exhibit}@${e.line}`), ["5@17"]);
});

test("deposition digest keeps a topic that spans pages an excerpted exhibit left out, and still checks its quote", async () => {
  const { digestDeposition } = await import("../src/depo.ts");
  const { fakeProvider } = await import("../src/model.ts");
  const page = (n: number, a: string): RecordDoc["pages"][number] => ({ n, text: a, lines: { 1: "Q. What happened next?", 2: a } });
  const depo: RecordDoc = { label: "7", title: "Okafor Dep", aliases: ["Okafor Dep."], file: "x.pdf", kind: "transcript", pages: [page(60, "A. I inspected the slab in March."), page(66, "A. Nobody repaired it until June.")] };
  const answer = { topics: [
    { title: "Inspection to repair", startPage: 60, startLine: 1, endPage: 66, endLine: 2, summary: "Inspected in March, repaired in June.", quote: "Nobody repaired it until June.", helps: "us" },
    { title: "Invented", startPage: 60, startLine: 1, endPage: 66, endLine: 2, summary: "x", quote: "I never saw the slab.", helps: "us" },
    { title: "Off the page", startPage: 61, startLine: 1, endPage: 62, endLine: 2, summary: "x", quote: "", helps: "neutral" },
  ] };
  const topics = await digestDeposition(depo, fakeProvider(() => answer), "the plaintiff");
  assert.deepEqual(topics.map((t) => [t.title, t.quote]), [["Inspection to repair", "Nobody repaired it until June."], ["Invented", undefined]]);
});

test("highlights land on a transcript page despite line numbers and clock times, and on a later page of the topic", async () => {
  const { locate, markTranscript, readMarks } = await import("../src/pdfwork.ts");
  const row = (page: number, y: number, n: number, t: string, clock?: string) => [{ page, text: String(n), x: 40, y, w: 10, h: 10 }, { page, text: t, x: 100, y, w: 300, h: 10 }, ...(clock ? [{ page, text: clock, x: 500, y, w: 30, h: 10 }] : [])];
  const boxes = [...row(1, 300, 23, "Searching electronic devices is no"), ...row(1, 285, 24, "different than checking a traveler's"), ...row(1, 270, 25, "belongings.", "09:26")];
  assert.equal(locate(boxes, 1, "Searching electronic devices is no different than checking a traveler's belongings.").length, 3);
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Courier);
  for (const lines of [["1  Q. Did you inspect it?"], ["1  A. I inspected the slab", "2  in March.        09:26"]]) { const pg = pdf.addPage([612, 792]); lines.forEach((t, i) => pg.drawText(t, { x: 72, y: 700 - i * 20, size: 11, font })); }
  const m = await markTranscript({ pages: [{ n: 60 }, { n: 61 }] }, [{ title: "Inspection", summary: "s", quote: "I inspected the slab in March.", helps: "us", start: { page: 60, line: 1 }, end: { page: 61 } }], await pdf.save());
  assert.equal(m.placed, 1);
  assert.equal((await readMarks(m.pdf)).highlights[0].page, 2);
});

test("expert screen: an opinion resting on experience alone is flagged; a litigant's deposition is not the expert's testimony list; a site visit is a method", async () => {
  const { screenExpertReport } = await import("../src/experts.ts");
  const f = screenExpertReport([{ n: 4, text: "I reviewed the materials listed and visited the jail in person. The plaintiff testified at deposition that he fell. It is my professional opinion based upon my specialized training, background and education that staff acted properly. I will supplement this report if asked. It is my opinion based upon the materials reviewed and my education, training and experience that the policies meet the American Correctional Association standards. My qualifications are attached. My fees are in the retainer agreement." }], "dnj");
  assert.deepEqual(f.map((x) => x.code).sort(), ["EXPERIENCE_ONLY", "NO_CERTAINTY", "NO_EXHIBITS", "NO_PRIOR_TESTIMONY"]);
  assert.match(f.find((x) => x.code === "EXPERIENCE_ONLY")!.passage!, /acted properly/);
});

test("a refusal to overrule, or a dissent describing the majority, is not an overruling", async () => {
  const { treatmentsIn } = await import("../src/citator.ts");
  const target = { volume: 198, reporter: "N.J.", page: 6, name: "State v. Pena-Flores" };
  const op = (text: string) => ({ id: "1", name: "State v. Witt", court: "N.J.", text });
  const kinds = (text: string) => treatmentsIn(op(text), target).map((t) => t.kind);
  assert.deepEqual(kinds("Let me be clear as to what the State seeks: I would not overturn Pena-Flores and Cooke."), ["cited"]);
  assert.deepEqual(kinds('The Attorney General acknowledges this court "does not have the authority to overturn" Pena-Flores.'), ["cited"]);
  assert.deepEqual(kinds('The Attorney General seeks to have "overturn[ed] the rule of law announced in State v. Pena-Flores, 198 N.J. 6 (2009)."'), ["cited"]);
  assert.deepEqual(kinds("That point requires attention in my response to the reason advanced by the majority for overturning both Pena-Flores and Cooke."), ["cited"]);
  assert.deepEqual(kinds("For the reasons expressed, the exigent-circumstances test in Cooke and Pena-Flores no longer applies."), ["negative"]);
  assert.deepEqual(kinds("We overrule Pena-Flores today."), ["negative"]);
});

test("a short wait at the case-law service is waited out; a long one is reported", async () => {
  const { cachingFetch } = await import("../src/citator.ts");
  const { mkdtemp } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "ls-wait-"));
  let calls = 0; const waits: number[] = [];
  const flaky = (async () => ++calls === 1 ? new Response("{}", { status: 429, headers: { "retry-after": "30" } }) : new Response('{"ok":true}', { status: 200 })) as typeof fetch;
  const r = await cachingFetch(dir, flaky, Date.now, async (ms) => { waits.push(ms); })("https://x/opinions/1");
  assert.equal(r.status, 200); assert.deepEqual(waits, [31000]);
  const daily = (async () => new Response("{}", { status: 429, headers: { "retry-after": "40000" } })) as typeof fetch;
  const d = await cachingFetch(dir, daily, Date.now, async () => { throw new Error("should not wait"); })("https://x/opinions/2");
  assert.equal(d.status, 429);
});

test("the official reporter is preferred to the regional one", async () => {
  const { officialCite } = await import("../src/citator.ts");
  assert.equal(officialCite(["960 A.2d 375", "196 N.J. 569"]), "196 N.J. 569");
  assert.equal(officialCite(["2015 WL 1", "100 A.3d 5"]), "100 A.3d 5");
  assert.equal(officialCite(undefined), undefined);
});

test("a county or city party does not lend its name to the case", async () => {
  const { shortNames } = await import("../src/citator.ts");
  assert.deepEqual(shortNames("Polzo v. County of Essex"), ["Polzo"]);
  assert.deepEqual(shortNames("Velez v. City of Jersey City"), ["Velez"]);
  assert.deepEqual(shortNames("State v. Pena-Flores"), ["Pena-Flores"]);
});

test("citator: 'no case has abrogated' and 'much less distinguish' are not treatment", async () => {
  const { treatmentsIn } = await import("../src/citator.ts");
  const target = { volume: 142, reporter: "N.J.", page: 520, name: "Brill v. Guardian Life Insurance Co. of America" };
  const by = { id: "1", name: "Later v. Case", court: "N.J. Super. Ct. App. Div.", year: 2003, url: "u" };
  const a = treatmentsIn({ ...by, text: "See Brill, 142 N.J. 520, 540, and no State case has abrogated Brill." }, target);
  assert.ok(a.length && a.every((t: any) => t.kind === "cited"), JSON.stringify(a));
  const b = treatmentsIn({ ...by, text: "Plaintiff's brief did not even cite Brill, much less attempt to distinguish Brill." }, target);
  assert.ok(b.every((t: any) => t.kind === "cited"), JSON.stringify(b));
});

test("a negative signal belongs to the nearest case, not to every case in the sentence", async () => {
  const { treatmentsIn } = await import("../src/citator.ts");
  const polzo = { volume: 209, reporter: "N.J.", page: 51, name: "Polzo v. County of Essex" };
  const op = (text: string) => ({ name: "Later v. Case", court: "N.J. Super. Ct. App. Div.", year: 2021, text } as never);
  // Real form: the parenthetical's own source was overruled, not the case being quoted from.
  const quoting = treatmentsIn(op('The standard is settled. Polzo, 209 N.J. at 64 (quoting Polyard v. Terry, 160 N.J. Super. 497, 508 (App. Div. 1978), partially overruled on other grounds by Cartel Capital Corp. v. Fireco of N.J., 81 N.J. 548 (1980)).'), polzo);
  assert.ok(quoting.length && quoting.every((t) => t.kind !== "negative"));
  // Real form: a footnote about a different decision run into the same sentence.
  const footnote = treatmentsIn(op('See Boylan, 307 N.J. Super. at 167 (quoting Polzo, 209 N.J. at 64). We note the holding of In re Local 195 has been superseded in part by statute.'), polzo);
  assert.ok(footnote.every((t) => t.kind !== "negative"));
  // And the real thing still registers.
  assert.equal(treatmentsIn(op("We now hold that Polzo, 209 N.J. 51, is overruled."), polzo)[0].kind, "negative");
});

test("nearest-case rule holds when the cited case is far back in the sentence, and spares its own parallel cite", async () => {
  const { treatmentsIn } = await import("../src/citator.ts");
  const polzo1 = { volume: 196, reporter: "N.J.", page: 569, name: "Polzo v. County of Essex" };
  const op = (text: string) => ({ name: "Later v. Case", court: "3d Cir.", year: 2011, text } as never);
  const far = treatmentsIn(op("Polzo v. Cnty. of Essex, 960 A.2d 375, 384 (N.J. 2008) (internal quotation omitted). Although New Jersey law imposes upon landowners “the duty of maintaining sidewalks in safe condition,” Stewart v. 104 Wallace Street, Inc., 432 A.2d 881, 884 (N.J. 1981), the state legislature has abrogated that duty in the case of landowners who allow the public to use their property for recreation."), polzo1);
  assert.ok(far.every((t) => t.kind !== "negative"));
  assert.equal(treatmentsIn(op("Polzo v. County of Essex, 196 N.J. 569, 960 A.2d 375 (2008), was overruled by the Court last term."), polzo1)[0].kind, "negative");
});

test("a party's name inside another caption is not a mention of the case", async () => {
  const { treatmentsIn } = await import("../src/citator.ts");
  const sparks = { volume: 100, reporter: "N.J.", page: 325, name: "Sparks v. St. Paul Insurance" };
  const op = (text: string) => ({ name: "Later v. Case", court: "N.J.", year: 1997, text } as never);
  assert.equal(treatmentsIn(op("In St. Paul Insurance Co. v. Cromeans, 771 F.Supp. 349 (N.D.Ala.1991), the court criticized Asbury for its reliance on the mental health professional cases."), sparks).length, 0);
  assert.equal(treatmentsIn(op("We decline to follow Sparks v. St. Paul Insurance Co., 100 N.J. 325 (1985), on this point."), sparks)[0].kind, "negative");
  assert.equal(treatmentsIn(op("Sparks is overruled to the extent it holds otherwise."), sparks)[0].kind, "negative");
});

test("a party called by title, and a pronoun with a nearer case, are not treatment of the cited case", async () => {
  const { treatmentsIn } = await import("../src/citator.ts");
  const pierce = { volume: 84, reporter: "N.J.", page: 58, name: "Pierce v. Ortho Pharmaceutical Corp." };
  const op = (text: string) => ({ name: "Later v. Case", court: "N.J.", year: 1992, text } as never);
  const neg = (text: string) => treatmentsIn(op(text), pierce).some((t) => t.kind === "negative");
  assert.equal(neg("Dr. Pierce, who disapproved of the research because loperamide would contain saccharin, wrote a memorandum."), false);
  assert.equal(neg("The trial court ruled that any definition of public policy, as that term is used in Pierce, would embrace estoppel. We disagree with Crowell and hereby disapprove of it."), false);
  assert.equal(neg("Pierce created the common-law claim. In Smith, the Court overruled it."), true);
});

test("a pin cite outside the decision, and a verb aimed at a thing, are not treatment", async () => {
  const { treatmentsIn } = await import("../src/citator.ts");
  const op = (text: string) => ({ name: "Later v. Case", court: "App. Div.", year: 2014, text } as never);
  const deangelis = { volume: 180, reporter: "N.J.", page: 1, name: "DeAngelis v. Hill" };
  assert.equal(treatmentsIn(op("See Wayne Twp. Bd. of Educ. v. Strand Century, Inc., 172 N.J. Super. 296, 303 (App. Div. 1980), overruled in part on other grounds by Dziewiecki, supra, 180 N.J. at 533."), deangelis).length, 0);
  assert.equal(treatmentsIn(op("That reading was overruled, see DeAngelis, supra, 180 N.J. at 12."), deangelis).length, 1);
  const wilson = { volume: 168, reporter: "N.J.", page: 236, name: "Wilson v. Amerada Hess Corp." };
  assert.ok(treatmentsIn(op("Defendants acknowledge plaintiff had the \"right to approve or disapprove the sale\" of the property, but rely on Wilson v. Amerada Hess Corp. for the proposition that a party must exercise discretion reasonably."), wilson).every((t) => t.kind !== "negative"));
});

test("a road or a storefront is not a short name for a case", async () => {
  const { shortNames } = await import("../src/citator.ts");
  assert.deepEqual(shortNames("Brunswick Hills Racquet Club, Inc. v. Route 18 Shopping Center Associates"), ["Brunswick"]);
  assert.deepEqual(shortNames("Polzo v. County of Essex"), ["Polzo"]);
});
