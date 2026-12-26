#!/usr/bin/env node
import { agencyAppealTimeline, checkAppellateBrief } from "./appeal.ts";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { checkForm, collectAuthorities } from "./authorities.ts";
import { checkBrief } from "./brief.ts";
import { checkPremises, expertDepoTopics, screenExpertReport } from "./experts.ts";
import { graph } from "./graph.ts";
import { chargeDocx, limineDocx, spotLimineIssues } from "./limine.ts";
import { amendmentsSince, compareVersions, mapStatute, readStatute, statuteHistory } from "./statute.ts";
import { assessCase, assessmentText, ladTimeline, tcaTimeline } from "./strategy.ts";
import { checkDocument, checkResponse, summarize } from "./check.ts";
import { checkAuthority, checkQuotes, citatorReport, liveSource } from "./citator.ts";
import { compareWithModel } from "./compare.ts";
import { digestDeposition, findImpeachment, indexTranscript, searchTranscript } from "./depo.ts";
import { checkPrivilegeLog, checkResponses, DEADLINES, deadlinesFor, deficiencyLetter, parseCsv } from "./discovery.ts";
import { CLAIMS, claimById } from "./elements.ts";
import { providerFromEnv, type ModelProvider } from "./model.ts";
import { batesIndex, batesStamp, loadPdf, markTranscript } from "./pdfwork.ts";
import { indexMatter } from "./record.ts";
import { buildLibrary, indexLibrary, libraryDir, libraryMeta, librarySource, openBulk, snapshotToBuild } from "./library.ts";
import { annotateSection, annotationText } from "./annotate.ts";
import { claimMapDocx, claimMapText, mapClaims } from "./claimmap.ts";
import { firstSet, firstSetDocx, firstSetText, forumOf } from "./firstset.ts";
import { answerDocx, answerShell, answerText } from "./answer.ts";
import { citeFor } from "./search.ts";
import { VOICE_NOTE } from "./voice.ts";
import { memoText, researchMemo } from "./research.ts";
import { draftResponse } from "./respond.ts";
import { buildSumf, sumfDocx } from "./sumf.ts";
import { authoritiesOf, filedStamp, readParas, toaDocx } from "./toa.ts";
import { chronology, chronologyDocx, exhibitListDocx, proofChart, proofChartDocx } from "./trial.ts";
import type { Finding, Forum } from "./types.ts";

const USAGE = `Litigation Suite. Commands marked [AI] need a model in the firm's cloud (LS_MODEL_PROVIDER); [CL] needs COURTLISTENER_TOKEN.

Summary judgment
  check <statement-or-brief.docx> --matter <dir> [--brief] [--ai]     Verify every record cite; --ai reads each statement against its passage [AI]
  respond <movant.docx> --matter <dir> -o <out.docx>                   Shell of a responding statement with the record quoted
  check-response <movant.docx> <response.docx> --matter <dir>          Every paragraph answered, every dispute cited
  sumf --matter <dir> --claim <id> --position "<text>" -o <out.docx>   Draft the statement of facts from the record [AI]
  claims                                                               List the element maps
Authorities
  authorities <brief.pdf|docx> [-o <toa.docx>] [--citator]             Citation-form screen and table of authorities; --citator checks existence, quotations and treatment [CL]
  research "<question>" --position "<text>"                            Cited memo, adverse authority first [AI][CL]
  library build|status [--snapshot yyyy-mm-dd]                         Keep NJ, D.N.J., Third Circuit and U.S. Supreme Court decisions on this computer (one long download; no request limits after)
  brief-check <brief.docx> --matter <dir> [--reply] [--pages N]        Structure, length, uncited facts, points without authority
  statute map <file.txt>                                               Subsections, defined terms, cross-references, shall/may, exceptions
  statute diff <old.txt> <new.txt>                                     What an amendment added, removed, reworded or renumbered
  statute history "<source note>" [--since <year>]                     Laws that enacted and amended a section; which postdate the claim
  citator "<209 N.J. 51>" [--limit n]   Treatment report for one case: negative, caution and following decisions, each with the sentence that shows it
  find "<question or terms>" [--courts nj,njsuperctappdiv] [--since 2010] [--limit n] [--citator]   Ranked authority from the library; plain English or connectors (/5 /s /p & % ! "phrase")
  statute cases "<cite>" [--terms "notice,palpably unreasonable"] [--citator]   Every decision construing a section, by element, highest court first (needs the library)
  statute read <file.txt> --cite "<cite>" --facts "<facts>"            Text-first reading against the facts [AI]
Strategy
  tca-timeline --accrual <date> [--notice <date>] [--received <date>] [--suit <date>] [--late-motion <date>]
  lad-timeline --accrual <date of last act> [--suit <date>]
  notebook --matter <dir> [--party "Defendant Township"] [--ai --side "the defendant Township"]                Case notebook from the record: chronology, exhibit list, in limine issues, deposition index, expert screens
  depo-prep --matter <dir> --witness "Dana Rivera"                     Deposition preparation: exhibits that name the witness, foundation, passages to confront, elements to cover
  appeal-timeline --served yyyy-mm-dd [--filed yyyy-mm-dd]             Appeal from a state agency's final decision: the 45 days, the outside date, the standard
  appeal-check <appellate-brief.docx>                                   Appellate Division brief: point headings say where the ruling is, required parts, standard of review
  map <complaint.pdf|docx> [-o map.docx] [--filed yyyy-mm-dd] [--accrual yyyy-mm-dd] [--leading]   Claim and defense map: each count's elements, where the complaint alleges them, the gaps, defenses, deadlines; --leading adds the leading case per element (needs the library)
  answer <complaint.pdf|docx> [-o answer.docx] [--party "the Township"]  Answer shell: a response line for every numbered paragraph (repeats and statements of law filled in, the rest left to decide) and the separate defenses from the claim map
  assess --matter <dir> --claim <id> --side "<whose case>" --posture "<where the case stands>"   Candid case assessment [AI]
Discovery
  expert screen|premises|topics <exhibit label> --matter <dir>         Net-opinion and Rule 26 screen; premises tested against the record [AI]; deposition topics
  sync "<drive location>" --matter <dir>                               Copy a SharePoint / OneDrive matter folder down (signs in with the firm's Microsoft 365)
  deadline --event <yyyy-mm-dd> [--ids rogs,rfp,rfa,msj-file,msj-opp,msj-reply] [--holidays d1,d2]
  requests <complaint.pdf|docx> [-o first-set.docx]                    First set drafted from the complaint: contention interrogatories and document requests keyed to its paragraphs, weakest elements first, and a deposition outline
  responses <responses.docx> --kind rogs|rfp [-o <letter.docx>]        Screen written responses; draft the deficiency letter
  privlog <log.csv> [--attorneys a,b] [--inside domain1,domain2]       Screen a privilege log
  bates <file.pdf>... --prefix <TWP> [--start 1] [--legend TEXT] -o <dir>
  depo index|search|digest|impeach <exhibit label> --matter <dir> [--q "<phrase>"] [--side "<whose case>"]   digest and impeach are [AI]; digest writes bookmarks and highlights into marked/
Trial
  chronology --matter <dir> [-o <out.docx>]
  exhibit-list --matter <dir> --party <name> -o <out.docx>
  proof-chart --matter <dir> --claim <id> --side "<whose case>" -o <out.docx>   [AI]
  limine --matter <dir> [--party <name> -o <out.docx>]                 Evidence that usually draws a motion in limine, with cites
  charge --claim <id> --party <name> -o <out.docx>                     Requests to charge and verdict-sheet questions from the element map
  index --matter <dir>

Common: --forum nj-state|dnj (default nj-state)   --json`;

const MARK = { error: "ERROR", warn: "CHECK", info: "ok   " };
function print(findings: Finding[], json: boolean, label = (f: Finding) => `¶${f.num ?? `(text ${f.para + 1})`}`) {
  if (json) return console.log(JSON.stringify({ summary: summarize(findings), findings }, null, 2));
  for (const f of findings) {
    if (f.code === "PASSAGE") continue;
    console.log(`${MARK[f.severity]}  ${label(f)}  ${f.message}`);
    if (f.passage && !f.code.startsWith("AI_")) console.log(`       record: "${f.passage.slice(0, 220)}${f.passage.length > 220 ? "…" : ""}"`);
  }
}
const tally = (f: Finding[]) => { const s = summarize(f); return `${s.errors} errors, ${s.warnings} to check by eye`; };

async function needModel(): Promise<ModelProvider> {
  const m = await providerFromEnv();
  if (!m) throw new Error("This command needs an AI model. Set LS_MODEL_PROVIDER to foundry or bedrock (a deployment in the firm's own cloud account). Nothing was sent anywhere.");
  console.error(`Using ${m.name}. Record text is sent to that deployment and nowhere else.`);
  return m;
}
async function needSource() {
  const t = process.env.COURTLISTENER_TOKEN, live = t ? liveSource(t) : undefined;
  // The library on this computer answers first; the live service covers what it does not hold.
  if (await libraryMeta()) { const lib = await librarySource(libraryDir(), live); console.error(`Case law: ${lib.name}.`); return lib; }
  if (!live) throw new Error("This command reads case law. Either build the library on this computer (library build) or set COURTLISTENER_TOKEN (free account at courtlistener.com). Only citations and search terms are sent, never client documents.");
  return live;
}

async function main() {
  const { values: v, positionals } = parseArgs({ allowPositionals: true, options: { snapshot: { type: "string" }, terms: { type: "string" }, limit: { type: "string" },
    matter: { type: "string" }, courts: { type: "string" }, filed: { type: "string" }, served: { type: "string" }, witness: { type: "string" }, accrual: { type: "string" }, leading: { type: "boolean" }, since: { type: "string" }, forum: { type: "string", default: "nj-state" }, brief: { type: "boolean" }, json: { type: "boolean" }, out: { type: "string", short: "o" }, ai: { type: "boolean" },
    citator: { type: "boolean" }, claim: { type: "string" }, position: { type: "string" }, side: { type: "string" }, party: { type: "string" }, event: { type: "string" }, ids: { type: "string" }, holidays: { type: "string" },
    kind: { type: "string" }, attorneys: { type: "string" }, inside: { type: "string" }, prefix: { type: "string" }, start: { type: "string" }, legend: { type: "string" }, q: { type: "string" }, reply: { type: "boolean" }, pages: { type: "string" }, cite: { type: "string" }, facts: { type: "string" }, notice: { type: "string" }, received: { type: "string" }, suit: { type: "string" }, "late-motion": { type: "string" }, posture: { type: "string" }, help: { type: "boolean", short: "h" },
  } });
  const [cmd, a, b] = positionals;
  const forum = v.forum as Forum;
  const json = !!v.json;
  const fail = (msg?: string): never => { console.error(msg ? `${msg}\n\n${USAGE}` : USAGE); process.exit(2); };
  if (!cmd || v.help || !["nj-state", "dnj"].includes(forum)) fail();
  const matter = async () => indexMatter(v.matter ?? fail("--matter <dir> is required for this command."));
  const claim = () => claimById(v.claim ?? "") ?? fail(`--claim must be one of: ${CLAIMS.map((c) => c.id).join(", ")}`);
  const save = async (buf: Uint8Array) => { await writeFile(v.out ?? fail("-o <file> is required."), buf); console.log(`Wrote ${v.out}`); };

  // The filing date: the one given, or the one the court stamped on the complaint.
  const filing = async (file: string) => { if (v.filed) return { filed: v.filed }; const s = await filedStamp(file); return { filed: s?.date, filedFrom: s?.court }; };

  switch (cmd) {
    case "index": for (const d of await matter()) console.log(`Ex. ${d.label}  ${d.title}  (${d.kind}, pages ${d.pages[0]?.n}-${d.pages.at(-1)?.n})`); break;
    case "claims": for (const c of CLAIMS) { console.log(`\n${c.id}: ${c.name}`); for (const e of [...c.elements, ...c.defenses]) console.log(`  [${e.id}] ${e.text}\n      ${e.authority}${e.checked ? "" : "  (unverified)"}`); } break;
    case "check": {
      const paras = await readParas(a ?? fail()), record = await matter();
      let f = checkDocument(paras, record, { forum, mode: v.brief ? "brief" : "sumf" });
      if (v.ai) f = [...f, ...await compareWithModel(paras, f, await needModel())];
      print(f, json);
      if (!json) console.log(`\n${summarize(f).citesVerified} record cites located, ${tally(f)}.`);
      process.exitCode = summarize(f).errors ? 1 : 0; break;
    }
    case "respond": await save(await draftResponse(await readParas(a ?? fail()), await matter(), forum)); break;
    case "check-response": { const f = checkResponse(await readParas(a ?? fail()), await readParas(b ?? fail()), await matter(), forum); print(f, json); if (!json) console.log(`\n${tally(f)}.`); process.exitCode = summarize(f).errors ? 1 : 0; break; }
    case "sumf": {
      const c = claim(), draft = await buildSumf(await matter(), c, v.position ?? fail("--position is required."), await needModel());
      await save(await sumfDocx(draft, c, forum));
      console.log(`${draft.facts.length} facts verified against the record, ${draft.rejected.length} proposals rejected, ${draft.gaps.length} elements without support.`); break;
    }
    case "authorities": {
      const { units, refLabel, auths } = await authoritiesOf(a ?? fail());
      const form = checkForm(units, forum);
      if (json && !v.citator) { console.log(JSON.stringify({ authorities: auths, form }, null, 2)); break; }
      console.log(`${auths.length} authorities: ${["case", "statute", "rule", "regulation", "unpublished"].map((k) => `${auths.filter((x) => x.kind === k).length} ${k}`).join(", ")}.\n`);
      print(form.filter((f) => f.severity !== "info" || !json), false, (f) => `${refLabel.toLowerCase()} ${f.para}`);
      if (v.out) await save(await toaDocx(auths, refLabel));
      if (v.citator) {
        const source = await needSource(), model = await providerFromEnv();
        console.log(`\nCitator (${source.name}${model ? `, signals reviewed by ${model.name}` : ", signals unreviewed: treatment words near a citation may refer to a neighbouring case"})`);
        for (const au of auths.filter((x) => x.kind === "case")) {
          const e = await checkAuthority(au, source, { model });
          const head = { "not-found": "NOT FOUND ", negative: "NEGATIVE  ", caution: "CAUTION   ", positive: "ok        ", cited: "ok        ", "no-citing-cases": "ok (uncited)" }[e.status];
          console.log(`${head} ${au.display}${e.nameMismatch ? `\n           name on that page is "${e.nameMismatch}"` : ""}`);
          for (const t of e.treatments.filter((x) => x.kind === "negative" || x.kind === "caution").slice(0, 4)) console.log(`           ${t.signal}: ${t.by.name} (${t.by.court} ${t.by.year ?? ""})\n           "${t.quote}"${t.by.url ? `\n           ${t.by.url}` : ""}`);
        }
        const quotes = await checkQuotes(units.map((u) => u.text).join("\n"), source);
        for (const q of quotes.filter((x) => x.result !== "verified")) console.log(`QUOTE     "${q.quote.slice(0, 90)}…" is ${q.result === "not-in-opinion" ? "not in" : "attributed to an authority that could not be found:"} ${q.name ?? q.key}`);
        console.log(`${quotes.filter((x) => x.result === "verified").length} of ${quotes.length} quotations verified against the opinions.`);
      }
      break;
    }
    case "library": {
      if (a === "status") { const m = await libraryMeta(); console.log(m ? `${m.clusters.toLocaleString()} decisions, ${m.edges.toLocaleString()} citing links, through ${m.snapshot}, in ${libraryDir()}` : "No library on this computer yet. Run: library build"); break; }
      if (a === "index") { console.error("Indexing every decision for topic search. On a full library this takes a while and can be run again."); console.log(`${(await indexLibrary(libraryDir(), (l) => console.error(l))).toLocaleString()} decisions indexed.`); break; }
      if (a !== "build") fail("library build | library index | library status");
      const snapshot = v.snapshot ?? await snapshotToBuild();
      console.error(`Building from Free Law Project's ${snapshot} files into ${libraryDir()}. About 63 GB is downloaded and read as it arrives; only the kept decisions are stored. Expect several hours. It can be stopped and run again: finished steps are kept.`);
      const m = await buildLibrary({ snapshot, open: openBulk(snapshot), log: (l) => console.error(l) });
      console.log(`${m.clusters.toLocaleString()} decisions and ${m.edges.toLocaleString()} citing links kept, through ${m.snapshot}.`);
      break;
    }
    case "citator": {
      // One citation in, the full treatment report out: the offline answer to "is this still good law?"
      const [au] = collectAuthorities([{ ref: 0, text: `See Case v. Case, ${a ?? fail('Give the citation in quotes, e.g. citator "209 N.J. 51"')} (2000).` }]).filter((x) => x.kind === "case");
      if (!au) fail(`"${a}" was not read as a reporter citation. Write it as volume, reporter, page: 209 N.J. 51.`);
      const source = await needSource();
      const e = await checkAuthority({ ...au, name: undefined }, source, { limit: v.limit ? +v.limit : undefined });
      console.log(json ? JSON.stringify(e, null, 2) : citatorReport(e, source.name));
      break;
    }
    case "find": {
      if (!(await libraryMeta())) fail("find reads the case-law library on this computer. Run: library build");
      const lib = await librarySource(libraryDir());
      const r = await lib.find(a ?? fail('Give a question or search terms in quotes, e.g. find "pothole /p \\"palpably unreasonable\\""'), { courts: v.courts?.split(","), limit: v.limit ? +v.limit : undefined, after: v.since ? +v.since : undefined });
      if (json) { console.log(JSON.stringify({ ...r, results: r.results.map((x) => ({ ...x, decision: { ...x.decision, text: undefined } })) }, null, 2)); break; }
      console.log(`${r.total.toLocaleString()} decisions match${r.matched === "any" ? " at least one term (too few had them all)" : r.matched === "all" ? " every term" : ""}. Best ${r.results.length}:\n`);
      for (const [i, x] of r.results.entries()) {
        let flag = "";
        if (v.citator && x.decision.cite) { const m = x.decision.cite.match(/^(\d+)\s+(.+?)\s+(\d+)$/); if (m) { const e = await checkAuthority({ kind: "case", key: x.decision.cite, display: x.decision.cite, name: x.decision.name, volume: +m[1], reporter: m[2], page: +m[3], refs: [], pinpoints: [] }, lib); const t = e.treatments[0]; if (t && (e.status === "negative" || e.status === "caution")) flag = `  ** ${e.status === "negative" ? "NEGATIVE: " : ""}${t.signal} — ${t.by.name} (${[t.by.court, t.by.year].filter(Boolean).join(" ")}) **`; } }
        console.log(`${i + 1}. ${x.decision.name}${x.decision.cite ? `, ${x.decision.cite}` : ""} (${x.decision.court} ${x.date.slice(0, 4)})${x.published ? "" : "  [unpublished]"}${flag}\n     "${x.passage}"${x.voice ? `\n     ${VOICE_NOTE[x.voice]}` : ""}\n     ${x.decision.url}`);
      }
      break;
    }
    case "research": { const m = await researchMemo(a ?? fail(), v.position ?? fail("--position is required."), await needSource(), await needModel()); console.log(json ? JSON.stringify(m, null, 2) : memoText(m)); break; }
    case "deadline": {
      const ids = (v.ids ?? DEADLINES[forum].map((r) => r.id).join(",")).split(",");
      for (const d of deadlinesFor(forum, v.event ?? fail("--event <yyyy-mm-dd> is required."), ids, v.holidays?.split(","))) console.log(`${d.due}  ${d.label} (${d.days} days ${d.before ? "before" : "after"}; ${d.rule})${d.note ? `\n            ${d.note}` : ""}`);
      console.log("\nCourt orders, consent extensions and the court's holiday list control. Pass --holidays to account for them."); break;
    }
    case "responses": {
      const kind = v.kind === "rogs" || v.kind === "rfp" ? v.kind : fail("--kind rogs|rfp is required.");
      const f = checkResponses(await readParas(a ?? fail()), forum, kind);
      print(f, json, (x) => (x.num ? `No. ${x.num}` : "General")); if (!json) console.log(`\n${tally(f)}.`);
      if (v.out) await save(await deficiencyLetter(f, forum, kind)); break;
    }
    case "privlog": {
      const f = checkPrivilegeLog(parseCsv(await readFile(a ?? fail(), "utf8")), { attorneys: v.attorneys?.split(","), insideDomains: v.inside?.split(",") });
      print(f, json, (x) => `entry ${x.num}`); if (!json) console.log(`\n${tally(f)}.`); break;
    }
    case "bates": {
      const files = positionals.slice(1); if (!files.length || !v.prefix || !v.out) fail("bates needs files, --prefix and -o <dir>.");
      const { results } = await batesStamp(await Promise.all(files.map(async (f) => ({ name: basename(f), data: await loadPdf(f) }))), { prefix: v.prefix!, start: v.start ? +v.start : 1, legend: v.legend });
      await mkdir(v.out!, { recursive: true });
      for (const r of results) await writeFile(join(v.out!, r.file), r.pdf);
      await writeFile(join(v.out!, "production-index.csv"), batesIndex(results));
      console.log(batesIndex(results)); break;
    }
    case "depo": {
      const record = await matter();
      const doc = record.find((d) => d.label === (b ?? "").replace(/^ex(?:h(?:ibit)?)?\.?\s*/i, "").toUpperCase()) ?? fail("Name the transcript by exhibit label, e.g. depo index A --matter <dir>.");
      if (a === "index") { const ix = indexTranscript(doc); console.log(json ? JSON.stringify(ix, null, 2) : [`Objections: ${ix.objections.map((o) => `${o.page}:${o.line}`).join(", ") || "none"}`, `Instructions not to answer: ${ix.instructions.map((o) => `${o.page}:${o.line}`).join(", ") || "none"}`, `Exhibits marked: ${ix.exhibitsMarked.map((o) => `${o.exhibit} at ${o.page}:${o.line}`).join(", ") || "none"}`].join("\n")); }
      else if (a === "search") for (const h of searchTranscript(doc, v.q ?? fail("--q is required."))) console.log(`${h.page}:${h.line}  ${h.text}`);
      else if (a === "digest") {
        const topics = await digestDeposition(doc, await needModel(), v.side ?? fail("--side is required, e.g. \"the defendant Township\"."));
        for (const t of topics) console.log(`${t.cite}  [${t.helps}]  ${t.title}\n    ${t.summary}${t.quote ? `\n    "${t.quote}"` : ""}`);
        if (doc.file.toLowerCase().endsWith(".pdf")) {
          const { pdf } = await markTranscript(doc, topics, await loadPdf(doc.file));
          const dir = join(v.matter!, "marked"); await mkdir(dir, { recursive: true });
          await writeFile(join(dir, basename(doc.file)), pdf);
          console.log(`\nBookmarks and highlights written to ${join(dir, basename(doc.file))}. Open it in Acrobat.`);
        }
      } else if (a === "impeach") for (const c of await findImpeachment(doc, record, await needModel())) console.log(`${c.testimony.cite}: "${c.testimony.quote}"\n  vs ${c.other.cite}: "${c.other.quote}"\n  ${c.why}\n`);
      else fail();
      break;
    }
    case "chronology": { const ev = chronology(await matter()); if (v.out) await save(await chronologyDocx(ev)); else for (const e of ev) console.log(`${e.date}  ${e.text}  [${e.cite}]`); break; }
    case "exhibit-list": await save(await exhibitListDocx(await matter(), v.party ?? fail("--party is required."))); break;
    case "proof-chart": { const c = claim(); await save(await proofChartDocx(await proofChart(c, await matter(), v.side ?? fail("--side is required."), await needModel()), c)); break; }
    case "brief-check": { const f = checkBrief(await readParas(a ?? fail()), await matter(), forum, { reply: v.reply, pages: v.pages ? +v.pages : undefined }); print(f, json, (x) => `paragraph ${x.para + 1}`); if (!json) console.log(`\n${tally(f)}.`); break; }
    case "statute": {
      if (a === "cases") {
        if (!(await libraryMeta())) fail("statute cases reads the case-law library on this computer. Run: library build");
        const lib = await librarySource(libraryDir());
        const note = await annotateSection(lib, b ?? fail('Give the section in quotes, e.g. "N.J.S.A. 59:4-2".'), { terms: v.terms?.split(","), limit: v.limit ? +v.limit : undefined });
        // Each decision shown is run through the citator, which is free of limits when it reads from the library.
        const flags = new Map<string, string>();
        if (v.citator) for (const c of new Map([...note.leading, ...note.groups.flatMap((g) => g.cases)].filter((c) => c.cite).map((c) => [c.cite!, c])).values()) {
          const m = c.cite!.match(/^(\d+)\s+(.+?)\s+(\d+)$/); if (!m) continue;
          const e = await checkAuthority({ kind: "case", key: c.cite!, display: c.cite!, name: c.name, volume: +m[1], reporter: m[2], page: +m[3], refs: [], pinpoints: [] }, lib);
          const t = e.treatments[0], who = t && `${t.by.name} (${[t.by.court, t.by.year].filter(Boolean).join(" ")})`;
          if (e.status === "negative") flags.set(c.cite!, `NEGATIVE: ${t.signal} — ${who}`); else if (e.status === "caution") flags.set(c.cite!, `${t.signal} in ${who}`);
        }
        console.log(json ? JSON.stringify(note, null, 2) : annotationText(note, flags)); break;
      }
      if (a === "history") { const all = statuteHistory(b ?? fail('Give the source note in quotes, e.g. "L.1972, c.45; amended 2025, c.29".')); for (const e of all) console.log(`${e.kind.padEnd(8)} L.${e.year}, c.${e.chapter}${e.section ? `, s.${e.section}` : ""}${e.effective ? ` (eff. ${e.effective})` : ""}`); if (v.since) { const late = amendmentsSince(b!, +v.since); console.log(late.length ? `\n${late.length} change(s) in or after ${v.since}: confirm which version governs a claim that arose then.` : `\nNo change in or after ${v.since}.`); } break; }
      const text = await readFile(b ?? fail("Give the statute text as a .txt file."), "utf8");
      if (a === "map") { const m = mapStatute(text); console.log(json ? JSON.stringify(m, null, 2) : [`Subsections: ${m.subsections.map((x) => x.path || "(opening)").join(", ")}`, `Defined terms: ${m.definitions.map((d) => `"${d.term}" (${d.path || "opening"})`).join("; ") || "none"}`, `Cross-references: ${m.crossRefs.join("; ") || "none"}`, `Commands: ${m.mandatory.map((x) => `${x.word} (${x.path || "opening"})`).join(", ") || "none"}`, `Exceptions:\n${m.exceptions.map((x) => `  ${x.path || "(opening)"}: ${x.text}`).join("\n") || "  none"}`].join("\n")); }
      else if (a === "diff") for (const c of compareVersions(text, await readFile(positionals[3] ?? fail("statute diff needs two files."), "utf8"))) console.log(`${c.kind.toUpperCase()}  ${c.path}${c.before ? `\n  was: ${c.before}` : ""}${c.after ? `\n  now: ${c.after}` : ""}`);
      else if (a === "read") { const r = await readStatute(v.cite ?? fail("--cite is required."), text, v.facts ?? fail("--facts is required."), await needModel()); console.log(json ? JSON.stringify(r, null, 2) : [`PLAIN MEANING\n${r.plainMeaning}`, `ELEMENTS\n${r.elements.map((e) => `- ${e.element}: "${e.quote}"`).join("\n")}`, `AMBIGUITIES\n${r.ambiguities.map((x) => `- "${x.words}"\n  A: ${x.readingA}\n  B: ${x.readingB}\n  Canons: ${x.canons}`).join("\n") || "None found."}`, `APPLICATION\n${r.application}`, `${r.dropped} point(s) dropped because the quoted words are not in the statute.`].join("\n\n")); }
      else fail();
      break;
    }
    case "tca-timeline": print(tcaTimeline({ accrual: v.accrual ?? fail("--accrual is required."), noticeServed: v.notice, noticeReceived: v.received, suitFiled: v.suit, lateNoticeMotion: v["late-motion"] }), json, () => ""); break;
    case "notebook": { const { buildNotebook } = await import("./notebook.ts"); const nb = await buildNotebook(v.matter ?? fail("--matter is required."), await matter(), forum, v.party ?? "Defendant"); console.log(`Case notebook written to ${nb.dir}\n${nb.summary.map((x) => `- ${x}`).join("\n")}\nFiles: ${nb.files.join(", ")}`); if (v.ai) { const { buildAiNotebook } = await import("./notebook.ts"); const ai = await buildAiNotebook(v.matter!, await matter(), forum, await needModel(), v.side ?? fail("--side is required with --ai, e.g. \"the defendant Township\"."), (l) => console.error(l)); console.log(`${ai.summary.map((x) => `- ${x}`).join("\n")}\nFiles: ${ai.files.join(", ")}`); } break; }
    case "depo-prep": { const { prepareWitness } = await import("./depoprep.ts"); const w = await prepareWitness(v.matter ?? fail("--matter is required."), v.witness ?? fail("--witness is required: the name of the person to be deposed."), await matter(), forum); console.log(json ? JSON.stringify(w, null, 2) : `${w.exhibits.length} exhibit(s) name ${w.witness}; ${w.said.length} passage(s) from other testimony; ${w.topics.length} element(s) to cover.\nSaved: ${w.file}${w.kept ? `\nYou had edited the last one; it is kept as "${w.kept}".` : ""}`); break; }
    case "appeal-timeline": print(agencyAppealTimeline({ served: v.served ?? fail("--served is required: the date the agency's decision was served."), filed: v.filed }), json, () => ""); break;
    case "appeal-check": print(checkAppellateBrief(await readParas(a ?? fail())), json, () => ""); break;
    case "lad-timeline": print(ladTimeline(v.accrual ?? fail("--accrual is required."), v.suit), json, () => ""); break;
    case "map": {
      // The claim and defense map for a new matter, from the complaint alone. With the library, each element gets its leading case.
      const paras = await readParas(a ?? fail("Give the complaint: map <complaint.pdf|docx>"));
      const lib = v.leading && (await libraryMeta()) ? await librarySource(libraryDir()) : undefined;
      if (v.leading && !lib?.searchable) fail("--leading reads the case-law library on this computer. Run: library build");
      const m = await mapClaims(paras, { ...await filing(a!), accrual: v.accrual, lead: lib && (async (el) => {
        // The element's own words, searched among published New Jersey decisions; the citator then checks the winner.
        const found = (await lib.find(el.text, { limit: 12, courts: forum === "dnj" ? undefined : ["nj", "njsuperctappdiv"] }).catch(() => undefined))?.results.filter((x) => x.published) ?? [];
        // A leading case is one that states the rule itself, not one that repeats what a party or another court said.
        const r = found.find((x) => !x.voice);
        if (!r) return undefined;
        const c = r.decision.cite?.match(/^(\d+)\s+(.+?)\s+(\d+)$/);
        const e = c ? await checkAuthority({ kind: "case", key: r.decision.cite!, display: r.decision.cite!, name: r.decision.name, volume: +c[1], reporter: c[2], page: +c[3], refs: [], pinpoints: [] }, lib) : undefined;
        const t = e && (e.status === "negative" || e.status === "caution") ? e.treatments[0] : undefined;
        return { cite: citeFor(r.decision, r.date), passage: r.passage, url: r.decision.url, flag: t ? `${e!.status === "negative" ? "NEGATIVE: " : ""}${t.signal} — ${t.by.name} (${[t.by.court, t.by.year].filter(Boolean).join(" ")})` : undefined };
      }) || undefined });
      if (v.out) await save(await claimMapDocx(m)); else console.log(json ? JSON.stringify(m, null, 2) : claimMapText(m));
      break;
    }
    case "answer": {
      // The answer's frame: a response line per numbered paragraph, the easy ones filled in, and the separate defenses from the claim map.
      const paras = await readParas(a ?? fail("Give the complaint: answer <complaint.pdf|docx>"));
      const s = answerShell(paras, await mapClaims(paras, { ...await filing(a!), accrual: v.accrual }), forum === "dnj" ? "dnj" : forumOf(paras), v.party ?? "Defendant");
      if (v.out) await save(await answerDocx(s)); else console.log(json ? JSON.stringify(s, null, 2) : answerText(s));
      break;
    }
    case "requests": {
      // The first set of discovery from the complaint: contention interrogatories, document requests and a deposition outline.
      const paras = await readParas(a ?? fail("Give the complaint: requests <complaint.pdf|docx>"));
      const s = firstSet(await mapClaims(paras, { ...await filing(a!), accrual: v.accrual }), forum === "dnj" ? "dnj" : forumOf(paras));
      if (v.out) await save(await firstSetDocx(s)); else console.log(json ? JSON.stringify(s, null, 2) : firstSetText(s));
      break;
    }
    case "assess": { const c = claim(), record = await matter(), model = await needModel(), side = v.side ?? fail("--side is required."); const a2 = await assessCase(c, await proofChart(c, record, side, model), side, v.posture ?? fail("--posture is required."), model); console.log(json ? JSON.stringify(a2, null, 2) : assessmentText(a2, c)); break; }
    case "expert": {
      const record = await matter();
      const doc = record.find((d) => d.label === (b ?? "").replace(/^ex(?:h(?:ibit)?)?\.?\s*/i, "").toUpperCase()) ?? fail("Name the report by exhibit label, e.g. expert screen D --matter <dir>.");
      const screen = screenExpertReport(doc.pages, forum);
      if (a === "screen") { print(screen, json, (x) => (x.para ? `page ${x.para}` : "report")); if (!json) console.log(`\n${tally(screen)}.`); }
      else if (a === "premises" || a === "topics") {
        const model = await providerFromEnv();
        const prem = model ? await checkPremises(doc, record, model) : [];
        if (a === "premises") { if (!model) await needModel(); for (const p of prem) console.log(`${p.status.toUpperCase()}  ${p.reportCite}: "${p.assumed}"${p.recordCite ? `\n  ${p.recordCite}: "${p.record}"` : ""}\n  ${p.why}`); }
        else expertDepoTopics(screen, prem).forEach((t, i) => console.log(`${i + 1}. ${t}`));
      } else fail();
      break;
    }
    case "sync": {
      const { LS_TENANT, LS_CLIENT_ID, GRAPH_TOKEN } = process.env;
      const t = GRAPH_TOKEN ?? (LS_TENANT && LS_CLIENT_ID ? (await (await import("./auth.ts")).deviceCodeSignIn({ tenant: LS_TENANT, clientId: LS_CLIENT_ID }, ["Files.Read.All", "Sites.Read.All"], (m) => console.error(m))).accessToken : fail("sync needs the firm's Microsoft 365 sign-in: set LS_TENANT and LS_CLIENT_ID (you will be shown a code to enter at microsoft.com/devicelogin), or supply GRAPH_TOKEN."));
      const r = await graph({ token: t }).pull(a ?? fail(), v.matter ?? fail("--matter <dir> is required.")); console.log(`Downloaded ${r.downloaded.length} (${r.downloaded.join(", ") || "none"}); ${r.skipped.length} already current.`); break; }
    case "limine": { const spots = spotLimineIssues(await matter()); if (v.out) await save(await limineDocx(spots, v.party ?? fail("--party is required."))); else for (const s of spots) console.log(`${s.issue} (${s.rule})  ${s.cite}\n  "${s.text}"`); break; }
    case "charge": await save(await chargeDocx(claim(), v.party ?? fail("--party is required."))); break;
    default: fail(`Unknown command "${cmd}".`);
  }
}
main().catch((e) => { console.error(e.message); process.exit(1); });
