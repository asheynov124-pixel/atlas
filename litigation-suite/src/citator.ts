// A citator built on open case-law data. For each authority it reads the later opinions that cite it and
// reports how they treated it, always with the sentence that proves the point. A signal with no quotation is
// never shown: the lawyer sees the words, not a coloured flag.
import { z } from "zod";
import type { Authority } from "./authorities.ts";
import { findQuotes } from "./authorities.ts";
import { type ModelProvider, quoteAppears } from "./model.ts";

export interface Opinion { id: string; name: string; cite?: string; court: string; year?: number; text: string; url?: string }

export interface AuthoritySource {
  readonly name: string;
  /** Opinions published at this reporter citation. Usually one; empty when the citation does not exist. */
  lookup(volume: number, reporter: string, page: number): Promise<Opinion[]>;
  /** Later opinions that cite this one, newest first, with their text. */
  citing(op: Opinion, limit: number): Promise<Opinion[]>;
}

export type TreatmentKind = "negative" | "caution" | "positive" | "cited";
export interface Treatment { kind: TreatmentKind; signal: string; quote: string; by: { name: string; cite?: string; court: string; year?: number; url?: string }; reviewed?: "model" }
export interface CitatorEntry { key: string; name?: string; found: boolean; nameMismatch?: string; treatments: Treatment[]; status: TreatmentKind | "not-found" | "no-citing-cases"; citingRead: number }

const SIGNALS: [TreatmentKind, RegExp, string][] = [
  ["negative", /\boverrul(?:ed|es|ing|e)\b/i, "overruled"],
  ["negative", /\babrogat(?:ed|es|ing|ion)\b/i, "abrogated"],
  ["negative", /\bsuperseded\b/i, "superseded"],
  ["negative", /\bdisapprov(?:ed|es|ing|al)\b/i, "disapproved"],
  ["negative", /\bno longer (?:good law|controlling|viable|valid)\b/i, "no longer good law"],
  ["negative", /\bdeclin(?:e|ed|es|ing) to follow\b/i, "declined to follow"],
  ["negative", /\brev(?:'d|ersed)\b/i, "reversed"],
  ["negative", /\bvacat(?:ed|ing)\b/i, "vacated"],
  ["caution", /\bdistinguish(?:ed|es|ing|able)?\b/i, "distinguished"],
  ["caution", /\bcritici[sz](?:ed|es|ing|m)\b/i, "criticized"],
  ["caution", /\blimit(?:ed|s|ing) (?:to|by|its|the holding)\b/i, "limited"],
  ["caution", /\bquestion(?:ed|ing)\b/i, "questioned"],
  ["caution", /\bbut see\b/i, "but see"],
  ["caution", /\bmodif(?:ied|ying)\b/i, "modified"],
  ["positive", /\bfollow(?:ed|ing|s)?\b/i, "followed"],
  ["positive", /\breaffirm(?:ed|s|ing)?\b/i, "reaffirmed"],
  ["positive", /\badopt(?:ed|s|ing)?\b/i, "adopted"],
  ["positive", /\b(?:relied|rely(?:ing)?) (?:up)?on\b/i, "relied on"],
  ["positive", /\baff(?:'d|irmed)\b/i, "affirmed"],
  ["positive", /\bas (?:we|the court) (?:held|explained|stated|said|recognized) in\b/i, "held in"],
];
const RANK: Record<TreatmentKind, number> = { negative: 0, caution: 1, positive: 2, cited: 3 };

/** Split into sentences without breaking on the periods inside citations and abbreviations. */
export function sentences(text: string): string[] {
  const flat = text.replace(/\s+/g, " ");
  const out: string[] = [];
  let start = 0;
  for (const m of flat.matchAll(/[.?!]["”’)]?\s+(?=[A-Z“"(])/g)) {
    const before = flat.slice(Math.max(0, m.index! - 12), m.index! + 1);
    // Not a sentence end: "v.", single capitals, reporter and court abbreviations, "Id."
    if (/(?:\bv|\b[A-Z][a-z']{0,4}|\b(?:Inc|Co|Corp|Ltd|No|Div|Super|App|Supp|Cir|Ct|Ed|Stat|Ann|Civ|Evid|Rev|Dep't|Dept|Cf|Mr|Ms|Dr|Jr|Sr|Twp|Cty|Bd|Ass'n|Bros|Ins|Mfg|Hosp|Auth|Educ|e\.g|i\.e|n|p|pp|[A-Z]\.[A-Z]|[0-9]d))\.$/.test(before)) continue;
    out.push(flat.slice(start, m.index! + m[0].length).trim());
    start = m.index! + m[0].length;
  }
  if (start < flat.length) out.push(flat.slice(start).trim());
  return out.filter(Boolean);
}

const lastName = (name?: string) => name?.split(/\s+v\.\s+/)[0].replace(/^(In re|Matter of|In the Matter of|Estate of|State|United States)\s*/i, "").split(/[\s,]+/).filter((w) => /^[A-Z]/.test(w))[0];

/** Every sentence in a later opinion that mentions the cited case, classified by the treatment words in it. */
export function treatmentsIn(citing: Opinion, target: { volume: number; reporter: string; page: number; name?: string }): Treatment[] {
  const rep = target.reporter.replace(/[.\s]+/g, "\\.?\\s?");
  const byCite = new RegExp(`\\b${target.volume}\\s+${rep}\\s+(?:${target.page}\\b|at\\s+\\d)`, "i");
  const party = lastName(target.name);
  const byName = party && party.length > 3 ? new RegExp(`\\b${party.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b(?:,?\\s+supra|\\s+(?:court|held|rule|standard|test|doctrine))`, "i") : undefined;
  const by = { name: citing.name, cite: citing.cite, court: citing.court, year: citing.year, url: citing.url };
  const out: Treatment[] = [];
  const all = sentences(citing.text);
  all.forEach((s, i) => {
    if (!byCite.test(s) && !(byName && byName.test(s))) return;
    // A signal counts when it sits in the same sentence as the citation; the previous sentence is checked for "we overrule" set-ups.
    let window = s;
    let hit = SIGNALS.find(([, re]) => re.test(s));
    if (!hit && s.length < 80 && i > 0) { window = `${all[i - 1]} ${s}`; hit = SIGNALS.find(([, re]) => re.test(window)); if (!hit) window = s; }
    out.push({ kind: hit ? hit[0] : "cited", signal: hit ? hit[2] : "cited", quote: window.length > 700 ? window.slice(0, 700) + "…" : window, by });
  });
  return out;
}

const Verdict = z.object({ items: z.array(z.object({ index: z.number().int(), directedAtTarget: z.boolean(), kind: z.enum(["negative", "caution", "positive", "cited"]), signal: z.string() })) });

/** Ask the model whether each flagged sentence really treats the target case that way, or is talking about another case. */
async function reviewWithModel(model: ModelProvider, target: string, ts: Treatment[]): Promise<Treatment[]> {
  const flagged = ts.map((t, index) => ({ t, index })).filter((x) => x.t.kind === "negative" || x.t.kind === "caution");
  if (!flagged.length) return ts;
  const res = await model.json({
    schema: Verdict,
    system: "You review citator signals for a litigator. For each passage from a later opinion, decide how that opinion treats the TARGET case only. Treatment words aimed at a different case (for example a subsequent-history note attached to another citation) do not count against the target. Classify: negative (overruled, abrogated, superseded, reversed, disapproved, not followed), caution (distinguished, criticized, limited, questioned), positive (followed, adopted, relied on), or cited (mentioned without evaluation). Answer for every index given.",
    user: `TARGET: ${target}\n\n${flagged.map((x) => `[${x.index}] ${x.t.by.name}: "${x.t.quote}"`).join("\n\n")}`,
  });
  const byIndex = new Map(res.items.map((i) => [i.index, i]));
  return ts.map((t, i) => {
    const v = byIndex.get(i);
    if (!v) return t;
    return v.directedAtTarget ? { ...t, kind: v.kind, signal: v.signal || t.signal, reviewed: "model" } : { ...t, kind: "cited", signal: `"${t.signal}" refers to another case`, reviewed: "model" };
  });
}

export interface CitatorOptions { limit?: number; model?: ModelProvider }

/** Check one authority: does it exist, does the name match, and how have later courts treated it. */
export async function checkAuthority(a: Authority, source: AuthoritySource, opts: CitatorOptions = {}): Promise<CitatorEntry> {
  const base = { key: a.key, name: a.name };
  if (a.kind !== "case" || a.volume === undefined || !a.reporter || a.page === undefined) return { ...base, found: false, treatments: [], status: "not-found", citingRead: 0 };
  const hits = await source.lookup(a.volume, a.reporter, a.page);
  if (!hits.length) return { ...base, found: false, treatments: [], status: "not-found", citingRead: 0 };
  const op = hits[0];
  const want = lastName(a.name)?.toLowerCase();
  const nameMismatch = want && !hits.some((h) => h.name.toLowerCase().includes(want)) ? op.name : undefined;
  const citing = await source.citing(op, opts.limit ?? 40);
  let treatments = citing.flatMap((c) => treatmentsIn(c, { volume: a.volume!, reporter: a.reporter!, page: a.page!, name: op.name }));
  if (opts.model) treatments = await reviewWithModel(opts.model, `${op.name}, ${a.key}`, treatments);
  treatments.sort((x, y) => RANK[x.kind] - RANK[y.kind] || (y.by.year ?? 0) - (x.by.year ?? 0));
  const status = !citing.length ? "no-citing-cases" : treatments.length ? treatments[0].kind : "cited";
  return { ...base, name: a.name ?? op.name, found: true, nameMismatch, treatments, status, citingRead: citing.length };
}

export interface QuoteCheck { quote: string; key: string; name?: string; result: "verified" | "not-in-opinion" | "authority-not-found" }

/** Confirm that each quotation in the brief appears in the opinion it is attributed to. */
export async function checkQuotes(text: string, source: AuthoritySource): Promise<QuoteCheck[]> {
  const cache = new Map<string, Opinion[]>();
  const out: QuoteCheck[] = [];
  for (const q of findQuotes(text)) {
    const m = q.key.match(/^(\d+)\s+(.+?)\s+(\d+)$/);
    if (!m) continue;
    if (!cache.has(q.key)) cache.set(q.key, await source.lookup(+m[1], m[2], +m[3]));
    const ops = cache.get(q.key)!;
    out.push({ ...q, result: !ops.length ? "authority-not-found" : ops.some((o) => quoteAppears(q.quote, o.text)) ? "verified" : "not-in-opinion" });
  }
  return out;
}

/** CourtListener (Free Law Project) as the case-law source. Needs an API token in COURTLISTENER_TOKEN. Only citations and public opinions travel; no client material is sent. */
export function courtListener(token: string, fetchFn: typeof fetch = fetch, base = "https://www.courtlistener.com/api/rest/v4"): AuthoritySource & { search(query: string, opts: { courts?: string[]; limit?: number }): Promise<Opinion[]> } {
  const headers = { Authorization: `Token ${token}` };
  const get = async (url: string) => {
    const r = await fetchFn(url, { headers });
    if (!r.ok) throw new Error(`CourtListener ${r.status} for ${url.split("?")[0]}`);
    return r.json() as Promise<any>;
  };
  const strip = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;/g, "’").replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  const opinionsOf = async (cluster: any): Promise<string> => {
    const list = await get(`${base}/opinions/?cluster=${cluster.id}&fields=plain_text,html_with_citations,type`);
    return (list.results as any[]).map((o) => o.plain_text || strip(o.html_with_citations ?? "")).join("\n\n");
  };
  const row = async (r: any): Promise<Opinion> => ({
    id: String(r.cluster_id), name: r.caseName, cite: r.citation?.[0], court: r.court_citation_string || r.court || "", year: r.dateFiled ? +r.dateFiled.slice(0, 4) : undefined,
    text: await opinionsOf({ id: r.cluster_id }), url: r.absolute_url ? `https://www.courtlistener.com${r.absolute_url}` : undefined,
  });
  return {
    name: "courtlistener",
    async lookup(volume, reporter, page) {
      const r = await fetchFn(`${base}/citation-lookup/`, { method: "POST", headers: { ...headers, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ volume: String(volume), reporter, page: String(page) }) });
      if (!r.ok) throw new Error(`CourtListener ${r.status} on citation lookup`);
      const hits = (await r.json()) as any[];
      const clusters = hits.flatMap((h) => (h.status === 200 ? h.clusters : []));
      return Promise.all(clusters.map(async (c: any) => ({
        id: String(c.id), name: c.case_name, cite: `${volume} ${reporter} ${page}`, court: c.docket?.court_id ?? "", year: c.date_filed ? +c.date_filed.slice(0, 4) : undefined,
        text: await opinionsOf(c), url: c.absolute_url ? `https://www.courtlistener.com${c.absolute_url}` : undefined,
      })));
    },
    async search(query, opts) {
      const court = opts.courts?.length ? `&court=${encodeURIComponent(opts.courts.join(" "))}` : "";
      const found = await get(`${base}/search/?type=o&q=${encodeURIComponent(query)}${court}`);
      return Promise.all((found.results as any[]).slice(0, opts.limit ?? 12).map(row));
    },
    async citing(op, limit) {
      const subs = await get(`${base}/opinions/?cluster=${op.id}&fields=id`);
      const ids = (subs.results as any[]).map((o) => o.id);
      if (!ids.length) return [];
      const found = await get(`${base}/search/?type=o&order_by=${encodeURIComponent("dateFiled desc")}&q=${encodeURIComponent(`cites:(${ids.join(" OR ")})`)}`);
      return Promise.all((found.results as any[]).slice(0, limit).map(row));
    },
  };
}
