// Captures the exact requests the AI features send for a matter ("dump"), or replays saved answers through the guards ("replay").
// Usage: tsx scripts/ai-capture.ts dump|replay <matter dir> <work dir>
import { writeFile, readFile } from "node:fs/promises";
import { z } from "zod";
import { checkDocument } from "../src/check.ts";
import { compareWithModel } from "../src/compare.ts";
import { digestDeposition, findImpeachment } from "../src/depo.ts";
import { readDocx } from "../src/docx.ts";
import { claimById } from "../src/elements.ts";
import type { ModelProvider } from "../src/model.ts";
import { indexMatter } from "../src/record.ts";
import { buildSumf } from "../src/sumf.ts";
const M = process.argv[3], OUT = process.argv[4];
const mode = process.argv[2];
const names = ["compare", "sumf", "digest", "impeach"]; let i = 0;
const model: ModelProvider = { name: mode === "dump" ? "dump" : "replay of a real model's answers", async json(req) {
  const n = names[i++];
  if (mode === "dump") { await writeFile(`${OUT}/${n}.request.json`, JSON.stringify({ system: req.system, user: req.user, answer_json_schema: z.toJSONSchema(req.schema) }, null, 2)); throw new Error("dumped"); }
  return req.schema.parse(JSON.parse(await readFile(`${OUT}/${n}.answer.json`, "utf8")));
} };
const record = await indexMatter(M), paras = await readDocx(`${M}/Plaintiff SUMF.docx`), depo = record[0];
const det = checkDocument(paras, record, { forum: "nj-state", mode: "sumf" });
const run = async (label: string, f: () => Promise<unknown>) => { try { console.log(`\n=== ${label} ===\n` + JSON.stringify(await f(), null, 1)); } catch (e) { console.log(`${label}: ${(e as Error).message}`); } };
await run("compare", async () => (await compareWithModel(paras, det, model)).map((f) => `¶${f.num} ${f.code}: ${f.message}`));
await run("sumf", () => buildSumf(record, claimById("tca-dangerous-condition")!, "Defendant Township moves for summary judgment: it had no actual or constructive notice of the raised sidewalk slab, its conduct was not palpably unreasonable, and plaintiff's notice of claim was late.", model));
await run("digest", () => digestDeposition(depo, model, "the defendant Township"));
await run("impeach", () => findImpeachment(depo, record, model));
