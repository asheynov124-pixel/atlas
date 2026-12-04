// Runs one AI step on a matter with a stand-in model that answers from files, so a real model's answers can be put
// through the suite's guards without the suite holding a key. A request with no answer file yet is written out and
// the run stops there; answer it and run again.
// Usage: tsx scripts/ai-step-capture.ts digest|impeach <matter dir> <exhibit label> <work dir> ["<whose side>"]
//        tsx scripts/ai-step-capture.ts chart <matter dir> <claim id> <work dir> "<whose side>"
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { digestDeposition, findImpeachment } from "../src/depo.ts";
import type { ModelProvider } from "../src/model.ts";
import { claimById } from "../src/elements.ts";
import { indexMatter } from "../src/record.ts";
import { loadPdf, markTranscript, readMarks } from "../src/pdfwork.ts";
import { proofChart } from "../src/trial.ts";
const [step, M, LABEL, OUT, SIDE = "the plaintiffs"] = process.argv.slice(2);
await mkdir(OUT, { recursive: true });
let i = 0, asked = 0;
const waiting: string[] = []; // a digest writes out every unanswered pass at once, so they can be answered together
class Waiting extends Error {}
const model: ModelProvider = { name: "replay of a real model's answers", async json(req) {
  const n = `${OUT}/${step}-${i++}`; asked++;
  if (!existsSync(`${n}.answer.json`)) { await writeFile(`${n}.request.json`, JSON.stringify({ system: req.system, user: req.user, answer_json_schema: z.toJSONSchema(req.schema) }, null, 2)); waiting.push(`${n}.request.json`); if (step === "digest") return { topics: [] } as never; throw new Waiting(""); }
  return req.schema.parse(JSON.parse(await readFile(`${n}.answer.json`, "utf8")));
} };
const record = await indexMatter(M), doc = record.find((d) => d.label === LABEL)!;
if (!doc && step !== "chart") throw new Error(`No exhibit ${LABEL}`);
try {
  if (step === "chart") { const rows = await proofChart(claimById(LABEL) ?? (() => { throw new Error(`No claim ${LABEL}`); })(), record, SIDE, model); for (const r of rows) { console.log(`${r.element} [${r.assessment}] ${r.note}`); for (const e of r.evidence) console.log(`    ${e.cite} (${e.witness}): ${e.what}`); } }
  else if (step === "digest") { const t = await digestDeposition(doc, model, SIDE); console.log(`${asked} request(s); ${t.length} topics kept`); for (const x of t) console.log(`${x.cite} [${x.helps}] ${x.title}${x.quote ? ` :: "${x.quote.slice(0, 120)}"` : " :: (no quote)"}`);
    if (!waiting.length && doc.file.toLowerCase().endsWith(".pdf")) { const m = await markTranscript(doc, t, await loadPdf(doc.file)); await writeFile(`${OUT}/marked.pdf`, m.pdf); const back = await readMarks(m.pdf); console.log(`marked.pdf: ${back.bookmarks.length} bookmarks, ${back.highlights.length} highlights read back; ${m.placed} of ${m.quoted} quotations placed on their page`); } }
  else { const c = await findImpeachment(doc, record.filter((d) => d !== doc), model); console.log(`${asked} request(s); ${c.length} conflicts kept`); for (const x of c) console.log(`${x.testimony.cite} "${x.testimony.quote.slice(0, 140)}"\n  vs ${x.other.cite} "${x.other.quote.slice(0, 140)}"\n  ${x.why}`); }
} catch (e) { if (!(e instanceof Waiting)) throw e; }
if (waiting.length) console.log(`Needs an answer: ${waiting.join(", ")}`);
