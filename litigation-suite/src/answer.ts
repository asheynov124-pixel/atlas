// The answer, started. A complaint of 170 paragraphs needs 170 responses, and most of the hours go to the forty that
// matter. This writes the frame: a response line for every numbered paragraph in the complaint's own order, the ones
// that need no thought already filled in (a paragraph that repeats earlier ones, a paragraph that only states the
// law), every other one left as a choice for the lawyer, and the separate defenses the claim map found, each with the
// authority behind it. It never decides a fact: admitting or denying is the lawyer's call and the client's knowledge.
import { Document, Packer, Paragraph, TextRun } from "docx";
import { type ClaimMap, type Para, splitCounts } from "./claimmap.ts";

export type AnswerKind = "repeat" | "law" | "decide" | "heading";
export interface AnswerLine { kind: AnswerKind; num?: string; text: string; cue?: string; compound?: boolean }
export interface AnswerShell { lines: AnswerLine[]; defenses: { text: string; authority?: string; facts: string[] }[]; notes: string[]; counts: { repeat: number; law: number; decide: number; compound: number } }

const INCORPORATES = /\b(?:repeat(?:s|ed)?|re-?alleg(?:es?|ed)|incorporat(?:es?|ed|ing)|restat(?:es?|ed))\b[^.]{0,200}\b(?:as if|as though|herein|above|foregoing|preceding|previous|hereof|by reference)/i;
const LAW = /^(?:the\s+)?(?:NJLAD|LAD|CEPA|NJCRA|TCA|New Jersey(?:'s)? (?:Law Against|Civil Rights|Conscientious|Tort Claims|enacted|Legislature)|N\.J\.S\.A|\d+ U\.\s?S\.\s?C|Title VII|Section 1983|(?:Under|Pursuant to) (?:(?:the )?(?:NJ)?(?:LAD|CEPA|NJCRA|TCA|New Jersey\b)|(?:the )?[A-Z][\w' ]{2,60}\bAct\b|N\.J\.S\.A|N\.J\.A\.C|R\. \d|\d+ (?:U\.\s?S\.\s?C|C\.\s?F\.\s?R)|Title VII|(?:Section|§)\s*\d|(?:New Jersey|federal|state|common) law|the (?:common )?law\b)).{0,200}?\b(?:provides?|states?|prohibits?|makes? it|et seq|enacted|declares?|requires?)\b|^(?:This Court has|Venue|Jurisdiction)\b/i;
// "Under the agreement, defendant ..." and "Pursuant to its policy ..." are facts to admit or deny, so those two openings count only before a named law.
const DEMAND = /^\s*(?:WHEREFORE|PRAYER FOR RELIEF|JURY DEMAND|DEMAND FOR)/i;
const lower = (s: string) => s.replace(/\s*\([^)]*\)/g, "").replace(/\.$/, "").replace(/^(?:The|An?|Plaintiff|Defendant|Bringing|Filing)\b/, (w) => w.toLowerCase());

/** `party` is how the answering defendant is named in the pleading ("Defendant", "the Township"). */
export function answerShell(paras: Para[], m: ClaimMap, forum: "nj-state" | "dnj" = "nj-state", party = "Defendant"): AnswerShell {
  const { counts } = splitCounts(paras), startOf = new Map(counts.map((c) => [c.start, c]));
  const lines: AnswerLine[] = [], n = { repeat: 0, law: 0, decide: 0, compound: 0 };
  let inCount = false;
  paras.forEach((p, i) => {
    const c = startOf.get(i);
    if (c) { if (inCount) lines.push({ kind: "decide", text: `${party} denies that plaintiff is entitled to the relief demanded.` }); lines.push({ kind: "heading", text: `AS TO ${c.label.toUpperCase()}` }); inCount = true; return; }
    if (!p.num || DEMAND.test(p.text)) return;
    const body = p.text.replace(new RegExp(`^\\s*${p.num}\\.\\s+`), "").trim();
    if (INCORPORATES.test(body)) { n.repeat++; lines.push({ kind: "repeat", num: p.num, text: `${party} repeats the responses to the preceding paragraphs as if set forth at length.` }); return; }
    if (LAW.test(body)) { n.law++; lines.push({ kind: "law", num: p.num, text: `Paragraph ${p.num} states a conclusion of law to which no response is required. To the extent a response is required, the allegations are denied.`, cue: body.slice(0, 140) }); return; }
    // More than one assertion in a paragraph: a bare "denied" may deny too much, and a bare "admitted" too much the other way.
    const compound = (body.match(/[a-z]{3,}[.;](?=\s+[A-Z])/g)?.length ?? 0) >= 1 || body.length > 420;
    n.decide++; if (compound) n.compound++;
    lines.push({ kind: "decide", num: p.num, compound, cue: body.length > 200 ? `${body.slice(0, 200).replace(/\s+\S*$/, "")} …` : body, text: `[ADMITTED.] [DENIED.] [${party} is without knowledge or information sufficient to form a belief as to the truth of the allegations of paragraph ${p.num}.]` });
  });
  if (inCount) lines.push({ kind: "decide", text: `${party} denies that plaintiff is entitled to the relief demanded.` });

  // Separate defenses: first what the complaint fails to plead, then the defenses on file for each claim, one each however many counts raise it.
  const defenses: AnswerShell["defenses"] = [];
  for (const c of m.counts.filter((x) => x.claim)) {
    const gaps = c.elements.filter((e) => !e.alleged.length && /^[A-Z]/.test(e.element.text));
    if (gaps.length) defenses.push({ text: `${c.count.label} fails to state a claim upon which relief can be granted.`, authority: forum === "dnj" ? "Fed. R. Civ. P. 12(b)(6)" : "R. 4:6-2(e)", facts: gaps.map((e) => `The Complaint pleads no facts showing that ${lower(e.element.text)}.`) });
  }
  const byDefense = new Map<string, { id: string; labels: string[]; text: string; authority: string }>();
  for (const c of m.counts.filter((x) => x.claim)) for (const d of c.defenses) {
    const e = byDefense.get(d.element.id) ?? { id: d.element.id, labels: [], text: d.element.text, authority: d.element.authority };
    e.labels.push(c.count.label);
    byDefense.set(d.element.id, e);
  }
  for (const d of byDefense.values()) defenses.push({
    // The CEPA waiver cuts the other way from the rest: pleading the CEPA count is what bars the parallel claims.
    text: d.id === "cepa-waiver" ? `By instituting an action under the Conscientious Employee Protection Act (${d.labels.join(", ")}), plaintiff waived the rights and remedies available under any other contract, collective bargaining agreement, State law, rule or regulation, or under the common law.`
      : `The claims in ${d.labels.join(", ")} are barred, in whole or in part, because ${lower(d.text)}.`,
    authority: d.authority, facts: [] });
  const dates = m.timeline.filter((f) => f.severity !== "info").map((f) => f.message);
  if (dates.length) defenses.push({ text: "Dates the Complaint pleads bear on the limitation and notice defenses above.", facts: dates });

  const total = n.repeat + n.law + n.decide;
  const notes = [
    `${total} numbered paragraphs: ${n.repeat} only repeat earlier paragraphs and ${n.law} only state the law, and those are answered; ${n.decide} need a decision, ${n.compound} of them with more than one assertion.`,
    forum === "dnj"
      ? "Fed. R. Civ. P. 8(b): admit or deny each allegation; a party that lacks knowledge or information sufficient to form a belief must say so, and that has the effect of a denial; a party that means to deny only part must admit the part that is true. Fed. R. Civ. P. 8(b)(6): an allegation, other than one about the amount of damages, is admitted if not denied. Fed. R. Civ. P. 8(c): affirmative defenses must be stated."
      : "R. 4:5-3: admit or deny each allegation; a statement that the pleader is without knowledge or information sufficient to form a belief has the effect of a denial; a pleader who means to deny only part must specify what is true and deny the rest; a general denial of everything is not allowed. R. 4:5-5: an allegation, other than one about the amount of damages, is admitted if not denied. R. 4:5-4: each affirmative defense must be set forth specifically and separately, with a statement of the facts that make it out.",
    "Each response that needs a decision shows three choices in brackets: keep one, delete two. The line in italics under it is the allegation, for reference; delete it before filing.",
    "The separate defenses come from the element maps on file. Add the facts the client knows, the defenses particular to this matter, and the firm's standard defenses, demand for statement of damages, jury demand and certifications.",
  ];
  return { lines, defenses, notes, counts: n };
}

export function answerText(a: AnswerShell): string {
  const ord = ["FIRST", "SECOND", "THIRD", "FOURTH", "FIFTH", "SIXTH", "SEVENTH", "EIGHTH", "NINTH", "TENTH", "ELEVENTH", "TWELFTH", "THIRTEENTH", "FOURTEENTH", "FIFTEENTH", "SIXTEENTH", "SEVENTEENTH", "EIGHTEENTH", "NINETEENTH", "TWENTIETH"];
  return [
    `ANSWER SHELL\n${a.notes.map((x) => `- ${x}`).join("\n")}`,
    a.lines.map((l) => (l.kind === "heading" ? `\n${l.text}` : `${l.num ? `${l.num}. ` : "    "}${l.text}${l.compound ? "  [More than one assertion: answer each part.]" : ""}${l.cue && l.kind !== "repeat" ? `\n      (${l.cue})` : ""}`)).join("\n"),
    `SEPARATE DEFENSES\n${a.defenses.map((d, i) => `${ord[i] ?? `No. ${i + 1}`} SEPARATE DEFENSE\n${d.text}${d.authority ? `  [${d.authority}]` : ""}${d.facts.map((f) => `\n   - ${f}`).join("")}`).join("\n\n") || "None on file for these counts."}`,
  ].join("\n\n");
}

export async function answerDocx(a: AnswerShell): Promise<Buffer> {
  const ord = ["FIRST", "SECOND", "THIRD", "FOURTH", "FIFTH", "SIXTH", "SEVENTH", "EIGHTH", "NINTH", "TENTH", "ELEVENTH", "TWELFTH", "THIRTEENTH", "FOURTEENTH", "FIFTEENTH", "SIXTEENTH", "SEVENTEENTH", "EIGHTEENTH", "NINETEENTH", "TWENTIETH"];
  const p = (text: string, o: { bold?: boolean; italics?: boolean; indent?: number; after?: number } = {}) => new Paragraph({ children: [new TextRun({ text, bold: o.bold, italics: o.italics })], indent: o.indent ? { left: o.indent } : undefined, spacing: { after: o.after ?? 120 } });
  const body = [
    p("ANSWER AND SEPARATE DEFENSES: DRAFT SHELL", { bold: true, after: 200 }), ...a.notes.map((x) => p(`•  ${x}`)), p("", { after: 160 }),
    ...a.lines.flatMap((l) => l.kind === "heading" ? [p(l.text, { bold: true, after: 160 })] : [
      p(`${l.num ? `${l.num}.  ` : ""}${l.text}${l.compound ? "  [More than one assertion: answer each part.]" : ""}`, { after: l.cue && l.kind !== "repeat" ? 40 : 160 }),
      ...(l.cue && l.kind !== "repeat" ? [p(l.cue, { italics: true, indent: 480, after: 160 })] : []),
    ]),
    p("SEPARATE DEFENSES", { bold: true, after: 160 }),
    ...a.defenses.flatMap((d, i) => [p(`${ord[i] ?? `No. ${i + 1}`} SEPARATE DEFENSE`, { bold: true }), p(d.text), ...(d.authority ? [p(d.authority, { italics: true, indent: 480 })] : []), ...d.facts.map((f) => p(`•  ${f}`, { indent: 480 }))]),
  ];
  return Packer.toBuffer(new Document({ sections: [{ children: body }] }));
}
