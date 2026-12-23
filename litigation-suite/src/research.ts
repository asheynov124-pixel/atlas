// Research memos that cannot cite a case they have not read. The model is given only opinions retrieved from
// the case-law source; every quotation in its answer is checked against the opinion it is attributed to, and
// each authority relied on is run through the citator before the memo is returned.
import { z } from "zod";
import { checkAuthority, type AuthoritySource, type CitatorEntry, type Opinion } from "./citator.ts";
import { type ModelProvider, quoteAppears } from "./model.ts";

export interface SearchableSource extends AuthoritySource { search(query: string, opts: { courts?: string[]; limit?: number }): Promise<Opinion[]> }

/** CourtListener court ids for the three benches this practice appears before, plus the U.S. Supreme Court. */
export const NJ_COURTS = ["nj", "njsuperctappdiv", "njd", "ca3", "scotus"];

const Memo = z.object({
  shortAnswer: z.string(),
  points: z.array(z.object({
    proposition: z.string(), caseId: z.string().describe("The id of the opinion relied on, exactly as given."),
    quote: z.string().describe("The exact words of that opinion that support the proposition."), adverse: z.boolean().describe("True if this authority cuts against the client's position."),
  })),
  openQuestions: z.array(z.string()).describe("What the retrieved opinions do not answer."),
});

export interface MemoPoint { proposition: string; authority: string; quote: string; adverse: boolean; url?: string; citator?: CitatorEntry["status"] }
export interface ResearchMemo { question: string; shortAnswer: string; adverse: MemoPoint[]; supporting: MemoPoint[]; dropped: number; openQuestions: string[]; read: number }

export async function researchMemo(question: string, position: string, source: SearchableSource, model: ModelProvider, opts: { courts?: string[]; limit?: number } = {}): Promise<ResearchMemo> {
  const found = await source.search(question, { courts: opts.courts ?? NJ_COURTS, limit: opts.limit ?? 12 });
  const res = await model.json({
    schema: Memo,
    system: "You write research memos for a New Jersey litigator. Answer only from the opinions supplied; if they do not answer the question, say so. For each proposition name the opinion by its id and quote the supporting words exactly. Report authority against the client's position as carefully as authority for it: counsel must know it before the adversary cites it. Prefer the New Jersey Supreme Court and the Third Circuit over lower courts, and recent over old. No string cites, no cases from memory.",
    user: `QUESTION: ${question}\nCLIENT'S POSITION: ${position}\n\n${found.map((o) => `### id=${o.id} | ${o.name}, ${o.cite ?? "no reporter cite"} (${o.court} ${o.year ?? ""})\n${o.text.slice(0, 60000)}`).join("\n\n")}`,
    maxTokens: 16000,
  });
  const byId = new Map(found.map((o) => [o.id, o]));
  const points: MemoPoint[] = [];
  let dropped = 0;
  const checked = new Map<string, CitatorEntry | undefined>();
  for (const p of res.points) {
    const op = byId.get(p.caseId);
    if (!op || !quoteAppears(p.quote, op.text)) { dropped++; continue; }
    const m = op.cite?.match(/^(\d+)\s+(.+?)\s+(\d+)$/);
    // Several points often rest on one case: check each authority once.
    const entry = !m ? undefined : checked.has(op.cite!) ? checked.get(op.cite!) : await checkAuthority({ kind: "case", key: op.cite!, display: op.cite!, name: op.name, volume: +m[1], reporter: m[2], page: +m[3], refs: [], pinpoints: [] }, source, { model });
    if (m) checked.set(op.cite!, entry);
    points.push({ proposition: p.proposition, authority: `${op.name}, ${op.cite ?? "unreported"} (${op.court} ${op.year ?? ""})`.replace(/\s+\)/, ")"), quote: p.quote.replace(/\s+/g, " ").trim(), adverse: p.adverse, url: op.url, citator: entry?.status });
  }
  return { question, shortAnswer: res.shortAnswer, adverse: points.filter((p) => p.adverse), supporting: points.filter((p) => !p.adverse), dropped, openQuestions: res.openQuestions, read: found.length };
}

export function memoText(m: ResearchMemo): string {
  const pt = (p: MemoPoint) => `- ${p.proposition}\n  ${p.authority}${p.citator === "negative" ? "  ** NEGATIVE TREATMENT: read the citator report before relying on this **" : p.citator === "caution" ? "  (treated with caution by a later court)" : ""}\n  "${p.quote}"${p.url ? `\n  ${p.url}` : ""}`;
  return [`QUESTION\n${m.question}`, `SHORT ANSWER\n${m.shortAnswer}`, `AUTHORITY AGAINST US\n${m.adverse.map(pt).join("\n") || "None found in the opinions read."}`, `AUTHORITY FOR US\n${m.supporting.map(pt).join("\n") || "None found in the opinions read."}`,
    `OPEN QUESTIONS\n${m.openQuestions.map((q) => `- ${q}`).join("\n") || "None."}`, `METHOD\nRead ${m.read} opinions from the case-law source. ${m.dropped} proposed point(s) were dropped because the quotation could not be found in the opinion cited. Every quotation above was matched against the opinion's text. This memo is a starting point: read the cases.`].join("\n\n");
}
