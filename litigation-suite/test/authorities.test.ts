import assert from "node:assert/strict";
import { test } from "node:test";
import { checkForm, collectAuthorities, findAuthorities, findQuotes, nameBefore, tableOfAuthorities } from "../src/authorities.ts";
import { checkAuthority, checkQuotes, courtListener, sentences, treatmentsIn, type AuthoritySource, type Opinion } from "../src/citator.ts";
import { compareWithModel } from "../src/compare.ts";
import { fakeProvider, quoteAppears } from "../src/model.ts";

// Fictional authorities throughout: the tests exercise form and logic, not the law.
const BRIEF = [
  `Summary judgment is proper when "the competent evidential materials presented, when viewed in the light most favorable to the non-moving party, are sufficient to permit a rational factfinder to resolve the alleged disputed issue." Harlow v. Meridian Mut. Ins. Co., 301 N.J. 410, 422 (1999). See also R. 4:46-2(c).`,
  `A public entity is liable for a dangerous condition only if the statutory elements are met. N.J.S.A. 59:4-2; see Castellan v. Twp. of Eastfield, 455 N.J. Super. 88, 97 (App. Div. 2018). The Court reaffirmed the point in Harlow, 301 N.J. at 425.`,
  `Plaintiff relies on Dunmore v. County of Ashby, 212 N.J. Super. 301 (1986), and on Ortega v. Bell, 88 F.3d 1201, 1210 (1996), but neither helps. See 42 U.S.C. § 1983; N.J.S.A. 59:4-2(a); Fed. R. Civ. P. 56(a); Pruitt v. Hale, 2019 WL 4455667 (App. Div. Sept. 3, 2019).`,
];
const units = BRIEF.map((text, i) => ({ ref: i + 1, text }));

test("finds cases, statutes, rules and unpublished opinions with names and pinpoints", () => {
  const all = findAuthorities(BRIEF.join("\n"));
  const harlow = all.find((a) => a.key === "301 N.J. 410")!;
  assert.equal(harlow.name, "Harlow v. Meridian Mut. Ins. Co.");
  assert.equal(harlow.pinpoint, "422");
  assert.equal(harlow.year, 1999);
  const cast = all.find((a) => a.key === "455 N.J. Super. 88")!;
  assert.equal(cast.name, "Castellan v. Twp. of Eastfield");
  assert.equal(cast.court, "App. Div.");
  assert.deepEqual(all.filter((a) => a.kind === "rule").map((a) => a.key), ["R. 4:46-2", "Fed. R. Civ. P. 56"]);
  assert.ok(all.some((a) => a.kind === "statute" && a.key === "42 U.S.C. § 1983"));
  assert.ok(all.some((a) => a.kind === "unpublished" && a.key === "2019 WL 4455667"));
  assert.equal(nameBefore("as explained in In re Estate of Voss, "), "In re Estate of Voss");
});

test("table of authorities merges repeats, short forms and subsections", () => {
  const auths = collectAuthorities(units);
  assert.deepEqual(auths.find((a) => a.key === "301 N.J. 410")!.refs, [1, 2]);
  assert.deepEqual(auths.find((a) => a.key === "N.J.S.A. 59:4-2")!.refs, [2, 3]);
  const toa = tableOfAuthorities(auths, "Paragraph");
  assert.deepEqual(toa.map((g) => g.heading), ["Cases", "Statutes", "Court Rules", "Unpublished Opinions"]);
  assert.deepEqual(toa[0].entries.map((e) => e.display.split(",")[0]), ["Castellan v. Twp. of Eastfield", "Dunmore v. County of Ashby", "Harlow v. Meridian Mut. Ins. Co.", "Ortega v. Bell"]);
});

test("form screen flags a Superior Court cite with no court and a federal cite with no circuit", () => {
  const f = checkForm(units, "nj-state");
  assert.ok(f.some((x) => x.code === "NO_COURT" && x.cite!.includes("212 N.J. Super. 301")));
  assert.ok(f.some((x) => x.code === "NO_COURT" && x.cite!.includes("88 F.3d 1201")));
  assert.ok(!f.some((x) => x.code === "NO_COURT" && x.cite!.includes("455 N.J. Super. 88")));
  assert.ok(f.some((x) => x.code === "NO_PIN" && x.cite!.includes("Dunmore")));
});

test("quote matcher tolerates ellipses, brackets and curly quotes but not changed words", () => {
  const src = "The entity's action must be palpably unreasonable, a term that implies behavior patently unacceptable under any circumstance.";
  assert.ok(quoteAppears("palpably unreasonable . . . implies behavior patently unacceptable", src));
  assert.ok(quoteAppears("[T]he entity’s action must be palpably unreasonable", src));
  assert.ok(!quoteAppears("the entity's action must be plainly unreasonable", src));
});

const op = (id: string, name: string, year: number, text: string, court = "N.J."): Opinion => ({ id, name, year, text, court });
const HARLOW = op("1", "Harlow v. Meridian Mutual Insurance Co.", 1999, `We hold that the competent evidential materials presented, when viewed in the light most favorable to the non-moving party, are sufficient to permit a rational factfinder to resolve the alleged disputed issue in favor of the non-moving party.`);
const source: AuthoritySource = {
  name: "fixture",
  async lookup(v, r, p) { return v === 301 && r === "N.J." && p === 410 ? [HARLOW] : []; },
  async citing() {
    return [
      op("2", "Vance v. Corbin", 2021, `The trial court applied the wrong test. In Harlow v. Meridian Mut. Ins. Co., 301 N.J. 410 (1999), we set the standard. Today we overrule Harlow, 301 N.J. at 422, to the extent it permits weighing of credibility. The judgment is reversed.`),
      op("3", "Lund v. Pierce", 2015, `Plaintiff cites Ames v. Holt, 100 N.J. 1 (1985), overruled on other grounds by Reed v. Reed, 150 N.J. 2 (1997), and Harlow v. Meridian Mut. Ins. Co., 301 N.J. 410 (1999). We followed Harlow, 301 N.J. at 420, in every summary judgment appeal since.`, "N.J. Super. App. Div."),
    ];
  },
};

test("sentence splitter does not break inside citations", () => {
  const s = sentences("See Harlow v. Meridian Mut. Ins. Co., 301 N.J. 410 (1999). The rule is settled. Id. at 5.");
  assert.equal(s.length, 3);
});

test("citator reports negative treatment with the sentence that proves it", async () => {
  const harlow = collectAuthorities(units).find((a) => a.key === "301 N.J. 410")!;
  const entry = await checkAuthority(harlow, source);
  assert.equal(entry.found, true);
  assert.equal(entry.status, "negative");
  assert.equal(entry.treatments[0].signal, "overruled");
  assert.match(entry.treatments[0].quote, /Today we overrule Harlow/);
  assert.equal(entry.treatments[0].by.name, "Vance v. Corbin");
  assert.ok(entry.treatments.some((t) => t.kind === "positive" && t.signal === "followed"));
});

test("'overruled' aimed at a neighbouring case is not charged to the target, with or without a model", async () => {
  const lund = (await source.citing(HARLOW, 5))[1];
  const raw = treatmentsIn(lund, { volume: 301, reporter: "N.J.", page: 410, name: HARLOW.name });
  assert.ok(raw.every((t) => t.kind !== "negative")); // the note belongs to Ames, not Harlow
  const harlow = collectAuthorities(units).find((a) => a.key === "301 N.J. 410")!;
  const model = fakeProvider((req) => ({ items: [...req.user.matchAll(/\[(\d+)\] ([^:]+):/g)].map((m) => ({ index: +m[1], directedAtTarget: m[2] === "Vance v. Corbin", kind: "negative", signal: "overruled" })) }));
  const entry = await checkAuthority(harlow, source, { model });
  assert.equal(entry.treatments.filter((t) => t.kind === "negative").length, 1);
  assert.ok(entry.treatments.some((t) => t.by.name === "Lund v. Pierce" && t.signal.includes("another case")));
});

test("authority that does not exist, and a name that does not match the reporter page", async () => {
  const auths = collectAuthorities([{ ref: 1, text: "See Fabricated v. Nonexistent, 999 N.J. 999 (2020); Wrongname v. Party, 301 N.J. 410 (1999)." }]);
  assert.equal((await checkAuthority(auths[0], source)).status, "not-found");
  assert.equal((await checkAuthority(auths[1], source)).nameMismatch, "Harlow v. Meridian Mutual Insurance Co.");
});

test("quotations are verified against the opinion text", async () => {
  assert.equal(findQuotes(BRIEF[0]).length, 1);
  const good = await checkQuotes(BRIEF[0], source);
  assert.equal(good[0].result, "verified");
  const bad = await checkQuotes(`The court said "summary judgment must be granted whenever the movant asks politely." Harlow v. Meridian Mut. Ins. Co., 301 N.J. 410, 422 (1999).`, source);
  assert.equal(bad[0].result, "not-in-opinion");
});

test("CourtListener client maps the API's shapes", async () => {
  const calls: string[] = [];
  const fake = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url); calls.push(`${init?.method ?? "GET"} ${u}`);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
    if (u.endsWith("/citation-lookup/")) return json([{ status: 200, clusters: [{ id: 7, case_name: "Harlow v. Meridian", date_filed: "1999-05-01", absolute_url: "/opinion/7/harlow/", docket: { court_id: "nj" } }] }]);
    if (u.includes("/opinions/?cluster=7&fields=id")) return json({ results: [{ id: 70 }] });
    if (u.includes("/opinions/?cluster=")) return json({ results: [{ plain_text: "", html_with_citations: "<p>We overrule <i>Harlow</i>, 301 N.J. 410.</p>" }] });
    if (u.includes("/search/")) return json({ results: [{ cluster_id: 9, caseName: "Vance v. Corbin", dateFiled: "2021-02-02", citation: ["400 N.J. 1"], court_citation_string: "N.J.", absolute_url: "/opinion/9/vance/" }] });
    return new Response("", { status: 404 });
  }) as typeof fetch;
  const cl = courtListener("test-token", fake);
  const [found] = await cl.lookup(301, "N.J.", 410);
  assert.equal(found.name, "Harlow v. Meridian");
  assert.equal(found.year, 1999);
  const [citing] = await cl.citing(found, 10);
  assert.equal(citing.name, "Vance v. Corbin");
  assert.match(citing.text, /We overrule\s+Harlow\s*, 301 N\.J\. 410\./);
  assert.ok(calls.some((c) => c.includes("cites%3A(70)")));
});

test("AI comparison: catches the opposite-meaning passage and discards an invented quotation", async () => {
  const paras = [
    { index: 0, num: "1", text: "Plaintiff reported the pothole to the Township before her fall. Ex. A at 44:1-4." },
    { index: 1, num: "2", text: "The Township inspected the road weekly. Ex. B ¶ 4." },
  ];
  const findings = [
    { para: 0, num: "1", severity: "info" as const, code: "PASSAGE", message: "", cite: "Ex. A at 44:1-4", passage: "Q. Did you ever report the pothole to the Township before you fell? A. No, I never did." },
    { para: 1, num: "2", severity: "info" as const, code: "PASSAGE", message: "", cite: "Ex. B ¶ 4", passage: "Road crews inspect Maple Avenue on a monthly schedule." },
  ];
  const model = fakeProvider(() => ({ items: [
    { para: 0, verdict: "contradicts", quote: "No, I never did.", why: "The witness denied reporting it." },
    { para: 1, verdict: "supports", quote: "crews inspect Maple Avenue every week", why: "It says weekly." },
  ] }));
  const out = await compareWithModel(paras, findings, model);
  assert.equal(out[0].code, "AI_CONTRADICTS");
  assert.equal(out[0].severity, "error");
  assert.equal(out[1].code, "AI_QUOTE_REJECTED");
});

test("citator benchmark on real opinions: no trap fooled, no false negative-treatment flag, recall floor", async () => {
  const { runBenchmark } = await import("../scripts/citator-benchmark.ts");
  const r = await runBenchmark();
  assert.equal(r.trapsFooled, 0);
  assert.equal(r.negativePrecision, 1);
  assert.ok(r.negativeRecall >= 0.8);
  assert.ok(r.correct >= 26);
});

test("citator on 20 whole opinions fetched from the live case-law service: every negative treatment caught, no good case flagged", async () => {
  const { runLive } = await import("../scripts/citator-live.ts");
  const rows = await runLive();
  assert.equal(rows.length, 20);
  assert.ok(rows.every((r) => r.worst !== "missed"));
  for (const r of rows) assert.equal(r.worst === "negative", r.it.knownTreatment === "negative", r.it.citing.name);
  assert.match(rows.find((r) => r.it.citing.name.includes("Witt"))!.proof, /no longer applies/);
});

test("real-filing lessons: 'F. 2d.' with a stray period, a short cite 'F. 2d at 850', and one finding per missing exhibit", async () => {
  const a = findAuthorities("Andrews v. City of Philadelphia, 895 F. 2d. 1469, 1480 (3d. Cir. 1990); Colburn, 915 F. 2d at 850.");
  assert.ok(a.some((x) => x.volume === 895 && x.page === 1469 && x.year === 1990));
  assert.ok(!a.some((x) => x.reporter === "F." ));
  const { checkDocument } = await import("../src/check.ts");
  const f = checkDocument([{ index: 0, num: "1", text: "1. He ran. (Exhibit “3” at 25:2-6; Exhibit “3” at 30:1.)" }, { index: 1, num: "2", text: "2. She saw. (Exhibit “3” at 41:7.)" }], [], { forum: "dnj", mode: "sumf" });
  const miss = f.filter((x) => x.code === "UNKNOWN_EXHIBIT");
  assert.equal(miss.length, 1);
  assert.match(miss[0].message, /cited 3 times/);
});
