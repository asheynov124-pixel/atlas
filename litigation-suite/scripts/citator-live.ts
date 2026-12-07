// Runs the treatment classifier over whole opinions fetched from the live case-law service (test/fixtures/citator-live.json).
// Unlike the excerpt benchmark, these are full opinions: hundreds of sentences, many other cases, many treatment words.
import { readFile } from "node:fs/promises";
import { treatmentsIn, type TreatmentKind } from "../src/citator.ts";

interface Item { target: { name: string; volume: number; reporter: string; page: number; year: number }; citing: { name: string; cite: string; court: string; year: number; url: string }; text: string; knownTreatment: TreatmentKind | null }
const RANK: Record<TreatmentKind, number> = { negative: 0, caution: 1, positive: 2, cited: 3 };

export async function runLive(file = new URL("../test/fixtures/citator-live.json", import.meta.url)) {
  const items = JSON.parse(await readFile(file, "utf8")) as Item[];
  return items.map((it) => {
    const ts = treatmentsIn({ id: "x", name: it.citing.name, court: it.citing.court, year: it.citing.year, text: it.text }, it.target).sort((a, b) => RANK[a.kind] - RANK[b.kind]);
    return { it, mentions: ts.length, worst: (ts[0]?.kind ?? "missed") as TreatmentKind | "missed", proof: ts[0]?.quote ?? "", signal: ts[0]?.signal ?? "" };
  });
}

if (process.argv[1]?.endsWith("citator-live.ts")) {
  const rows = await runLive();
  for (const r of rows) console.log(`${String(r.worst).padEnd(8)} ${r.it.knownTreatment ? `[known ${r.it.knownTreatment}] ` : ""}${r.it.target.name.split(",")[0]} <- ${r.it.citing.name} (${r.it.citing.year}), ${r.mentions} mention(s)${process.argv.includes("--proof") && r.worst !== "cited" ? `\n         ${r.signal}: ${r.proof.slice(0, 260)}` : ""}`);
  const known = rows.filter((r) => r.it.knownTreatment === "negative"), clean = rows.filter((r) => !r.it.knownTreatment);
  console.log(`\nKnown negative treatments caught: ${known.filter((r) => r.worst === "negative").length}/${known.length}. Ordinary citations wrongly flagged negative: ${clean.filter((r) => r.worst === "negative").length}/${clean.length}. Target not located: ${rows.filter((r) => r.worst === "missed").length}/${rows.length}.`);
}
