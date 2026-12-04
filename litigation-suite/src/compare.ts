// The AI half of Record Check: reads each statement of fact against the record passage it cites and says
// whether the passage supports it. The word-overlap screen cannot see a witness saying the opposite; this can.
// Every verdict must quote the record, and a quotation that is not really in the passage is thrown out.
import { z } from "zod";
import { type ModelProvider, quoteAppears } from "./model.ts";
import type { Finding, Para } from "./types.ts";

const Verdicts = z.object({
  items: z.array(z.object({
    para: z.number().int(),
    verdict: z.enum(["supports", "partly", "contradicts", "silent"]),
    quote: z.string().describe("The exact words of the record passage the verdict rests on. Empty only when the passage is silent."),
    why: z.string().describe("One plain sentence a judge's clerk would accept."),
  })),
});

const SYSTEM = `You check a statement of material facts against the motion record for a litigator. For each item you get a STATEMENT and the RECORD passage it cites. Decide whether the passage, read fairly and alone, establishes the statement:
- supports: every factual assertion in the statement is in the passage.
- partly: some assertions are there, others (a date, an amount, who knew what, a characterization) are not.
- contradicts: the passage says the opposite or materially conflicts.
- silent: the passage does not address the statement.
Watch for negations, hedges ("I think", "maybe"), questions by counsel that the witness did not adopt, and statements that turn testimony into a stronger claim than the witness made. Quote the record exactly; do not paraphrase inside the quote. Do not use outside knowledge.`;

/** Review every paragraph that has a located record passage. Returns findings to add to the deterministic ones. */
export async function compareWithModel(paras: Para[], findings: Finding[], model: ModelProvider, batch = 25): Promise<Finding[]> {
  const passages = new Map<number, string[]>();
  for (const f of findings) if (f.code === "PASSAGE" && f.passage) passages.set(f.para, [...(passages.get(f.para) ?? []), `[${f.cite}] ${f.passage}`]);
  const items = paras.filter((p) => passages.has(p.index)).map((p) => ({ para: p.index, num: p.num, statement: p.text, record: passages.get(p.index)!.join("\n") }));
  const out: Finding[] = [];
  for (let i = 0; i < items.length; i += batch) {
    const chunk = items.slice(i, i + batch);
    const res = await model.json({ schema: Verdicts, system: SYSTEM, user: chunk.map((c) => `ITEM ${c.para}\nSTATEMENT: ${c.statement}\nRECORD: ${c.record}`).join("\n\n---\n\n") });
    for (const c of chunk) {
      const v = res.items.find((x) => x.para === c.para);
      const at = { para: c.para, num: c.num, passage: c.record };
      if (!v) { out.push({ ...at, severity: "warn", code: "AI_NO_ANSWER", message: "The model returned no verdict for this paragraph. Check it by eye." }); continue; }
      if (v.verdict !== "silent" && !quoteAppears(v.quote, c.record)) {
        out.push({ ...at, severity: "warn", code: "AI_QUOTE_REJECTED", message: `The model's verdict ("${v.verdict}") rested on words that are not in the cited passage, so it was discarded. Check this paragraph by eye.` });
        continue;
      }
      if (v.verdict === "supports") out.push({ ...at, severity: "info", code: "AI_SUPPORTS", message: `Supported. Record: "${v.quote}"` });
      if (v.verdict === "partly") out.push({ ...at, severity: "warn", code: "AI_PARTLY", message: `Only partly supported: ${v.why} Record: "${v.quote}"` });
      if (v.verdict === "contradicts") out.push({ ...at, severity: "error", code: "AI_CONTRADICTS", message: `The cited passage cuts the other way: ${v.why} Record: "${v.quote}"` });
      if (v.verdict === "silent") out.push({ ...at, severity: "error", code: "AI_SILENT", message: `The cited passage does not address this statement: ${v.why}` });
    }
  }
  return out;
}
