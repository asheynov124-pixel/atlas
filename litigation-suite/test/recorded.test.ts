// Answers a real model gave to the suite's actual requests for the sample matter, recorded once and replayed here.
// They show what the AI layer adds over the deterministic screen, and that its output survives the guards.
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { makeSample } from "../scripts/make-sample.ts";
import { checkDocument } from "../src/check.ts";
import { compareWithModel } from "../src/compare.ts";
import { digestDeposition } from "../src/depo.ts";
import { readDocx } from "../src/docx.ts";
import { claimById } from "../src/elements.ts";
import type { ModelProvider } from "../src/model.ts";
import { indexMatter } from "../src/record.ts";
import { buildSumf } from "../src/sumf.ts";

const recorded = (name: string): ModelProvider => ({ name: "recorded", async json(req) { return req.schema.parse(JSON.parse(await readFile(new URL(`./fixtures/recorded-model/${name}.answer.json`, import.meta.url), "utf8"))); } });

test("recorded real-model run on the sample matter", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ls-rec-"));
  await makeSample(dir);
  const record = await indexMatter(dir), paras = await readDocx(join(dir, "Plaintiff SUMF.docx"));
  const det = checkDocument(paras, record, { forum: "nj-state", mode: "sumf" });
  const ai = await compareWithModel(paras, det, recorded("compare"));
  const code = (n: string) => ai.find((f) => f.num === n)?.code;
  // Paragraph 4 says the Township had complaints; the cited certification says it had none. The word screen passes it. The model does not.
  assert.ok(!det.some((f) => f.num === "4" && f.severity !== "info"));
  assert.equal(code("4"), "AI_CONTRADICTS");
  assert.equal(code("5"), "AI_CONTRADICTS");
  assert.equal(code("9"), "AI_SILENT");
  assert.equal(code("1"), "AI_SUPPORTS");
  assert.ok(!ai.some((f) => f.code === "AI_QUOTE_REJECTED"));

  const draft = await buildSumf(record, claimById("tca-dangerous-condition")!, "No notice; not palpably unreasonable; late notice of claim.", recorded("sumf"));
  assert.equal(draft.rejected.length, 0);
  assert.ok(draft.facts.length >= 12);
  assert.ok(draft.facts.some((f) => f.element === "dc-notice" && f.cite === "Ex. A at 44:13-14"));
  assert.equal(draft.gaps.length, 2);

  const digest = await digestDeposition(record[0], recorded("digest"), "the defendant Township");
  assert.ok(digest.length >= 4);
  assert.ok(digest.every((t) => t.quote));
});
