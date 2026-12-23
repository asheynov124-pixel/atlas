import assert from "node:assert/strict";
import { test } from "node:test";
import { claimMapText, mapClaims, splitCounts } from "../src/claimmap.ts";

const P = (num: string | undefined, text: string) => ({ num, text });
const COMPLAINT = [
  P(undefined, "FACTS COMMON TO ALL COUNTS"),
  P("1", "Plaintiff Maria Rivera resides in Eastfield, New Jersey."),
  P("2", "Defendant Township of Eastfield is a public entity that owns and maintains Maple Avenue."),
  P("3", "On March 3, 2025, plaintiff fell when her foot struck a pothole in the roadway of Maple Avenue and was injured."),
  P("4", "Residents had reported the pothole to the Township's public works department in January 2025."),
  P(undefined, "FIRST COUNT"),
  P(undefined, "(DANGEROUS CONDITION OF PUBLIC PROPERTY)"),
  P("5", "Plaintiff repeats and realleges the foregoing paragraphs as if set forth at length herein."),
  P("6", "The pothole was a dangerous condition of public property under N.J.S.A. 59:4-2."),
  P("7", "As a direct and proximate result, plaintiff suffered a fractured ankle."),
  P(undefined, "WHEREFORE, plaintiff demands judgment against defendant."),
  P(undefined, "SECOND COUNT"),
  P(undefined, "(RETALIATION IN VIOLATION OF THE LAW AGAINST DISCRIMINATION)"),
  P("8", "Plaintiff was terminated from her position as a crossing guard on April 1, 2025."),
  P(undefined, "COUNT THREE: CONVERSION"),
  P("9", "Defendant wrongfully exercised dominion over plaintiff's equipment."),
];

test("a complaint splits into counts, with titles that run onto the next line", () => {
  const { common, counts } = splitCounts(COMPLAINT);
  assert.equal(common.filter((p) => p.num).length, 4);
  assert.deepEqual(counts.map((c) => [c.label, c.title]), [["FIRST COUNT", "(DANGEROUS CONDITION OF PUBLIC PROPERTY)"], ["SECOND COUNT", "(RETALIATION IN VIOLATION OF THE LAW AGAINST DISCRIMINATION)"], ["COUNT THREE", "CONVERSION"]]);
});

test("claim and defense map: elements point at paragraphs, gaps are named, deadlines run from the loss", async () => {
  const m = await mapClaims(COMPLAINT, { lead: async (el) => (el.id === "dc-notice" ? { cite: "Polzo v. County of Essex, 209 N.J. 51 (2012)", passage: "constructive notice" } : undefined) });
  const [dc, ret, other] = m.counts;
  assert.equal(dc.claim?.id, "tca-dangerous-condition");
  const el = (id: string) => dc.elements.find((e) => e.element.id === id)!;
  // The condition is pleaded in the count and in the facts it incorporates.
  assert.deepEqual(el("dc-condition").alleged.map((a) => a.para), ["¶ 6", "¶ 3", "¶ 4"]);
  assert.equal(el("dc-condition").alleged[1].common, true);
  // Notice comes only from the incorporated facts; the paragraph that incorporates them is not itself an allegation.
  assert.deepEqual(el("dc-notice").alleged.map((a) => a.para), ["¶ 4"]);
  assert.equal(el("dc-notice").lead?.cite, "Polzo v. County of Essex, 209 N.J. 51 (2012)");
  // Nothing in the complaint says the Township's conduct was palpably unreasonable: the gap a motion targets.
  assert.deepEqual(el("dc-palpable").alleged, []);
  assert.ok(dc.defenses.some((d) => d.element.id === "tca-notice-of-claim"));

  // The retaliation count does not incorporate the facts, alleges no protected activity and no causal link.
  assert.equal(ret.claim?.id, "lad-retaliation");
  assert.deepEqual(ret.elements.filter((e) => !e.alleged.length).map((e) => e.element.id), ["ret-protected", "ret-causal"]);
  assert.deepEqual(ret.elements.find((e) => e.element.id === "ret-adverse")!.alleged.map((a) => a.para), ["¶ 8"]);

  // A count with no map on file says so instead of guessing.
  assert.equal(other.claim, undefined);
  assert.match(other.why, /no element map for/);

  // The loss date drives the Tort Claims Act clock: notice of claim by the 90th day.
  assert.equal(m.publicEntity, true);
  assert.ok(m.timeline.some((f) => /2025-06-01/.test(f.message)), JSON.stringify(m.timeline));
  const text = claimMapText(m);
  assert.match(text, /PLEADING GAPS[\s\S]*FIRST COUNT: The action the entity took/);
  assert.match(text, /NOT ALLEGED/);
  assert.match(text, /Leading case: Polzo v\. County of Essex, 209 N\.J\. 51 \(2012\)/);
  assert.doesNotMatch(text, /unverified|from memory/); // every element on file has been read against its source
});

test("a scanned complaint's misread count headings are repaired", async () => {
  const { tidy } = await import("../src/ocr.ts");
  assert.equal(tidy("COUNT IT"), "COUNT II");
  assert.equal(tidy("COUNT 111"), "COUNT III");
  assert.equal(tidy("COUNT VIl"), "COUNT VII");
  assert.equal(tidy("Plaintiff,   :"), "Plaintiff,");
  assert.equal(tidy("Count it as paid."), "Count it as paid.");
  const { counts } = splitCounts([P("1", "Plaintiff worked for the County."), P(undefined, "COUNT"), P(undefined, "Sexual Harassment"), P("2", "Defendant harassed plaintiff."), P(undefined, "COUNT II"), P(undefined, "Retaliation"), P("3", "Defendant retaliated.")]);
  assert.deepEqual(counts.map((c) => [c.label, c.title]), [["COUNT I", "Sexual Harassment"], ["COUNT II", "Retaliation"]]);
});

test("first set of discovery: questions point at paragraphs, unpleaded elements come first, the forum's limit is marked", async () => {
  const { firstSet, firstSetText, forumOf } = await import("../src/firstset.ts");
  const m = await mapClaims(COMPLAINT, { filed: "2026-02-02" });
  const s = firstSet(m, "nj-state");
  // A Tort Claims Act count makes this a personal injury case: ten supplemental questions, each without subparts.
  assert.equal(s.limit?.count, 10);
  assert.match(s.limit!.rule, /R\. 4:17-1\(b\)\(1\)/);
  assert.ok(s.interrogatories.length > 2);
  assert.equal(s.interrogatories[0].rank, 1);
  assert.match(s.interrogatories[0].text, /state every fact on which you rely to establish the following element/);
  for (const q of s.interrogatories) assert.doesNotMatch(q.text, /identify each person/); // no subparts where the rule counts them
  assert.ok(s.interrogatories.some((q) => /paragraph \d+ of the Complaint that "/.test(q.text)));
  assert.ok(s.requests.some((q) => /All documents that refer or relate to the allegations in paragraphs? [\d, and]+ of the Complaint\./.test(q.text)));
  assert.ok(s.requests.some((q) => /March 3, 2025/.test(q.text)));
  assert.ok(s.outline.length >= 1 && s.outline[0].points.some((p) => /^DEFENSE:/.test(p)));
  assert.match(firstSetText(s), /DEPOSITION OUTLINE: PLAINTIFF/);
  // Federal court: 25, counting discrete subparts.
  assert.equal(firstSet(m, "dnj").limit?.count, 25);
  assert.equal(forumOf([{ text: "UNITED STATES DISTRICT COURT" }, { text: "DISTRICT OF NEW JERSEY" }]), "dnj");
  assert.equal(forumOf([{ text: "SUPERIOR COURT OF NEW JERSEY LAW DIVISION: ESSEX COUNTY" }]), "nj-state");
  // A paragraph that only recites the statute is not a fact to ask about.
  const recital = await mapClaims([P("1", "Plaintiff worked for the County."), P(undefined, "COUNT ONE"), P(undefined, "RETALIATION UNDER THE LAW AGAINST DISCRIMINATION"), P("2", "The NJLAD provides that it is unlawful to take reprisals against any person who has opposed practices forbidden by the act, N.J.S.A. 10:5-12(d)."), P("3", "Plaintiff complained to human resources about discrimination and the County then fired her in retaliation.")]);
  assert.ok(!firstSet(recital).interrogatories.some((q) => /paragraph 2 of the Complaint/.test(q.text)));
});

test("answer shell: one response per numbered paragraph, the easy ones filled in, defenses from the map", async () => {
  const { answerShell, answerText } = await import("../src/answer.ts");
  const paras = [
    P("1", "Plaintiff worked for the County as a clerk."),
    P("2", "Jurisdiction is proper in this Court."),
    P(undefined, "COUNT ONE"), P(undefined, "CONSCIENTIOUS EMPLOYEE PROTECTION ACT"),
    P("3", "Plaintiff repeats and realleges the preceding paragraphs as if set forth at length herein."),
    P("4", "CEPA, N.J.S.A. 34:19-3, prohibits an employer from retaliating against an employee who discloses unlawful activity."),
    P("5", "Plaintiff reported to her supervisor that overtime records were being falsified. The County fired her two weeks later."),
    P(undefined, "WHEREFORE, plaintiff demands judgment."),
    P(undefined, "COUNT TWO"), P(undefined, "BREACH OF CONTRACT"),
    P("6", "Plaintiff repeats the foregoing paragraphs as if set forth herein."),
    P("7", "The County breached its employment contract with plaintiff by terminating her."),
  ];
  const a = answerShell(paras, await mapClaims(paras), "nj-state", "the County");
  assert.deepEqual(a.counts, { repeat: 2, law: 2, decide: 3, compound: 1 });
  const byNum = Object.fromEntries(a.lines.filter((l) => l.num).map((l) => [l.num, l]));
  assert.equal(byNum["3"].kind, "repeat");
  assert.equal(byNum["4"].kind, "law");
  assert.match(byNum["4"].text, /conclusion of law to which no response is required/);
  assert.equal(byNum["5"].kind, "decide");
  assert.equal(byNum["5"].compound, true); // two assertions: a bare "denied" would deny the report and the firing alike
  assert.match(byNum["5"].text, /the County is without knowledge or information sufficient to form a belief/);
  assert.deepEqual(a.lines.filter((l) => l.kind === "heading").map((l) => l.text), ["AS TO COUNT ONE", "AS TO COUNT TWO"]);
  assert.equal(a.lines.filter((l) => /denies that plaintiff is entitled to the relief demanded/.test(l.text)).length, 2);
  const text = answerText(a);
  assert.match(text, /R\. 4:5-5: an allegation, other than one about the amount of damages, is admitted if not denied/);
  assert.match(text, /more than one year after the retaliatory act\.\s+\[N\.J\.S\.A\. 34:19-5\]/);
  assert.match(text, /By instituting an action under the Conscientious Employee Protection Act \(COUNT ONE\), plaintiff waived/);
  assert.match(text, /more than six years after the cause of action accrued\.\s+\[N\.J\.S\.A\. 2A:14-1/); // the sale-of-goods aside stays out of the pleading
  assert.match(answerText(answerShell(paras, await mapClaims(paras), "dnj")), /Fed\. R\. Civ\. P\. 8\(b\)\(6\)/);
});

test("business torts, Monell and prerogative writs are mapped, with what is missing named", async () => {
  const { mapClaims } = await import("../src/claimmap.ts");
  const P = (num: string | undefined, text: string) => ({ num, text, page: 1 });
  const m = await mapClaims([
    P(undefined, "SUPERIOR COURT OF NEW JERSEY"),
    P("1", "On March 3, 2023, defendant Hale told plaintiff the equipment was new and had never been repaired."),
    P("2", "Plaintiff paid $90,000 for the equipment."),
    P(undefined, "COUNT ONE: FRAUD"),
    P("3", "Defendant's statement was a material misrepresentation, and defendant knew it was false."),
    P("4", "Plaintiff suffered damages."),
    P(undefined, "COUNT TWO: TORTIOUS INTERFERENCE WITH PROSPECTIVE ECONOMIC ADVANTAGE"),
    P("5", "Defendant intentionally and maliciously interfered with plaintiff's contract with Acme, which Acme then cancelled."),
    P(undefined, "COUNT THREE: UNJUST ENRICHMENT"),
    P("6", "Defendant received the benefit of plaintiff's payment and it would be unjust for defendant to retain it."),
    P(undefined, "COUNT FOUR: BREACH OF FIDUCIARY DUTY"),
    P("7", "As plaintiff's agent, defendant owed plaintiff a fiduciary duty and breached it by self-dealing."),
    P(undefined, "COUNT FIVE: MUNICIPAL LIABILITY UNDER MONELL"),
    P("8", "The City employed the officers who violated plaintiff's Fourth Amendment rights."),
    P(undefined, "COUNT SIX: ACTION IN LIEU OF PREROGATIVE WRITS"),
    P("9", "The Planning Board's resolution granting the variance was arbitrary, capricious and unreasonable."),
  ] as never, { filed: "2026-06-01" });
  assert.deepEqual(m.counts.map((c) => c.claim?.id), ["fraud", "tortious-interference", "unjust-enrichment", "fiduciary-duty", "monell", "prerogative-writs"]);
  const gaps = (i: number) => m.counts[i].elements.filter((e) => !e.alleged.length).map((e) => e.element.id);
  assert.ok(gaps(0).includes("fr-reliance"));            // no one is said to have relied on anything
  assert.ok(gaps(4).includes("mon-policy"));             // employment alone is pleaded: no policy or custom
  assert.ok(m.timeline.some((t) => /Prerogative writs: 45 days.*2026-04-17/.test(t.message)));
  assert.ok(m.timeline.some((t) => /business-tort counts: 6 years/.test(t.message)));
});

test("federal employment and property torts map to their own elements, not to the state-law look-alikes", async () => {
  const { mapClaims } = await import("../src/claimmap.ts");
  const P = (num: string | undefined, text: string) => ({ num, text, page: 1 });
  const m = await mapClaims([
    P(undefined, "UNITED STATES DISTRICT COURT"),
    P("1", "Plaintiff, who is Black, was terminated on May 2, 2025 after she complained of race discrimination."),
    P(undefined, "COUNT I: TITLE VII OF THE CIVIL RIGHTS ACT OF 1964: DISCRIMINATION"),
    P("2", "Defendant terminated plaintiff because of her race."),
    P(undefined, "COUNT II: AMERICANS WITH DISABILITIES ACT"),
    P("3", "Plaintiff has a disability and was denied a reasonable accommodation."),
    P(undefined, "COUNT III: AGE DISCRIMINATION IN EMPLOYMENT ACT"),
    P("4", "Plaintiff, age 58, was terminated."),
    P(undefined, "COUNT IV: FAMILY AND MEDICAL LEAVE ACT: INTERFERENCE"),
    P("5", "Defendant denied plaintiff's request for medical leave."),
    P(undefined, "COUNT V: PUBLIC NUISANCE"),
    P("6", "Defendant's discharge is a public nuisance."),
    P(undefined, "COUNT VI: PRIVATE NUISANCE"),
    P("7", "The odor interfered with plaintiff's use and enjoyment of her land."),
    P(undefined, "COUNT VII: TRESPASS"),
    P("8", "Heating oil from defendant's tank migrated onto plaintiff's land."),
    P(undefined, "COUNT VIII: TRESPASS TO CHATTELS"),
    P("9", "Defendant used plaintiff's servers without permission."),
  ] as never);
  assert.deepEqual(m.counts.map((c) => c.claim?.id), ["title-vii", "ada", "adea", "fmla-interference", undefined, "nuisance", "trespass", undefined]);
  assert.ok(m.counts[6].elements.find((e) => e.element.id === "tr-entry")!.alleged.length, "the migration is the entry");
  assert.ok(!m.counts[6].elements.find((e) => e.element.id === "tr-fault")!.alleged.length, "nothing pleaded on intent or negligence");
  assert.ok(m.counts[2].elements.filter((e) => !e.alleged.length).map((e) => e.element.id).includes("adea-replaced"));
});
