// Draft an argument section under a point heading. The rule that makes this safe to use: the draft may say only what
// its sources say. Authorities come from the case-law library after the citator has read them; facts come from the
// record with their cites. A model, when one is configured, arranges and connects them; it never supplies a citation.
// Any sentence that quotes words its source does not contain, or cites something not handed to it, is thrown out.
import { z } from "zod";
import { sentences } from "./citator.ts";
import { type ModelProvider, quoteAppears } from "./model.ts";
import type { Forum, RecordDoc } from "./types.ts";

export interface DraftSource { id: string; kind: "authority" | "fact"; cite: string; text: string; note?: string }
export interface DraftSection { heading: string; paragraphs: string[]; authorities: DraftSource[]; facts: DraftSource[]; unsupported: string[]; dropped: { text: string; why: string }[]; ai: string | null }

const STOP = new Set("about above after again against because before being below between both cannot could defendant defendants does doing during each from further have having into itself more most must other plaintiff plaintiffs should some such than that their theirs them then there these they this those through under until very were what when where which while will with would court entitled matter judgment summary motion".split(" "));
const stem = (w: string) => w.toLowerCase().replace(/(?:ing|ed|es|s|ly|ion|ions)$/, "");
const terms = (s: string) => [...new Set((s.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => !STOP.has(w)).map(stem))];

/** The record sentences that share the most words with the heading, each with its cite. No model: plain overlap. */
export function recordFacts(heading: string, record: RecordDoc[], limit = 8): DraftSource[] {
  const want = terms(heading);
  if (!want.length) return [];
  const need = want.length >= 4 ? 2 : 1;
  const scored: { score: number; cite: string; text: string }[] = [];
  for (const d of record) for (const pg of d.pages) for (const s of sentences(pg.text.replace(/\n/g, " "))) {
    const t = s.replace(/\s+/g, " ").trim();
    if (t.length < 40 || t.length > 500) continue;
    const have = new Set(terms(t)), score = want.filter((w) => have.has(w)).length;
    if (score >= need) scored.push({ score, cite: d.kind === "transcript" ? `${d.aliases[0] ?? d.title} ${pg.n}` : `Ex. ${d.label} at ${pg.n}`, text: t });
  }
  const seen = new Set<string>();
  return scored.sort((a, b) => b.score - a.score).filter((x) => !seen.has(x.text) && seen.add(x.text)).slice(0, limit).map((x, i) => ({ id: `F${i + 1}`, kind: "fact" as const, cite: x.cite, text: x.text }));
}

const Draft = z.object({ paragraphs: z.array(z.object({ sentences: z.array(z.object({ text: z.string().describe("One sentence of the argument, with no citation in it."), source: z.string().optional().describe("The id of the one source that supports this sentence, e.g. A2 or F1. Omit only for a transition or a conclusion that follows from the sentences before it.") })) })) });
const CITE = /\b\d{1,3}\s+(?:N\.J\.(?:\s?Super\.)?|U\.S\.|S\.\s?Ct\.|F\.(?:2d|3d|4th)|F\.\s?Supp\.(?:\s?[23]d)?|A\.(?:2d|3d))\s+\d+|\bEx(?:hibit)?\.?\s+[A-Z0-9]+\b|\bN\.J\.S\.A\.|\b\d+\s+U\.S\.C\./;
const QUOTED = /["“]([^"”]{12,})["”]/g;
const closer = (text: string) => (/[.?!]["”]?$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

/** Check one drafted sentence against the sources. Returns the sentence with its citation, or the reason it cannot be used. */
export function vet(s: { text: string; source?: string }, sources: Map<string, DraftSource>): { ok: string } | { unsupported: string } | { dropped: string } {
  const text = s.text.replace(/\s+/g, " ").trim();
  if (CITE.test(text)) return { dropped: "it writes a citation of its own; citations come only from the sources" };
  const src = s.source ? sources.get(s.source.trim().toUpperCase()) : undefined;
  if (s.source && !src) return { dropped: `it cites a source that was not provided (${s.source})` };
  for (const q of text.matchAll(QUOTED)) if (!src || !quoteAppears(q[1], src.text)) return { dropped: src ? `it quotes words that are not in ${src.cite}` : "it quotes words but names no source" };
  if (!src) return { unsupported: closer(text) };
  return { ok: src.kind === "authority" ? `${closer(text)} ${/["“]/.test(text) ? "" : "See "}${src.cite}.` : `${closer(text).replace(/[.?!](["”]?)$/, "$1")} (${src.cite}).` };
}

/** Draft the section. With no model, the result is the sources themselves set out under the heading: quotations to build from, not prose. */
export async function draftSection(heading: string, forum: Forum, side: string, authorities: DraftSource[], facts: DraftSource[], model?: ModelProvider): Promise<DraftSection> {
  const base = { heading: heading.trim(), authorities, facts };
  if (!authorities.length && !facts.length) return { ...base, paragraphs: [], unsupported: [], dropped: [], ai: null };
  if (!model) {
    const paragraphs = [
      ...authorities.map((a) => `"${a.text}" ${a.cite}.${a.note ? ` [${a.note}]` : ""}`),
      ...(facts.length ? [facts.map((f) => `"${f.text}" (${f.cite}).`).join(" ")] : []),
    ];
    return { ...base, paragraphs, unsupported: [], dropped: [], ai: null };
  }
  const sources = new Map([...authorities, ...facts].map((x) => [x.id, x]));
  const res = await model.json({
    schema: Draft,
    system: `You draft one argument section of a brief for ${side} in ${forum === "dnj" ? "the United States District Court for the District of New Jersey" : "the Superior Court of New Jersey"}. Write in plain English: short sentences, active verbs, no throat-clearing, no adverbs doing a verb's work. State the rule, then apply it to the facts, then conclude. You may rely only on the numbered sources given. Each sentence that states law or fact names the single source id that supports it; do not write any citation, case name, exhibit number or statute in the sentence itself, because the citation is added from the source. Quote only words that appear in that source, exactly. If the sources do not support a step the argument needs, write the step anyway as its own sentence with no source, so the lawyer sees the gap. Do not use a source for more than it says.`,
    user: `POINT HEADING: ${heading.trim()}\n\nAUTHORITIES (each already checked by a citator):\n${authorities.map((a) => `[${a.id}] ${a.cite}\n${a.text}${a.note ? `\nNOTE: ${a.note}` : ""}`).join("\n\n") || "(none found)"}\n\nRECORD:\n${facts.map((f) => `[${f.id}] ${f.cite}\n${f.text}`).join("\n\n") || "(none found)"}`,
    maxTokens: 3000,
  });
  const paragraphs: string[] = [], unsupported: string[] = [], dropped: DraftSection["dropped"] = [];
  for (const para of res.paragraphs) {
    const out: string[] = [];
    for (const s of para.sentences) {
      const v = vet(s, sources);
      if ("ok" in v) out.push(v.ok);
      else if ("unsupported" in v) { unsupported.push(v.unsupported); out.push(`${v.unsupported} [SUPPORT NEEDED]`); }
      else dropped.push({ text: s.text, why: v.dropped });
    }
    if (out.length) paragraphs.push(out.join(" "));
  }
  return { ...base, paragraphs, unsupported, dropped, ai: model.name };
}
