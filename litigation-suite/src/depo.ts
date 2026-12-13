// Deposition work. The index (objections, exhibits marked, word search) is deterministic. The digest,
// impeachment finder and outline use the model, and every quotation they return is checked against the
// transcript before a lawyer sees it.
import { z } from "zod";
import { type ModelProvider, quoteAppears, squash } from "./model.ts";
import { resolve } from "./record.ts";
import type { RecordDoc } from "./types.ts";

export interface Spot { page: number; line: number }
export interface TranscriptIndex {
  objections: (Spot & { text: string })[];
  exhibitsMarked: (Spot & { exhibit: string })[];
  /** Instructions not to answer, the ones worth a motion. */
  instructions: (Spot & { text: string })[];
}

const eachLine = (doc: RecordDoc) => doc.pages.flatMap((p) => Object.entries(p.lines ?? {}).map(([l, text]) => ({ page: p.n, line: +l, text })));

/** What happened procedurally in the transcript, by page and line. */
export function indexTranscript(doc: RecordDoc): TranscriptIndex {
  const out: TranscriptIndex = { objections: [], exhibitsMarked: [], instructions: [] };
  for (const l of eachLine(doc)) {
    if (/\bobjection\b|\bobject to\b/i.test(l.text)) out.objections.push(l);
    if (/(?:instruct|direct)\w*\s+(?:you|the witness|him|her)\s+not to answer|don'?t answer/i.test(l.text)) out.instructions.push(l);
    const ex = l.text.match(/\b(?:marked|mark)\b.*?\b(?:Exhibit\s+)?([A-Z]{1,2}-?\d{1,3}|\d{1,3})\b.*\b(?:identification|exhibit)\b|\bExhibit\s+([A-Z]{0,2}-?\d{1,3})\b.*\bmarked\b/i);
    // The reporter's own parenthetical: "(CBP Deposition Exhibit Number 5, ... marked for identification.)"
    const rep = l.text.match(/^\(.*\bExhibit\s+(?:Number|No\.?)\s+([A-Z]{0,2}-?\d{1,3})\b/i);
    const id = rep?.[1] ?? ex?.[1] ?? ex?.[2];
    if (id && !out.exhibitsMarked.some((e) => e.exhibit === id)) out.exhibitsMarked.push({ page: l.page, line: l.line, exhibit: id });
  }
  return out;
}

/** Every place a word or phrase appears, with its line. */
export function searchTranscript(doc: RecordDoc, phrase: string): (Spot & { text: string })[] {
  const want = squash(phrase);
  return want ? eachLine(doc).filter((l) => squash(l.text).includes(want)) : [];
}

const text = (doc: RecordDoc, from: number, to: number) =>
  doc.pages.filter((p) => p.n >= from && p.n <= to).map((p) => `--- page ${p.n} ---\n${Object.entries(p.lines ?? {}).map(([l, t]) => `${l}  ${t}`).join("\n") || p.text}`).join("\n");

/**
 * The words between two spots. An exhibit is usually an excerpt, so a topic may run across pages that were never
 * filed (60 to 66 with 61 to 65 left out); the passage is then the lines that are there, provided both ends exist.
 */
const passage = (doc: RecordDoc, a: Spot, b: Spot) => {
  const r = resolve(doc, { kind: "pageline", p1: a.page, l1: a.line, p2: b.page, l2: b.line });
  if (r.ok) return r.passage;
  const has = (s: Spot) => doc.pages.find((p) => p.n === s.page)?.lines?.[s.line] !== undefined;
  if (!has(a) || !has(b) || a.page > b.page) return "";
  return eachLine(doc).filter((l) => (l.page > a.page || (l.page === a.page && l.line >= a.line)) && (l.page < b.page || (l.page === b.page && l.line <= b.line))).map((l) => l.text).join(" ");
};

const Topics = z.object({ topics: z.array(z.object({
  title: z.string(), startPage: z.number().int(), startLine: z.number().int(), endPage: z.number().int(), endLine: z.number().int(),
  summary: z.string().describe("Two or three sentences in plain English: what the witness said, not what counsel asked."),
  quote: z.string().describe("The single most useful answer in this stretch, verbatim. Empty if none stands out."),
  helps: z.enum(["us", "them", "neutral"]),
})) });

export interface DigestTopic { title: string; start: Spot; end: Spot; summary: string; quote?: string; helps: "us" | "them" | "neutral"; cite: string }

/** Page-line digest of a deposition. `side` tells the model whose case "helps us" means. */
export async function digestDeposition(doc: RecordDoc, model: ModelProvider, side: string, pagesPerCall = 40): Promise<DigestTopic[]> {
  if (doc.kind !== "transcript") throw new Error(`Ex. ${doc.label} is not a transcript.`);
  const out: DigestTopic[] = [];
  for (let i = 0; i < doc.pages.length; i += pagesPerCall) {
    const pages = doc.pages.slice(i, i + pagesPerCall);
    const res = await model.json({
      schema: Topics,
      system: `You digest deposition transcripts for ${side}. Break the testimony into topics in the order given. For each, give exact page and line where it starts and ends, a short summary of the witness's testimony, and the most useful answer quoted word for word. Mark whether the testimony helps us, helps them, or is neutral. Do not characterize beyond what the witness said; a question by counsel is not testimony unless the witness adopts it.`,
      user: text(doc, pages[0].n, pages[pages.length - 1].n),
    });
    for (const t of res.topics) {
      const start = { page: t.startPage, line: t.startLine }, end = { page: t.endPage, line: t.endLine };
      const src = passage(doc, start, end);
      if (!src) continue; // the model pointed at lines that do not exist; drop the topic rather than guess
      const cite = `${doc.aliases[0] ?? `Ex. ${doc.label}`} ${start.page}:${start.line}${end.page === start.page ? `-${end.line}` : `-${end.page}:${end.line}`}`;
      out.push({ title: t.title, start, end, summary: t.summary, quote: t.quote && quoteAppears(t.quote, src) ? t.quote : undefined, helps: t.helps, cite });
    }
  }
  return out;
}

const Conflicts = z.object({ conflicts: z.array(z.object({
  page: z.number().int(), line: z.number().int(), testimony: z.string().describe("The witness's words, verbatim."),
  exhibit: z.string().describe("Exhibit label of the conflicting document, e.g. C"), otherPage: z.number().int(), other: z.string().describe("The conflicting words in that document, verbatim."),
  why: z.string().describe("One sentence: what the conflict is and why it matters."),
})) });

export interface Conflict { testimony: { cite: string; quote: string }; other: { cite: string; quote: string }; why: string }

/** Find places where the witness's testimony conflicts with the documents. Only conflicts whose two quotations both check out are returned. */
export async function findImpeachment(depo: RecordDoc, others: RecordDoc[], model: ModelProvider): Promise<Conflict[]> {
  const docs = others.filter((d) => d.label !== depo.label);
  const res = await model.json({
    schema: Conflicts,
    system: "You prepare cross-examination. Compare the witness's deposition testimony with the other documents in the record and list each real inconsistency: a fact stated one way in testimony and another way in a document. Quote both sides exactly. Ignore differences of wording that do not change the fact, and do not list a conflict unless both passages are about the same event.",
    user: `DEPOSITION (Ex. ${depo.label}, ${depo.title})\n${text(depo, -Infinity, Infinity)}\n\n${docs.map((d) => `DOCUMENT Ex. ${d.label} (${d.title})\n${d.pages.map((p) => `--- page ${p.n} ---\n${p.text}`).join("\n")}`).join("\n\n")}`,
  });
  const out: Conflict[] = [];
  for (const c of res.conflicts) {
    const page = depo.pages.find((p) => p.n === c.page);
    const other = docs.find((d) => d.label.toLowerCase() === c.exhibit.replace(/^Ex(?:hibit)?\.?\s*/i, "").toLowerCase());
    const otherPage = other?.pages.find((p) => p.n === c.otherPage) ?? other?.pages.find((p) => quoteAppears(c.other, p.text));
    if (!page || !other || !otherPage) continue;
    const near = depo.pages.filter((p) => Math.abs(p.n - c.page) <= 1).map((p) => p.text).join(" ");
    if (!quoteAppears(c.testimony, near) || !quoteAppears(c.other, otherPage.text)) continue;
    out.push({ testimony: { cite: `${depo.aliases[0]} ${c.page}:${c.line}`, quote: c.testimony }, other: { cite: `Ex. ${other.label} at ${otherPage.n}`, quote: c.other }, why: c.why });
  }
  return out;
}

const Outline = z.object({ sections: z.array(z.object({ topic: z.string(), goal: z.string().describe("The admission or fact this section is meant to lock in."), questions: z.array(z.string()), exhibits: z.array(z.string()) })) });
export type DepoOutline = z.infer<typeof Outline>["sections"];

/** Draft a deposition outline aimed at the elements that still need proof. */
export async function draftOutline(witness: string, role: string, elements: string[], record: RecordDoc[], model: ModelProvider): Promise<DepoOutline> {
  const res = await model.json({
    schema: Outline,
    system: "You draft deposition outlines for a litigator. Organise by topic. Each section states the admission it aims to lock in, then short, single-fact questions in the order to ask them: background before conclusions, documents before characterizations, and close each door before moving on. Name the exhibits to put in front of the witness, by exhibit label only, from the record given. Do not invent documents or facts.",
    user: `WITNESS: ${witness} (${role})\n\nELEMENTS AND DEFENSES TO DEVELOP:\n${elements.map((e, i) => `${i + 1}. ${e}`).join("\n")}\n\nRECORD SO FAR:\n${record.map((d) => `Ex. ${d.label} (${d.title}): ${d.pages.map((p) => p.text).join(" ").slice(0, 6000)}`).join("\n\n")}`,
  });
  const labels = new Set(record.map((d) => d.label));
  return res.sections.map((s) => ({ ...s, exhibits: s.exhibits.filter((e) => labels.has(e.replace(/^Ex(?:hibit)?\.?\s*/i, ""))) }));
}
