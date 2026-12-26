// Whose words are these? The passages marked "verbatim" are copied from real opinions that once fooled the suite.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sentences, treatmentsIn } from "../src/citator.ts";
import { bestPassage } from "../src/search.ts";
import { voiceAt } from "../src/voice.ts";

const polzo = { volume: 209, reporter: "N.J.", page: 51, name: "Polzo v. County of Essex" };
const by = (text: string) => treatmentsIn({ id: "1", name: "Later v. Case", court: "N.J. Super. Ct. App. Div.", year: 2026, text }, polzo);
const flags = (text: string) => by(text).filter((t) => t.kind === "negative" || t.kind === "caution");

test("what a party argued about a case is not how the court treated it", () => {
  // Verbatim: Benimovich v. Borough of Montvale (App. Div. 2026).
  assert.equal(flags('She argues the court\'s reliance on Polzo v. Cnty. of Essex, 209 N.J. 51 (2012), constitutes error. Plaintiff avers that unlike the bicyclist who was struck and killed while riding on the shoulder of the roadway in Polzo, she had no choice [but] to use the roadway as there were no sidewalks or shoulders on Hickory Hill. She maintains "[t]his is an entirely different set of facts than those that formed the basis of the Polzo opinion." Plaintiff further maintains the "[c]ourt erred when it relied upon cases with distinguishable fact patterns."').length, 0);
  // Verbatim: Petty v. City of Newark.
  assert.equal(flags("We note that plaintiff attempts to distinguish Polzo because the Court in that case addressed a bicycle accident caused by a pothole that the county failed to notice.").length, 0);
  for (const s of ["The Township argues that Polzo has been overruled.", "Polzo is distinguishable, plaintiff argues.", "According to defendant, Polzo is distinguishable.", "Smith contends that Polzo is distinguishable.", "We reject plaintiff's argument that Polzo is distinguishable.", "Plaintiff argues that Polzo is distinguishable. We disagree.", "Plaintiff argues that Polzo is distinguishable. We agree with defendant that it controls."])
    assert.equal(flags(s).length, 0, s);
});

test("the court's own treatment still counts, including when it takes up a party's argument", () => {
  for (const s of ["Polzo is distinguishable.", "We find Polzo distinguishable.", "Although plaintiff argues that Polzo controls, we find Polzo distinguishable.", "Plaintiff argues that Polzo is distinguishable. We agree.", "We agree with plaintiff's argument that Polzo is distinguishable.", "Plaintiff's contention that Polzo is distinguishable is correct.", "Plaintiffs submitted no evidence. Polzo is distinguishable."])
    assert.equal(flags(s)[0]?.kind, "caution", s);
  assert.equal(flags("Defendant argues that Polzo should be followed, but we now overrule Polzo.")[0]?.kind, "negative");
  assert.equal(flags("Plaintiff argues that Polzo was overruled. We agree.")[0]?.kind, "negative");
});

test("another court's treatment is kept and labelled", () => {
  const [t] = flags("The trial judge distinguished Polzo on its facts.");
  assert.equal(t.kind, "caution");
  assert.match(t.signal, /describing another court's ruling/);
  assert.doesNotMatch(flags("We distinguish Polzo.")[0].signal, /another court/);
});

// Shortened from Polzo v. County of Essex, 196 N.J. 569 (2008); the second and third sentences are verbatim.
const BELOW = "The Appellate Division ruled that the depression should have been discovered by the County. Furthermore, plaintiffs proofs were sufficient to raise a question of fact as to whether the County was palpably unreasonable for failing to repair the depression when it allegedly checked for potholes and repaired them along the entire length of Parsonage Hill Road. We granted the County’s petition for certification.";
const REST = " The County argues that the Appellate Division erred in two respects. The Act is to be read as a whole. Its words are given their ordinary meaning. The burden rests on the plaintiff at every stage. The record is reviewed in the light most favorable to the plaintiff.";

test("an excerpt comes from the court's own analysis, not its account of the ruling it is reviewing", () => {
  const terms = ["pothole", "palpably unreasonable"];
  const own = " We cannot conclude that the failure to repair a pothole of this size was palpably unreasonable on this record.";
  const p = bestPassage(BELOW + REST + own, terms, sentences);
  assert.match(p.text, /We cannot conclude/);
  assert.doesNotMatch(p.text, /proofs were sufficient/);
  assert.equal(p.voice, undefined);
});

test("when nothing better exists the excerpt is shown and labelled", () => {
  const history = bestPassage(BELOW.replace(/^.*?County\. /, "") + REST, ["pothole", "palpably unreasonable"], sentences);
  assert.equal(history.voice, "history");
  const p = bestPassage(BELOW + REST, ["pothole", "palpably unreasonable"], sentences);
  assert.match(p.text, /plaintiffs proofs were sufficient/);
  assert.equal(p.voice, "below");
});

test("the syllabus printed ahead of an opinion is not the opinion", () => {
  const syllabus = "The notice was late. (pp. 9-12) 2. The failure to repair the pothole was palpably unreasonable as a matter of law, and the grant of summary judgment to the County is therefore reversed. (pp. 12-15) JUSTICE DOE delivered the opinion of the Court.";
  const p = bestPassage(syllabus + REST + REST + " A pothole left open for a year may be found palpably unreasonable by a jury that hears the evidence and weighs it.", ["pothole", "palpably unreasonable"], sentences);
  assert.match(p.text, /left open for a year/);
  assert.equal(p.voice, undefined);
  assert.equal(bestPassage(syllabus + REST + REST, ["pothole", "palpably unreasonable"], sentences).voice, "syllabus");
});

test("a dissent is not offered as the opinion of the court", () => {
  const lead = "JUSTICE THOMAS delivered the opinion of the Court. A city is liable only when its own policy caused the injury.";
  const dissent = " JUSTICE GINSBURG, with whom JUSTICE BREYER joins, dissenting. Deliberate indifference in training prosecutors is a municipal policy that makes the city liable.";
  const p = bestPassage(lead + dissent, ["deliberate indifference", "policy", "training"], sentences);
  assert.equal(p.voice, "separate");
  const cited = bestPassage(lead + " See Doe v. Roe, 1 U.S. 2, 3 (1999) (Brennan, J., dissenting). Deliberate indifference in training prosecutors may be a municipal policy that makes the city liable.", ["deliberate indifference", "policy", "training"], sentences);
  assert.equal(cited.voice, undefined);
  assert.equal(bestPassage(lead + " Cite as: 563 U. S. 51 (2011) 27 Ginsburg, J., dissenting Deliberate indifference in training prosecutors is a municipal policy that makes the city liable.", ["deliberate indifference", "policy", "training"], sentences).voice, "separate");
  const [t] = flags("The appeal is dismissed. JUSTICE ROE, dissenting. Polzo is distinguishable.");
  assert.match(t.signal, /in a concurrence or dissent/);
});

test("a ruling on review is not offered as this court's own", () => {
  // Verbatim: Blank v. City of Elizabeth, 162 N.J. 150 (1999).
  assert.equal(voiceAt(["The Appellate Division reversed, concluding that plaintiff failed to demonstrate sufficient reasons constituting “extraordinary circumstances” that justified the grant of permission to file a late notice of claim."], 0), "below");
});

test("a court's ordinary sentences are left alone", () => {
  for (const s of ["The Court held that notice is required.", "A plaintiff must show that the entity had notice.", "Defendant is entitled to judgment as a matter of law.", "We conclude that plaintiff's claim fails."])
    assert.equal(voiceAt([s], 0), undefined, s);
});
