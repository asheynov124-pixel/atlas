#!/usr/bin/env node
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { checkDocument, checkResponse, summarize } from "./check.ts";
import { readDocx } from "./docx.ts";
import { indexMatter } from "./record.ts";
import { draftResponse } from "./respond.ts";
import type { Finding, Forum } from "./types.ts";

const USAGE = `Usage:
  check <statement-or-brief.docx> --matter <folder> [--brief] [--forum nj-state|dnj] [--json]
      Verify every record cite against the exhibits in the matter folder.
  respond <movant-statement.docx> --matter <folder> -o <out.docx> [--forum ...]
      Draft the shell of a responding statement, with the cited record quoted for each paragraph.
  check-response <movant.docx> <response.docx> --matter <folder> [--forum ...]
      Confirm every movant paragraph is answered and every dispute cites the record.
  index --matter <folder>
      List the exhibits found and how they were read.`;

function print(findings: Finding[], json: boolean) {
  if (json) return console.log(JSON.stringify({ summary: summarize(findings), findings }, null, 2));
  const mark = { error: "ERROR", warn: "CHECK", info: "ok   " };
  for (const f of findings) {
    if (f.code === "PASSAGE") continue;
    console.log(`${mark[f.severity]}  ¶${f.num ?? `(text ${f.para + 1})`}  ${f.message}`);
    if (f.passage) console.log(`       record: "${f.passage.slice(0, 220)}${f.passage.length > 220 ? "…" : ""}"`);
  }
  const s = summarize(findings);
  console.log(`\n${s.citesVerified} record cites located, ${s.errors} errors, ${s.warnings} to check by eye.`);
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { matter: { type: "string" }, forum: { type: "string", default: "nj-state" }, brief: { type: "boolean" }, json: { type: "boolean" }, out: { type: "string", short: "o" } } });
  const [cmd, a, b] = positionals;
  const forum = values.forum as Forum;
  if (!cmd || !values.matter || !["nj-state", "dnj"].includes(forum)) { console.error(USAGE); process.exit(2); }
  const record = await indexMatter(values.matter);
  if (cmd === "index") {
    for (const d of record) console.log(`Ex. ${d.label}  ${d.title}  (${d.kind}, pages ${d.pages[0]?.n}-${d.pages.at(-1)?.n})`);
  } else if (cmd === "check" && a) {
    const f = checkDocument(await readDocx(a), record, { forum, mode: values.brief ? "brief" : "sumf" });
    print(f, !!values.json);
    process.exitCode = summarize(f).errors ? 1 : 0;
  } else if (cmd === "respond" && a && values.out) {
    await writeFile(values.out, await draftResponse(await readDocx(a), record, forum));
    console.log(`Wrote ${values.out}`);
  } else if (cmd === "check-response" && a && b) {
    const f = checkResponse(await readDocx(a), await readDocx(b), record, forum);
    print(f, !!values.json);
    process.exitCode = summarize(f).errors ? 1 : 0;
  } else { console.error(USAGE); process.exit(2); }
}
main().catch((e) => { console.error(e.message); process.exit(1); });
