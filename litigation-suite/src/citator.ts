// A citator built on open case-law data. For each authority it reads the later opinions that cite it and
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
// reports how they treated it, always with the sentence that proves the point. A signal with no quotation is
// never shown: the lawyer sees the words, not a coloured flag.
import { z } from "zod";
import type { Authority } from "./authorities.ts";
import { findQuotes } from "./authorities.ts";
import { type ModelProvider, quoteAppears } from "./model.ts";
import { separateOpinions, voiceAt } from "./voice.ts";

export interface Opinion { id: string; name: string; cite?: string; court: string; year?: number; text: string; url?: string }

export interface AuthoritySource {
  readonly name: string;
  /** Opinions published at this reporter citation. Usually one; empty when the citation does not exist. */
  lookup(volume: number, reporter: string, page: number): Promise<Opinion[]>;
  /** Later opinions that cite this one, newest first, with their text. */
  citing(op: Opinion, limit: number): Promise<Opinion[]>;
  /** How many citing decisions to read when the caller sets no limit; a source with no request limits can afford more. */
  defaultLimit?: number;
}

export type TreatmentKind = "negative" | "caution" | "positive" | "cited";
export interface Treatment { kind: TreatmentKind; signal: string; quote: string; by: { name: string; cite?: string; court: string; year?: number; url?: string }; reviewed?: "model" }
export interface CitatorEntry { key: string; name?: string; found: boolean; nameMismatch?: string; treatments: Treatment[]; status: TreatmentKind | "not-found" | "no-citing-cases"; citingRead: number }

/** `aim` says where the treated case sits relative to the signal: "after" for active verbs ("we overrule X"), "before" for passives ("X is overruled"). */
type Aim = "after" | "before" | "either";
const SIGNALS: [TreatmentKind, RegExp, string, Aim][] = [
  // A court that asks whether to overrule and declines has reaffirmed. These are tested first.
  ["positive", /\b(?:declin\w+|refus\w+) to (?:overrule|overturn|abandon|reconsider|revisit)\b|\b(?:do|does|did|will) not (?:overrule|overturn|abandon)\b/i, "declined to overrule", "after"],
  // A party's request is not a holding: "the State argues that X should be overturned."
  ["cited", /\b(?:argu\w+|contend\w*|urg\w+|ask\w*|maintain\w*|insist\w*|submit\w*|request\w*|invit\w+)\b[^.;]{0,80}\b(?:should|must|ought to) be (?:overruled|overturned|abandoned|abrogated|reconsidered|rejected)\b|\b(?:dissent\w*|amic\w+)\b[^.;]{0,80}\b(?:overrul|overturn|abandon)/i, "asked to overrule", "either"],
  ["cited", /\bwhether (?:we|this court|the court|it) should (?:overrule|overturn|abandon|reconsider)\b|\b(?:asks?|urges?|invites?) (?:us|this court|the court) to (?:overrule|overturn|abandon|reconsider)\b/i, "asked to overrule", "after"],
  ["negative", /\b(?:is|are|was|were|must be|should be|has been|have been|been|hereby|now) (?:\w+ )?(?:overruled|abrogated|disapproved|repudiated|abandoned|overturned|superseded)\b/i, "overruled", "before"],
  ["negative", /\boverruled (?:on other grounds |in part )?(?:by|in)\b/i, "overruled by", "before"],
  ["negative", /\b(?:overrul(?:e|es|ed|ing)|overturn(?:s|ed|ing)?|abrogat(?:e|es|ed|ing)|disapprov(?:e|es|ed|ing)|repudiat(?:e|es|ed|ing)|abandon(?:s|ed|ing)?|jettison(?:s|ed)?)\b/i, "overruled", "after"],
  ["negative", /\b(?:contrary to this (?:finding|holding)|to the contrary) (?:is|are) rejected\b|\b(?:is|are|was|were) (?:hereby |expressly )?rejected\b|\bwashed away\b|\bwrongly decided\b|\begregiously wrong\b/i, "rejected", "before"],
  ["negative", /\bno longer (?:good law|controlling|viable|valid|applies|apply|be regarded|binding|the law|tenable|sound)\b|\bearned its retirement\b|\bbest forgotten\b/i, "no longer good law", "before"],
  ["negative", /\bsuperseded by (?:statute|rule|amendment)\b/i, "superseded", "before"],
  ["negative", /\b(?:declin\w+|refus\w+) to follow\b/i, "declined to follow", "after"],
  ["negative", /\brev(?:'d|ersed) (?:by|in|sub nom|on other grounds)\b|\bvacated (?:by|in|sub nom|on other grounds)\b/i, "reversed", "before"],
  ["caution", /\b(?:declin\w+|refus\w+) to (?:extend|apply)\b/i, "declined to extend", "after"],
  ["caution", /\bdistinguish(?:ed|es|ing|able)?\b/i, "distinguished", "either"],
  ["caution", /\bcritici[sz](?:ed|es|ing|m)\b|\bquestion(?:ed|ing|able)\b|\bcalled into (?:question|doubt)\b|\bdoubt(?:ed|ful)\b/i, "criticized", "either"],
  ["caution", /\blimit(?:ed|s|ing)? (?:to|by|its|the holding|it)\b|\b(?:reinforce|cabin|confine|narrow)\w* (?:its|the) (?:limits|reach|scope|holding)\b|\bbears little resemblance\b|\banomal(?:y|ous)\b|\bconfined to its facts\b/i, "limited", "either"],
  ["caution", /\bbut see\b|\bmodif(?:ied|ying)\b/i, "but see", "after"],
  ["positive", /\bfollow(?:ed|ing|s)?\b|\breaffirm(?:ed|s|ing)?\b|\badher(?:e|ed|es|ing)\b|\buphold(?:s|ing)?\b|\bupheld\b|\badopt(?:ed|s|ing)?\b|\b(?:relied|rely(?:ing)?) (?:up)?on\b/i, "followed", "either"],
  ["positive", /\b(?:return|adhere) to the (?:standard|rule|test|approach)\b|\bstandard set forth in\b|\bunderl(?:ie|ies|ying) our decision in\b|\bwe take from\b|\bappl(?:ies|y|ied) (?:equally|with (?:equal|full) force)\b|\bcontrols?\b|\bgoverns?\b|\bas (?:we|the court) (?:held|explained|stated|said|recognized) in\b|\bconsistent with\b|\baff(?:'d|irmed)\b/i, "applied", "either"],
];
const RANK: Record<TreatmentKind, number> = { negative: 0, caution: 1, positive: 2, cited: 3 };

/** Split into sentences without breaking on the periods inside citations and abbreviations. */
export function sentences(text: string): string[] {
  const flat = text.replace(/\s+/g, " ");
  const out: string[] = [];
  let start = 0;
  for (const m of flat.matchAll(/[.?!]["”’)]?\s+(?=[A-Z“"(])/g)) {
    const before = flat.slice(Math.max(0, m.index! - 12), m.index! + 1);
    // Not a sentence end: "v.", short capitalised abbreviations, reporter and court abbreviations, "Id."
    if (/(?:\bv|\b[A-Z][a-z']{0,4}|\b(?:Inc|Co|Corp|Ltd|No|Div|Super|App|Supp|Cir|Ct|Ed|Stat|Ann|Civ|Evid|Rev|Dep't|Dept|Cf|Mr|Ms|Dr|Jr|Sr|Twp|Cty|Bd|Ass'n|Bros|Ins|Mfg|Hosp|Auth|Educ|e\.g|i\.e|n|p|pp|[A-Z]\.[A-Z]|[0-9]d))\.$/.test(before) && !/\b(?:[a-z]+ed|law|it|so|them|facts)\.$/.test(before)) continue;
    out.push(flat.slice(start, m.index! + m[0].length).trim());
    start = m.index! + m[0].length;
  }
  if (start < flat.length) out.push(flat.slice(start).trim());
  return out.filter(Boolean);
}

const GENERIC = new Set("route street avenue road boulevard plaza center centre shopping mall associates associate club realty properties property management partners partnership fund foundation hospital medical university college home homes housing construction builders development motors auto sales supply stores store restaurant hotel casino police fire water sewer zoning planning adjustment taxation motor vehicles transit turnpike parkway port regional central first state states united people commonwealth matter estate board city county township borough town village department dept division office commission authority district school schools education government national american general new jersey york north south east west inc co corp corporation company ltd llc assn association bank trust insurance ins mut mutual life group holdings enterprises industries services systems the of and for in re ex rel parte washington florida arizona california maryland kentucky mississippi texas virginia georgia ohio illinois michigan pennsylvania massachusetts connecticut delaware louisiana alabama tennessee missouri oregon colorado nevada utah kansas iowa indiana wisconsin minnesota oklahoma arkansas montana idaho wyoming nebraska hawaii alaska maine vermont carolina dakota hampshire rhode island mexico columbia".split(" "));

/** The short names a later opinion would use for a case: "Chevron", "Twombly", "Pena-Flores". */
export function shortNames(name?: string): string[] {
  if (!name) return [];
  const out: string[] = [];
  const sides = name.replace(/\([^)]*\)/g, " ").split(/\s+v\.?\s+/);
  // "County of Essex" lends its name to every case about Essex; when the other side has a name of its own, use only that.
  const place = (s: string) => /^\s*(?:(?:County|City|Township|Twp\.?|Borough|Town|Village|State|Board|Bd\.?|Department|Dep't) of|(?:State|People|United States|Commonwealth)\b)/i.test(s);
  const named = sides.some((s) => !place(s)) ? sides.filter((s) => !place(s)) : sides;
  for (const side of named) {
    const tok = side.split(/[\s,]+/).map((w) => w.replace(/[^A-Za-z'’-]/g, "")).find((w) => /^[A-Z]/.test(w) && w.replace(/[^A-Za-z]/g, "").length >= 3 && !GENERIC.has(w.toLowerCase().replace(/[^a-z]/g, "")));
    if (tok && !out.includes(tok)) out.push(tok.replace(/[’']s$/, ""));
  }
  return out;
}
const lastName = (name?: string) => shortNames(name)[0];
const ANAPHOR = /\b(?:it|them|they|th(?:is|at|e) (?:famous |familiar |oft-quoted )?(?:observation|phrase|language|passage|formulation|standard|test|rule)|that (?:case|decision|holding|rule|precedent)|those (?:cases|decisions)|th(?:e|ese) (?:decisions?|cases?(?! of\b)|precedents?)|to do so|both)\b/i;
const NEGATED = /\b(?:not|never|nor|much less|cannot|without|rather than|instead of|declin\w+ to|refus\w+ to|no (?:reason|basis|need|occasion|justification) (?:to|for)|no (?:[\w'’-]+ ){1,4}?(?:has|have|had|did|does|could|can|would|will)|lacks? (?:the )?(?:authority|power) to|(?:authority|power|free|whether|asks?|asking|asked|urg\w+|invit\w+|seeks?|sought|request\w*)(?: (?:us|this court|the court|that we))? to)[\s"“]+(?:[\w'’]+[\s"“]+){0,5}$/i;
const SEPARATE_VOICE = /\bI (?:would|will|do|am|cannot|can|dissent|concur|write|decline|believe|agree|disagree|respectfully|join|think|see|find)\b|\bmy (?:view|colleagues|dissent|response|opinion|judgment)\b|\bLet me be\b|\b(?:advanced|offered|given) by the majority\b|\bthe majority(?:['’]s)? (?:opinion|holds|overturns?|overrules?|today|concludes?|reasons?|decision|abandons?|jettisons?)\b/;
/** Another decision named between the cited case and the treatment word: "X v. Y", "In re Z", or a reporter citation. */
const INTERVENING = /\b[A-Z][\w.'’&-]+ v\.? [A-Z0-9]|\bIn re [A-Z]|\bState v\.|\b\d{1,3} (?:N\.J\.(?: Super\.)?|A\.[23]d|U\.S\.|F\.[234]d|F\. ?Supp\.(?: ?[23]d)?) \d{1,4}\b/;
const STARTERS = /^(?:We|The|This|That|Court|Courts|Today|For|In|See|It|Its|Our|But|And|As|Because|Although|Congress|Constitution|Amendment|First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth|Eleventh|Fourteenth|Rule|Act|Circuit|Justice|Chief|Government|Federal|Supreme|Legislature|Appellate|Division|Law|Chancery|State|Plaintiff|Defendant|Title|Section|Tort|Claims|Id|Ibid|Supra|However|Thus|Therefore|Accordingly|Moreover|Indeed|Nor|When|Where|While|If|To|On|At|By|An|Any|All|Such|These|Those|There|Here|Under|Since|After|Before)$/;
const OTHER_CASE = /\b[A-Z][A-Za-z'’-]{2,}(?:[’']s)?\b/g;

/**
 * Every sentence in a later opinion that treats the cited case, classified by the treatment words aimed at it.
 * A signal counts only when the target is its grammatical object: the name after an active verb ("we overrule X"),
 * before a passive ("X is overruled"), or a pronoun standing for it. Treatment words aimed at another case are
 * reported as a plain citation.
 */
export function treatmentsIn(citing: Opinion, target: { volume: number; reporter: string; page: number; name?: string }): Treatment[] {
  const rep = target.reporter.replace(/[.\s]+/g, "\\.?\\s?");
  const names = shortNames(target.name).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const mention = new RegExp(`\\b${target.volume}\\s+${rep}\\s+(?:${target.page}\\b|at\\s+\\d+)${names.length ? `|\\b(?:${names.join("|")})\\b` : ""}`, "g");
  // A party's name inside some other caption ("St. Paul Insurance Co. v. Cromeans") is not this case: when the target
  // has a name on each side, a caption counts only if the other side's name is there too.
  const raw = shortNames(target.name);
  const foreign = (t: string, at: number, word: string) => {
    if (/^\d/.test(word)) return false;
    if (raw.length < 2) return false;
    const rest = raw.filter((n) => n !== word), back = t.slice(Math.max(0, at - 70), at), fwd = t.slice(at + word.length, at + word.length + 70);
    const b = back.match(/^.*\sv\.?\s+(?=[^,;()]*$)/s), f = fwd.match(/^[^,;()]{0,45}?\sv\.?\s+([^,;()]{0,45})/);
    if (f) return !rest.some((n) => f[1].includes(n));
    if (b) return !rest.some((n) => back.slice(0, b[0].length).includes(n));
    return false;
  };
  const TITLE = /\b(?:Dr|Mr|Mrs|Ms|Messrs|Prof|Officer|Detective|Sgt|Sergeant|Lt|Capt|Trooper|Nurse)\.?\s+$/;
  const found = (t: string) => {
    mention.lastIndex = 0;
    const all = [...t.matchAll(mention)];
    // A sentence that calls a party by title is telling the facts: the names in it are people, not the decision.
    const people = all.some((x) => !/^\d/.test(x[0]) && TITLE.test(t.slice(Math.max(0, x.index! - 14), x.index!)));
    return all.filter((x) => {
      if (!/^\d/.test(x[0])) return !people && !foreign(t, x.index!, x[0]);
      // "180 N.J. at 533" is a page of this decision only if it falls inside it; another case in the volume starts later.
      const pin = x[0].match(/at\s+$/) ? +(t.slice(x.index! + x[0].length).match(/^\d+/)?.[0] ?? NaN) : /at\s+(\d+)$/.test(x[0]) ? +RegExp.$1 : undefined;
      return pin === undefined || (pin >= target.page && pin <= target.page + 150);
    });
  };
  const has = (s: string) => found(s).length > 0;
  const by = { name: citing.name, cite: citing.cite, court: citing.court, year: citing.year, url: citing.url };
  const all = sentences(citing.text), separate = separateOpinions(all);
  const out: Treatment[] = [];
  const classify = (s: string, carried: boolean): { kind: TreatmentKind; signal: string; at?: number } | undefined => {
    for (const [kind, re, signal, aim] of SIGNALS) {
      const m = s.match(re);
      if (!m) continue;
      // "the right to approve or disapprove the sale": the verb's object is a thing, not a decision.
      if (kind === "negative" && /^\s+(?:of\s+)?(?:the|a|an|any|all|such|his|her|their|its|plaintiff's|defendant's)\s+(?!case|cases|decision|decisions|holding|holdings|rule|opinion|opinions|reasoning|line|court|panel|majority|appellate|trial|precedent|precedents|approach|analysis|test|standard|view|doctrine|principle|portion|part|dictum|dicta|language|statement)[a-z]+/.test(s.slice(m.index! + m[0].length))) continue;
      const before = s.slice(Math.max(0, m.index! - 110), m.index!), after = s.slice(m.index! + m[0].length, m.index! + m[0].length + 110);
      const side = aim === "after" ? after : aim === "before" ? before : `${before} ${after}`;
      // The signal belongs to the case nearest it. "Polzo (quoting Polyard v. Terry, overruled by ...)" overrules Polyard.
      const gap = (() => {
        const hits = found;
        // Measured over the whole sentence, and past the cited case's own parallel cites and year.
        const wholeBefore = s.slice(0, m.index!), wholeAfter = s.slice(m.index! + m[0].length);
        const b = hits(wholeBefore), a = hits(wholeAfter);
        const fromBefore = b.length ? wholeBefore.slice(b[b.length - 1].index! + b[b.length - 1][0].length).replace(/^[^()]{0,90}\((?:[^()]*\s)?\d{4}\)/, "") : undefined, fromAfter = a.length ? wholeAfter.slice(0, a[0].index!) : undefined;
        return aim === "before" ? fromBefore : aim === "after" ? fromAfter : fromBefore !== undefined && (fromAfter === undefined || fromBefore.length <= fromAfter.length) ? fromBefore : fromAfter;
      })();
      if (kind === "negative" && gap !== undefined && INTERVENING.test(gap)) return { kind: "cited", signal: `"${signal}" refers to another case` };
      // A pronoun cannot reach back past a case named in its own sentence: that case is the nearer antecedent.
      const nearer = [...s.slice(0, m.index!).matchAll(OTHER_CASE)].filter((x) => x.index! > 0 && !GENERIC.has(x[0].toLowerCase()) && !STARTERS.test(x[0]) && !/\b(?:in|by|since|after|until|before)\s+$/i.test(s.slice(0, x.index!)));
      if (kind === "negative" && !has(s) && (INTERVENING.test(s) || nearer.length)) return { kind: "cited", signal: `"${signal}" refers to another case` };
      if (has(side) || (carried && ANAPHOR.test(aim === "either" ? s : side)) || (aim === "either" && has(s))) {
        // "I would not overturn X" is a refusal, and a dissent's "the majority overturns X" is not the court speaking.
        if ((kind === "negative" || kind === "caution") && NEGATED.test(before)) return { kind: "cited", signal: `declined: not "${signal}"` };
        if ((kind === "negative" || kind === "caution") && SEPARATE_VOICE.test(s)) return { kind: "cited", signal: `"${signal}" in a separate opinion` };
        return { kind, signal, at: m.index! };
      }
      // The signal has an object and it is not the target: say so rather than guess.
      const others = [...side.matchAll(OTHER_CASE)].filter((x) => !GENERIC.has(x[0].toLowerCase()) && !STARTERS.test(x[0]));
      if (others.length) return { kind: "cited", signal: `"${signal}" refers to another case` };
    }
    return undefined;
  };
  all.forEach((s, i) => {
    const here = has(s);
    // A sentence with no name can still treat the case named just before it: "The decisions are overruled."
    const carried = !here && i > 0 && has(all[i - 1]) && ANAPHOR.test(s);
    if (!here && !carried) return;
    const hit = classify(s, carried || (i > 0 && has(all[i - 1])));
    if (!here && (!hit || hit.kind === "cited")) return;
    const quote = carried ? `${all[i - 1]} ${s}` : s;
    // What a party said about the case is not what the court did with it; what another court did is, but say so.
    const voice = hit?.at === undefined || hit.kind === "cited" ? undefined : voiceAt(all, i, hit.at);
    if (!here && voice === "party") return;
    const kind = voice === "party" ? "cited" : hit?.kind ?? "cited";
    const signal = voice === "party" ? `a party argued "${hit!.signal}"` : voice === "below" && (kind === "negative" || kind === "caution") ? `${hit!.signal} (describing another court's ruling)` : hit && separate[i] && (kind === "negative" || kind === "caution") ? `${hit.signal} (in a concurrence or dissent)` : hit?.signal ?? "cited";
    // One opinion is often published in two copies; say each thing once.
    if (out.some((t) => t.quote.startsWith(quote.slice(0, 700)) && t.kind === kind)) return;
    out.push({ kind, signal, quote: quote.length > 700 ? quote.slice(0, 700) + "…" : quote, by });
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
  const want = lastName(a.name)?.toLowerCase();
  // Two short decisions can start on one page. The report has to be about the one the brief names.
  const op = hits.find((h) => want && h.name.toLowerCase().includes(want)) ?? hits[0];
  const nameMismatch = want && !hits.some((h) => h.name.toLowerCase().includes(want)) ? op.name : undefined;
  const citing = await source.citing(op, opts.limit ?? source.defaultLimit ?? 40);
  let treatments = citing.flatMap((c) => treatmentsIn(c, { volume: a.volume!, reporter: a.reporter!, page: a.page!, name: op.name }));
  if (opts.model) treatments = await reviewWithModel(opts.model, `${op.name}, ${a.key}`, treatments);
  // Between equals, the court speaking for itself comes before a dissent or a description of another ruling.
  const secondhand = (t: Treatment) => (/\((?:in a concurrence or dissent|describing another court's ruling)\)$/.test(t.signal) ? 1 : 0);
  treatments.sort((x, y) => RANK[x.kind] - RANK[y.kind] || secondhand(x) - secondhand(y) || (y.by.year ?? 0) - (x.by.year ?? 0));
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

const limitOr = (r: Response, where: string) => r.status === 429
  ? new Error(`CourtListener's request limit is reached${r.headers.get("retry-after") ? `; it reopens in about ${Math.ceil(+r.headers.get("retry-after")! / 60)} minute(s)` : ""}. Opinions already read are kept on this computer and will not be fetched again.`)
  : new Error(`CourtListener ${r.status} ${where}`);

/**
 * Keeps every successful answer from the case-law service on disk. Published opinions do not change, and the free
 * service allows few requests an hour, so an opinion is fetched once. Searches for citing opinions are kept for a day.
 */
export function cachingFetch(dir: string, fetchFn: typeof fetch = fetch, now = () => Date.now(), pause = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms))): typeof fetch {
  let line = Promise.resolve();
  return (async (input: any, init?: RequestInit) => {
    const url = String(input), key = createHash("sha256").update(`${init?.method ?? "GET"} ${url} ${init?.body ?? ""}`).digest("hex");
    const file = join(dir, `${key}.json`);
    const hit = await stat(file).catch(() => undefined);
    if (hit && (!url.includes("/search/") || now() - hit.mtimeMs < 864e5)) return new Response(await readFile(file), { status: 200, headers: { "content-type": "application/json" } });
    // One request at a time: a burst of parallel requests trips the limit together and retries together.
    const turn = line; let done!: () => void; line = new Promise<void>((ok) => { done = ok; });
    await turn;
    try {
    let r = await fetchFn(input, init);
    // The service's per-minute limit clears quickly: wait it out rather than fail a memo halfway. The daily limit does not, so that one is reported.
    for (let tries = 0; r.status === 429 && tries < 6 && +(r.headers.get("retry-after") ?? 1e9) <= 120; tries++) {
      await pause((+r.headers.get("retry-after")! + 1) * 1000);
      r = await fetchFn(input, init);
    }
    if (!r.ok) return r;
    const body = await r.text();
    await mkdir(dir, { recursive: true });
    await writeFile(file, body);
    return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    } finally { done(); }
  }) as typeof fetch;
}

/** The cite a New Jersey brief would use: the official reporter before the regional one ("209 N.J. 51", not "36 A.3d 1075"). */
export const officialCite = (cites?: string[]): string | undefined =>
  cites?.find((c) => /\d\s+(?:N\.J\.(?: Super\.| Tax)?|U\.S\.)\s+\d/.test(c)) ?? cites?.find((c) => /\d\s+F\.(?:2d|3d|4th| Supp\.(?: 2d| 3d)?)\s+\d/.test(c)) ?? cites?.find((c) => !/\b(?:WL|LEXIS)\b/.test(c)) ?? cites?.[0];

/** CourtListener (Free Law Project) as the case-law source. Needs an API token in COURTLISTENER_TOKEN. Only citations and public opinions travel; no client material is sent. */
export function courtListener(token: string, fetchFn: typeof fetch = fetch, base = "https://www.courtlistener.com/api/rest/v4"): AuthoritySource & { search(query: string, opts: { courts?: string[]; limit?: number }): Promise<Opinion[]> } {
  const headers = { Authorization: `Token ${token}` };
  const get = async (url: string) => {
    const r = await fetchFn(url, { headers });
    if (!r.ok) throw limitOr(r, `for ${url.split("?")[0]}`);
    return r.json() as Promise<any>;
  };
  const strip = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;/g, "’").replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  const opinionsOf = async (cluster: any): Promise<string> => {
    const list = await get(`${base}/opinions/?cluster=${cluster.id}&fields=plain_text,html_with_citations,type`);
    return (list.results as any[]).map((o) => o.plain_text || strip(o.html_with_citations ?? "")).join("\n\n");
  };
  const row = async (r: any): Promise<Opinion> => ({
    id: String(r.cluster_id), name: r.caseName, cite: officialCite(r.citation), court: r.court_citation_string || r.court || "", year: r.dateFiled ? +r.dateFiled.slice(0, 4) : undefined,
    text: await opinionsOf({ id: r.cluster_id }), url: r.absolute_url ? `https://www.courtlistener.com${r.absolute_url}` : undefined,
  });
  return {
    name: "courtlistener",
    async lookup(volume, reporter, page) {
      const r = await fetchFn(`${base}/citation-lookup/`, { method: "POST", headers: { ...headers, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ volume: String(volume), reporter, page: String(page) }) });
      if (!r.ok) throw limitOr(r, "on citation lookup");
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
      // The newest citations alone would miss an overruling from years ago, so first ask for citing opinions that use
      // the words courts use when they retire a case, naming it; then fill the rest with the most recent.
      const cites = `cites:(${ids.join(" OR ")})`;
      const short = shortNames(op.name)[0];
      const harsh = `${cites} AND (overrul* OR overturn* OR abrogat* OR superseded OR disapprov* OR "no longer" OR repudiat* OR "decline to follow")${short ? ` AND "${short}"` : ""}`;
      const [warn, recent] = await Promise.all([get(`${base}/search/?type=o&q=${encodeURIComponent(harsh)}`), get(`${base}/search/?type=o&order_by=${encodeURIComponent("dateFiled desc")}&q=${encodeURIComponent(cites)}`)]);
      const picked = new Map<number, any>();
      for (const r of (warn.results as any[]).slice(0, Math.ceil(limit / 2))) picked.set(r.cluster_id, r);
      for (const r of recent.results as any[]) if (picked.size < limit) picked.set(r.cluster_id, r);
      return Promise.all([...picked.values()].map(row));
    },
  };
}

/** The live case-law source as the suite uses it: CourtListener through the on-disk opinion cache (LS_CACHE, default ~/.litigation-suite/opinions). */
export const liveSource = (token: string) => courtListener(token, cachingFetch(process.env.LS_CACHE ?? join(homedir(), ".litigation-suite", "opinions")));

/** Removes the stamp a federal court prints across the top of every filed page, so its filing date is not read as a fact. */
export const stripCourtStamp = (text: string) => text.replace(/Case \d:\d{2}-[a-z]{2}-\d+(?:-[A-Z]+)*\s+Document\s+[\d-]+\s+Filed\s+\d\d\/\d\d\/\d\d\s+Page\s+\d+\s+of\s+\d+(?:\s+PageID:?\s*\d+)?/g, " ");

/**
 * The report a lawyer reads before relying on a case: where it stands, who has treated it and how, in the treating
 * court's own words. Negative first, then caution, then the strongest endorsements; highest court first within each.
 */
export function citatorReport(e: CitatorEntry, source: string, max = 8): string {
  if (!e.found) return `${e.key}: no decision was found at this citation in ${source}. Check the volume, reporter and page.`;
  const courtRank = (c: string) => (/^N\.J\.$|^(?:SCOTUS|U\.S\.)$/.test(c) ? 0 : /App\. Div\.|Cir/.test(c) ? 1 : 2);
  const byCase = (kind: TreatmentKind) => {
    const m = new Map<string, Treatment[]>();
    for (const t of e.treatments.filter((x) => x.kind === kind)) { const k = `${t.by.name}|${t.by.year}`; (m.get(k) ?? m.set(k, []).get(k)!).push(t); }
    return [...m.values()].sort((a, b) => courtRank(a[0].by.court) - courtRank(b[0].by.court) || (b[0].by.year ?? 0) - (a[0].by.year ?? 0));
  };
  const neg = byCase("negative"), cau = byCase("caution"), pos = byCase("positive");
  const citing = new Set(e.treatments.map((t) => `${t.by.name}|${t.by.year}`)).size;
  const head = e.status === "negative" ? "NEGATIVE TREATMENT: read before relying on it" : e.status === "caution" ? "CAUTION: distinguished, limited or questioned" : e.status === "positive" ? "Followed or applied; no negative treatment found" : e.status === "no-citing-cases" ? "No citing decisions on file" : "Cited; no treatment words aimed at it";
  const show = (label: string, groups: Treatment[][]) => groups.length ? [`${label} (${groups.length} decision${groups.length === 1 ? "" : "s"})`, ...groups.slice(0, max).map((g) => `- ${g[0].by.name}${g[0].by.cite ? `, ${g[0].by.cite}` : ""} (${[g[0].by.court, g[0].by.year].filter(Boolean).join(" ")}): ${g[0].signal}\n    "${g[0].quote.replace(/\s+/g, " ").slice(0, 420)}"${g[0].by.url ? `\n    ${g[0].by.url}` : ""}`), ...(groups.length > max ? [`  …and ${groups.length - max} more.`] : [])].join("\n") : "";
  return [`${e.name ?? ""}${e.name ? ", " : ""}${e.key}`, head, e.nameMismatch ? `Name check: the decision at this citation is "${e.nameMismatch}".` : "",
    `${e.citingRead} citing decision${e.citingRead === 1 ? "" : "s"} read from ${source}; ${citing} mention it by name or citation: ${neg.length} negative, ${cau.length} caution, ${pos.length} following or applying it.`,
    show("NEGATIVE", neg), show("CAUTION", cau), show("FOLLOWED OR APPLIED", pos),
    "A flag is a sentence that uses treatment words about this case; read it. Silence is not a clean bill: later history outside these courts, and decisions newer than the library, are not seen."].filter(Boolean).join("\n\n");
}
