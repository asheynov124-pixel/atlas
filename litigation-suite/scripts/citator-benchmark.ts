// Measures the citator's deterministic treatment classifier against real opinions.
// Each fixture is a passage copied verbatim from a later opinion, with the treatment a lawyer would assign.
import { readFile } from "node:fs/promises";
import { treatmentsIn, type TreatmentKind } from "../src/citator.ts";

interface Item { target: { name: string; volume: number; reporter: string; page: number; year: number }; citing: { name: string; cite: string; court: string; year: number; url: string }; excerpt: string; expected: TreatmentKind; trap: boolean; note: string }
const RANK: Record<TreatmentKind, number> = { negative: 0, caution: 1, positive: 2, cited: 3 };

export async function runBenchmark(file = new URL("../test/fixtures/citator-benchmark.json", import.meta.url)) {
  const items = JSON.parse(await readFile(file, "utf8")) as Item[];
  const rows = items.map((it) => {
    const ts = treatmentsIn({ id: "x", name: it.citing.name, court: it.citing.court, year: it.citing.year, text: it.excerpt }, it.target);
    const got: TreatmentKind | "missed" = ts.length ? ts.sort((a, b) => RANK[a.kind] - RANK[b.kind])[0].kind : "missed";
    return { it, got, ok: got === it.expected };
  });
  const neg = rows.filter((r) => r.it.expected === "negative");
  const flaggedNeg = rows.filter((r) => r.got === "negative");
  return {
    rows, total: rows.length, correct: rows.filter((r) => r.ok).length,
    negativeRecall: neg.length ? neg.filter((r) => r.got === "negative").length / neg.length : 1,
    negativePrecision: flaggedNeg.length ? flaggedNeg.filter((r) => r.it.expected === "negative").length / flaggedNeg.length : 1,
    missedMention: rows.filter((r) => r.got === "missed").length,
    trapsFooled: rows.filter((r) => r.it.trap && r.got === "negative").length, traps: rows.filter((r) => r.it.trap).length,
  };
}

if (process.argv[1]?.endsWith("citator-benchmark.ts")) {
  const b = await runBenchmark();
  for (const r of b.rows) console.log(`${r.ok ? "ok  " : "MISS"} expected ${r.it.expected.padEnd(8)} got ${String(r.got).padEnd(8)} ${r.it.target.name} <- ${r.it.citing.name}${r.it.trap ? " [trap]" : ""}`);
  console.log(`\n${b.correct}/${b.total} labels matched. Negative treatment: recall ${(b.negativeRecall * 100).toFixed(0)}%, precision ${(b.negativePrecision * 100).toFixed(0)}%. Mentions not located: ${b.missedMention}. Traps that fooled it: ${b.trapsFooled}/${b.traps}.`);
}
