// Captures ("dump") or replays ("replay") the AI reading of a real statement of facts against its record, so a real
// model's answers can be run through the suite's guards without the suite holding a key.
// Usage: tsx scripts/ai-compare-capture.ts dump|replay <matter dir> <statement file> <work dir>
import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { checkDocument } from "../src/check.ts";
import { compareWithModel } from "../src/compare.ts";
import type { ModelProvider } from "../src/model.ts";
import { indexMatter } from "../src/record.ts";
import { readParas } from "../src/toa.ts";
const [mode, M, FILE, OUT] = process.argv.slice(2);
let i = 0;
const model: ModelProvider = { name: mode === "dump" ? "dump" : "replay of a real model's answers", async json(req) {
  const n = `compare-${i++}`;
  if (mode === "dump") { await writeFile(`${OUT}/${n}.request.json`, JSON.stringify({ system: req.system, user: req.user, answer_json_schema: z.toJSONSchema(req.schema) }, null, 2)); return { items: [] } as never; }
  return req.schema.parse(JSON.parse(await readFile(`${OUT}/${n}.answer.json`, "utf8")));
} };
const record = await indexMatter(M), paras = await readParas(FILE);
const det = checkDocument(paras, record, { forum: "dnj", mode: "sumf" });
try {
  const out = await compareWithModel(paras, det, model);
  const tally: Record<string, number> = {};
  for (const f of out) tally[f.code] = (tally[f.code] ?? 0) + 1;
  console.log(JSON.stringify(tally));
  for (const f of out.filter((x) => x.code !== "AI_SUPPORTS")) console.log(`¶${f.num} ${f.code}: ${f.message}${f.passage ? `\n    record: "${f.passage.slice(0, 300)}"` : ""}`);
} catch (e) { console.log(`${(e as Error).message}; ${i} request(s) written`); }
