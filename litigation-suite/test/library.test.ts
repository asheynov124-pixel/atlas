import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { collectAuthorities } from "../src/authorities.ts";
import { checkAuthority } from "../src/citator.ts";
import { buildLibrary, csvRows, latestSnapshot, librarySource, type BulkFile } from "../src/library.ts";

const q = (v: string | null) => (v === null ? "" : `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`);
const csv = (head: string[], rows: (string | null)[][]) => [head.join(","), ...rows.map((r) => r.map(q).join(","))].join("\n") + "\n";
// Fed in awkward slices, the way a download arrives.
async function* drip(s: string, size = 7) { const b = Buffer.from(s, "utf8"); for (let i = 0; i < b.length; i += size) yield b.subarray(i, i + size); }

test("bulk rows: quoted commas, escaped quotes and backslashes, newlines inside a value, empty values", async () => {
  const rows: string[][] = [];
  for await (const r of csvRows(drip('id,text,n\n"1","He said \\"no,\\" and left.\nNext line \\\\ end — § 59:4-2",\n"2","",\n'))) rows.push(r);
  assert.deepEqual(rows, [["id", "text", "n"], ["1", 'He said "no," and left.\nNext line \\ end — § 59:4-2', ""], ["2", "", ""]]);
});

const FILES: Record<BulkFile, string> = {
  courts: csv(["id", "citation_string", "short_name"], [["nj", "N.J.", "NJ Supreme"], ["tex", "Tex.", "Texas"]]),
  dockets: csv(["id", "court_id"], [["10", "nj"], ["11", "nj"], ["12", "tex"], ["13", "nj"]]),
  "opinion-clusters": csv(["id", "case_name", "case_name_short", "case_name_full", "date_filed", "blocked", "docket_id"], [
    ["100", "State v. Pena-Flores", "", "", "2009-02-25", "f", "10"], ["101", "State v. Witt", "", "", "2015-09-24", "f", "11"],
    ["102", "Lone Star v. Ranch", "", "", "2016-01-01", "f", "12"], ["103", "State v. Later", "", "", "2019-05-01", "f", "13"]]),
  citations: csv(["id", "volume", "reporter", "page", "type", "cluster_id"], [["1", "198", "N.J.", "6", "2", "100"], ["2", "965", "A.2d", "114", "3", "100"], ["3", "223", "N.J.", "409", "2", "101"], ["4", "9", "S.W.3d", "9", "3", "102"]]),
  opinions: csv(["id", "plain_text", "html_with_citations", "html", "html_lawbox", "html_columbia", "xml_harvard", "html_anon_2020", "cluster_id"], [
    ["1000", "We hold that exigency is required for a warrantless automobile search.", "", "", "", "", "", "", "100"],
    ["1001", "", "<p>For the reasons expressed, the exigent-circumstances test in Cooke and Pena-Flores no longer applies.</p>", "", "", "", "", "", "101"],
    ["1002", "ALBIN, J., dissenting. I would not overturn Pena-Flores and Cooke.", "", "", "", "", "", "", "101"],
    ["1003", "Texas follows nothing in Pena-Flores.", "", "", "", "", "", "", "102"],
    ["1004", "Before Witt, Pena-Flores, 198 N.J. 6, governed; see the history there.", "", "", "", "", "", "", "103"]]),
  "citation-map": csv(["id", "depth", "cited_opinion_id", "citing_opinion_id"], [["1", "3", "1000", "1001"], ["2", "1", "1000", "1002"], ["3", "1", "1000", "1003"], ["4", "1", "1000", "1004"]]),
};

test("a library built from the bulk files answers the citator from disk, with no network", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ls-lib-"));
  const opened: string[] = [];
  const meta = await buildLibrary({ dir, snapshot: "2026-09-30", courts: ["nj"], open: (f) => { opened.push(f); return drip(FILES[f], 11); } });
  assert.equal(meta.clusters, 3); // the Texas decision is outside the library
  assert.equal(meta.edges, 2);
  const lib = await librarySource(dir);
  const [op] = await lib.lookup(198, "N.J.", 6);
  assert.equal(op.name, "State v. Pena-Flores");
  assert.deepEqual(await lib.lookup(999, "N.J.", 999), []);
  const entry = await checkAuthority(collectAuthorities([{ ref: 1, text: "See State v. Pena-Flores, 198 N.J. 6 (2009)." }])[0], lib);
  assert.equal(entry.status, "negative");
  assert.match(entry.treatments[0].quote, /no longer applies/); // the majority, not the dissent
  assert.equal(entry.treatments[0].by.name, "State v. Witt");
  assert.equal(entry.citingRead, 2);
  // The report a lawyer reads: the standing first, then each treating decision with its sentence.
  const { citatorReport } = await import("../src/citator.ts");
  const report = citatorReport(entry, lib.name);
  assert.match(report, /NEGATIVE TREATMENT/);
  assert.match(report, /NEGATIVE \(1 decision\)\n- State v\. Witt[^\n]*\n    "[^"]*no longer applies/);
  assert.match(citatorReport(await checkAuthority(collectAuthorities([{ ref: 1, text: "See Smith v. Jones, 999 N.J. 999 (2020)." }])[0], lib), lib.name), /no decision was found at this citation/);
  // A second build reads nothing: every step is kept.
  opened.length = 0;
  await buildLibrary({ dir, snapshot: "2026-09-30", courts: ["nj"], open: (f) => { opened.push(f); return drip(FILES[f]); } });
  assert.deepEqual(opened, []);
});

test("a citation the library does not hold goes to the live service when there is one", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ls-lib-"));
  await buildLibrary({ dir, snapshot: "2026-09-30", courts: ["nj"], open: (f) => drip(FILES[f], 64) });
  const live = { name: "live", lookup: async () => [{ id: "9", name: "New v. Case", court: "N.J.", text: "x" }], citing: async () => [] };
  const lib = await librarySource(dir, live);
  assert.equal((await lib.lookup(260, "N.J.", 1))[0].name, "New v. Case");
  assert.equal((await lib.lookup(223, "N.J.", 409))[0].name, "State v. Witt");
});

test("the newest snapshot is the latest month-end the service has", async () => {
  const have = new Set(["2026-09-30"]);
  const f = (async (url: string) => new Response(null, { status: have.has(String(url).match(/courts-(.+)\.csv/)![1]) ? 200 : 404 })) as typeof fetch;
  assert.equal(await latestSnapshot(f, new Date("2026-12-06T00:00:00Z")), "2026-09-30");
});

test("an annotated section: decisions that construe it, grouped by element, highest court first", async () => {
  const { annotateSection, annotationText, sectionNeedle } = await import("../src/annotate.ts");
  assert.equal(sectionNeedle("N.J.S.A. 59:4-2"), "59:4-2");
  assert.equal(sectionNeedle("42 U.S.C. § 1983"), "§ 1983");
  const files = { ...FILES,
    courts: csv(["id", "citation_string", "short_name"], [["nj", "N.J.", ""], ["njsuperctappdiv", "N.J. Super. Ct. App. Div.", ""]]),
    dockets: csv(["id", "court_id"], [["10", "nj"], ["11", "njsuperctappdiv"], ["12", "njsuperctappdiv"]]),
    "opinion-clusters": csv(["id", "case_name", "case_name_short", "case_name_full", "date_filed", "blocked", "docket_id"], [["100", "Polzo v. County of Essex", "", "", "2012-01-18", "f", "10"], ["101", "Massi v. Barr", "", "", "2024-07-01", "f", "11"], ["102", "Other v. Town", "", "", "2020-01-01", "f", "12"]]),
    citations: csv(["id", "volume", "reporter", "page", "type", "cluster_id"], [["1", "209", "N.J.", "51", "2", "100"]]),
    opinions: csv(["id", "plain_text", "html_with_citations", "html", "html_lawbox", "html_columbia", "xml_harvard", "html_anon_2020", "cluster_id"], [
      ["1", "Under N.J.S.A. 59:4-2 the plaintiff must show constructive notice of the pothole. N.J.S.A. 59:4-2 also requires palpably unreasonable conduct. We apply N.J.S.A. 59:4-2 here.", "", "", "", "", "", "", "100"],
      ["2", "Prior complaints may establish notice under N.J.S.A. 59:4-2. See N.J.S.A. 59:4-2. The panel reads N.J.S.A. 59:4-2 broadly.", "", "", "", "", "", "", "101"],
      ["3", "This case concerns N.J.S.A. 59:4-20 and N.J.S.A. 59:4-2.1 only.", "", "", "", "", "", "", "102"]]),
    "citation-map": csv(["id", "depth", "cited_opinion_id", "citing_opinion_id"], []),
  };
  const dir = await mkdtemp(join(tmpdir(), "ls-lib-"));
  await buildLibrary({ dir, snapshot: "2026-09-30", courts: ["nj", "njsuperctappdiv"], open: (f) => drip(files[f], 50) });
  const a = await annotateSection(await librarySource(dir), "N.J.S.A. 59:4-2", { terms: ["notice", "palpably unreasonable"] });
  assert.equal(a.decisions, 2); // 59:4-20 and 59:4-2.1 are other sections
  assert.deepEqual(a.leading.map((c) => c.name), ["Polzo v. County of Essex", "Massi v. Barr"]);
  assert.deepEqual(a.groups[0].cases.map((c) => c.name), ["Polzo v. County of Essex", "Massi v. Barr"]);
  assert.deepEqual(a.groups[1].cases.map((c) => c.name), ["Polzo v. County of Essex"]);
  assert.match(a.groups[1].cases[0].passages[0], /palpably unreasonable/);
  assert.match(annotationText(a), /209 N\.J\. 51/);

  // Topic search over the same library: the index is built with it.
  const lib = await librarySource(dir);
  assert.equal(lib.searchable, true);
  const plain = await lib.find("What must a plaintiff show about notice of a pothole?");
  assert.equal(plain.results[0].decision.name, "Polzo v. County of Essex");
  assert.match(plain.results[0].passage, /constructive notice of the pothole/);
  assert.equal(plain.results[0].published, true);
  // Connectors: "notice" within five words of "complaints" is only in the Appellate Division case; ! is a root expander.
  assert.deepEqual((await lib.find("notic! /5 complaint!")).results.map((r) => r.decision.name), ["Massi v. Barr"]);
  assert.deepEqual((await lib.find('notice & "palpably unreasonable"')).results.map((r) => r.decision.name), ["Polzo v. County of Essex"]);
  assert.deepEqual((await lib.find("notice % pothole")).results.map((r) => r.decision.name), ["Massi v. Barr"]);
  assert.deepEqual((await lib.find("notice", { courts: ["njsuperctappdiv"] })).results.map((r) => r.decision.name), ["Massi v. Barr"]);
  // A question no decision answers in full falls back to any of its words, and says so.
  const loose = await lib.find("bicycle pothole shoulder");
  assert.equal(loose.matched, "any");
  assert.equal(loose.results[0].decision.name, "Polzo v. County of Essex");
  await assert.rejects(lib.find("the of and"), /too common/);
  assert.deepEqual((await lib.search("pothole notice", {})).map((o) => o.name), ["Polzo v. County of Essex", "Massi v. Barr"]); // all terms first, then any

  // The Word panel's "Find me authority": the selected sentence in, ranked cites with a passage and a citator flag out.
  const http = await import("node:http");
  const { createHandler } = await import("../src/server.ts");
  const server = http.createServer(createHandler(dir, { source: lib })).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    assert.equal((await (await fetch(`${base}/api/capabilities`)).json()).find, true);
    const res = await (await fetch(`${base}/api/find`, { method: "POST", body: JSON.stringify({ text: "The plaintiff must show constructive notice of the pothole.", published: true }) })).json();
    assert.deepEqual(res.results.map((r: { cite: string }) => r.cite), ["Polzo v. County of Essex, 209 N.J. 51 (2012)"]);
    assert.match(res.results[0].passage, /constructive notice/);
    const all = await (await fetch(`${base}/api/find`, { method: "POST", body: JSON.stringify({ text: "notice complaints" }) })).json();
    assert.ok(all.results.some((r: { cite: string; published: boolean }) => r.cite === "Massi v. Barr (App. Div. Jul 1, 2024)" && !r.published), JSON.stringify(all.results.map((r: { cite: string }) => r.cite)));
    assert.equal((await fetch(`${base}/api/find`, { method: "POST", body: JSON.stringify({ text: " " }) })).status, 400);
    // A selected citation gets the treatment report instead of a search.
    const rep = await (await fetch(`${base}/api/find`, { method: "POST", body: JSON.stringify({ text: "209 N.J. 51" }) })).json();
    assert.match(rep.report, /Polzo v\. County of Essex, 209 N\.J\. 51/);
    assert.match(rep.report, /No citing decisions on file|Cited; no treatment/);
  } finally { server.close(); }
});

test("connectors read in the order research services use", async () => {
  const { toQuery } = await import("../src/search.ts");
  assert.equal(toQuery('pothole /p "palpably unreasonable"').match, 'NEAR("pothole" "palpably unreasonable", 75)');
  assert.equal(toQuery("notice knowledge /s dangerous & shoulder").match, '(NEAR("notice" "dangerous", 25) OR NEAR("knowledge" "dangerous", 25)) AND "shoulder"');
  assert.equal(toQuery("immun! % design").match, '("immun"*) NOT ("design")');
  assert.equal(toQuery("Is a county liable for a pothole on the shoulder?").match, '"county" AND "liable" AND "pothole" AND "shoulder"');
});
