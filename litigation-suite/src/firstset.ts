// The first set of discovery, drafted from the complaint. The claim and defense map already knows what each count
// must prove and which numbered paragraphs try to plead it. This turns that map into the three things a defendant
// serves or uses first: contention interrogatories, document requests, and an outline for the plaintiff's deposition.
// Every question points at a paragraph of the complaint or at an element the complaint never pleads, so none of it
// is boilerplate, and the questions aimed at the weakest part of the pleading come first, because the rules ration them.
import { Document, Packer, Paragraph, TextRun } from "docx";
import type { ClaimMap, MappedCount } from "./claimmap.ts";

export interface Drafted { text: string; why: string; rank: number }
export interface FirstSet { interrogatories: Drafted[]; requests: Drafted[]; outline: { heading: string; points: string[] }[]; limit?: { count: number; rule: string }; notes: string[] }

const PERSONAL_INJURY = new Set(["tca-dangerous-condition", "negligence"]);
/** The allegation as the complaint words it, short enough to quote in a question. */
const quote = (t: string) => {
  const s = t.replace(/…$/, "").replace(/\s+/g, " ").trim();
  // A sentence ends at a period after a real word, not after "Mr.", "Inc.", "et seq." or an initial.
  const first = s.match(/^.{40,240}?(?:(?!\b(?:seq|Inc|Corp|Esq|Mrs|Dept)\.)[a-z]{3,}|[)\d”"])[.;](?=\s|$)/)?.[0];
  if (first) return first.replace(/[.;]$/, "");
  return s.length <= 240 ? s.replace(/[.;]$/, "") : `${s.slice(0, 240).replace(/\s+\S*$/, "")} …`;
};
/** A paragraph that states the law, or only the harm, tells the other side nothing to answer with facts. */
const RECITAL = /^(?:the\s+)?(?:NJLAD|LAD|CEPA|NJCRA|New Jersey(?:'s)? (?:Law Against|Civil Rights|Conscientious|enacted|Legislature)|N\.J\.S\.A|\d+ U\.\s?S\.\s?C|Title VII|Section 1983|Under (?:the |\d+ U)|Pursuant to)\b.{0,200}?\b(?:provides?|states?|prohibits?|makes? it|et seq|enacted|declares?|requires?|violated)\b|^(?:This (?:civil )?action|This Court|Venue|Jurisdiction|Plaintiff (?:hereby )?(?:repeats|incorporates|realleges))\b/i;
const HARM = /^As a (?:direct|proximate|further)\b|\bhas suffered\b.{0,80}\b(?:loss|damages|distress)\b/i;
const factual = (t: string) => !RECITAL.test(t.trim()) && t.trim().length > 40;
const where = (para: string, c: MappedCount) => (para.startsWith("¶") ? `paragraph ${para.slice(1).trim()} of the Complaint` : `${c.count.label} of the Complaint`);
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** The court named in the caption decides which limits apply: a complaint filed in federal court says so on its first page. */
export const forumOf = (paras: { text: string }[]): "nj-state" | "dnj" => (/UNITED STATES DISTRICT COURT/i.test(paras.slice(0, 40).map((p) => p.text).join(" ")) ? "dnj" : "nj-state");

/**
 * Draft the first set from a claim map. `forum` decides how the questions are built: where the rules count subparts
 * (federal court; New Jersey personal injury cases) each interrogatory asks one thing.
 */
export function firstSet(m: ClaimMap, forum: "nj-state" | "dnj" = "nj-state"): FirstSet {
  const mapped = m.counts.filter((c) => c.claim);
  const injury = mapped.some((c) => PERSONAL_INJURY.has(c.claim!.id));
  const limit = forum === "dnj" ? { count: 25, rule: "Fed. R. Civ. P. 33(a)(1): no more than 25 written interrogatories, including all discrete subparts, without a stipulation or leave of court." }
    : injury ? { count: 10, rule: "R. 4:17-1(b)(1): in a personal injury case the parties are limited to the uniform interrogatories (Appendix II, Forms A, B and C) plus ten supplemental questions, without subparts, without leave of court." } : undefined;
  const tail = limit ? "." : ", identify each person with knowledge of those facts, and identify each document that refers to them.";
  const interrogatories: Drafted[] = [], requests: Drafted[] = [], outline: FirstSet["outline"] = [];
  const asked = new Set<string>(), requested = new Set<string>();

  for (const c of mapped) {
    const points: string[] = [];
    for (const e of c.elements) {
      const facts = e.alleged.filter((a) => factual(a.text)), own = facts.filter((a) => !a.common && !HARM.test(a.text));
      const use = (own.length ? own : facts.filter((a) => !HARM.test(a.text))).slice(0, 2);
      // An element worded as the tail of the one before it ("that the conditions of employment were altered") rides with that one.
      const fragment = /^[a-z]/.test(e.element.text);
      if (!e.alleged.length && fragment) { points.push(`ELEMENT NOT PLEADED: ${e.element.text}`); continue; }
      if (!e.alleged.length) {
        // Nothing pleads the element. A contention question here either produces the missing facts or records that there are none.
        interrogatories.push({ rank: 1, why: `${c.count.label}: no paragraph pleads this element`, text: `With respect to ${c.count.label} of the Complaint, state every fact on which you rely to establish the following element of your claim: "${e.element.text.replace(/\.$/, "")}"${tail}` });
        requests.push({ rank: 1, why: `${c.count.label}: element not pleaded`, text: `All documents on which you rely to establish, for ${c.count.label} of the Complaint, the following: "${e.element.text.replace(/\.$/, "")}."` });
        points.push(`ELEMENT NOT PLEADED: ${e.element.text} Ask for every fact that supports it. If the witness has none, get that answer cleanly and move on.`);
        continue;
      }
      for (const a of use) {
        if (asked.has(a.para)) continue;
        asked.add(a.para);
        interrogatories.push({ rank: e.conclusory ? 2 : a.common ? 4 : 3, why: `${c.count.label}: ${e.element.text}${e.conclusory ? " (pleaded as a conclusion only)" : ""}`, text: `State every fact on which you rely for the allegation in ${where(a.para, c)} that "${quote(a.text)}"${tail}` });
      }
      const paras = [...new Set(facts.filter((a) => a.para.startsWith("¶")).map((a) => a.para.slice(1).trim()))].slice(0, 8).sort((x, y) => +x - +y), key = paras.join(",");
      if (paras.length && !requested.has(key)) { requested.add(key); requests.push({ rank: 3, why: `${c.count.label}: ${e.element.text}`, text: `All documents that refer or relate to the allegations in paragraph${paras.length > 1 ? "s" : ""} ${list(paras)} of the Complaint.` }); }
      points.push(`${e.element.text}${e.conclusory ? " (Only a conclusion is pleaded.)" : ""}`, ...use.map((a) => `    ${a.para}: "${quote(a.text)}." What did you see or hear yourself? Who told you the rest? Who else was there? What writing, photograph or message shows it?`));
    }
    for (const d of c.defenses) points.push(`DEFENSE: ${d.element.text}`, ...d.ask.map((q) => `    Pin down: ${q}`), ...d.facts.slice(0, 2).map((a) => `    ${a.para} already says: "${quote(a.text)}."`));
    outline.push({ heading: `${c.count.label}${c.count.title ? `: ${c.count.title}` : ""} (${c.claim!.name})`, points });
  }
  // Each date the complaint ties to an injury or an adverse act is a day's worth of documents.
  const seen = new Set<string>();
  for (const d of m.dates.filter((x) => x.event && x.para.startsWith("¶")).slice(0, 12)) {
    if (seen.has(d.date)) continue;
    seen.add(d.date);
    requests.push({ rank: 2, why: `date pleaded in ${d.para}`, text: `All documents created on, or that refer to the events of, ${new Date(`${d.date}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}, as alleged in paragraph ${d.para.slice(1).trim()} of the Complaint, including messages, photographs, notes, calendar entries and recordings.` });
  }
  const order = (a: Drafted, b: Drafted) => a.rank - b.rank;
  interrogatories.sort(order); requests.sort(order);
  const notes = [
    limit ? `${limit.rule} ${interrogatories.length > limit.count ? `This draft has ${interrogatories.length}; they are in order of value, and the line after number ${limit.count} marks where leave is needed.` : `This draft has ${interrogatories.length}.`}${forum !== "dnj" && injury ? " If this is not a personal injury case within that rule, the limit does not apply." : ""}` : "No count is one the uniform interrogatories cover, so R. 4:17-1(b)(1)'s limit of ten supplemental questions does not apply; the questions are still in order of value.",
    "The order: elements the complaint never pleads, then elements pleaded only as conclusions, then the count's own paragraphs, then the common facts.",
    m.counts.some((c) => !c.claim) ? `No questions were drafted for ${list(m.counts.filter((c) => !c.claim).map((c) => c.count.label))}: no element map is on file for ${m.counts.filter((c) => !c.claim).length > 1 ? "those counts" : "that count"}.` : "",
    "These are the case-specific questions only. Add the firm's definitions and instructions, and the standard requests (witnesses, statements, experts, damages, insurance, medical and employment records).",
  ].filter(Boolean);
  return { interrogatories, requests, outline, limit, notes };
}

export function firstSetText(s: FirstSet): string {
  const numbered = (xs: Drafted[], cut?: number) => xs.flatMap((x, i) => [...(cut && i === cut ? [`   -------- past this line, leave of court is needed --------`] : []), `${i + 1}. ${x.text}\n   [${x.why}]`]).join("\n");
  return [
    `FIRST SET OF DISCOVERY, DRAFTED FROM THE COMPLAINT: ${s.interrogatories.length} interrogatories, ${s.requests.length} document requests, deposition outline for ${s.outline.length} count(s).`,
    s.notes.map((n) => `- ${n}`).join("\n"),
    `INTERROGATORIES\n${numbered(s.interrogatories, s.limit?.count) || "None."}`,
    `DOCUMENT REQUESTS\n${numbered(s.requests) || "None."}`,
    `DEPOSITION OUTLINE: PLAINTIFF\n${s.outline.map((o) => `${o.heading}\n${o.points.map((p) => (p.startsWith("    ") ? p : `  - ${p}`)).join("\n")}`).join("\n\n") || "None."}`,
  ].join("\n\n");
}

/** The draft as a Word document: questions numbered, each followed by the reason it is there, to delete before service. */
export async function firstSetDocx(s: FirstSet): Promise<Buffer> {
  const p = (text: string, o: { bold?: boolean; italics?: boolean; indent?: number; after?: number } = {}) => new Paragraph({ children: [new TextRun({ text, bold: o.bold, italics: o.italics })], indent: o.indent ? { left: o.indent } : undefined, spacing: { after: o.after ?? 120 } });
  const numbered = (xs: Drafted[], cut?: number) => xs.flatMap((x, i) => [...(cut && i === cut ? [p("Past this line, leave of court is needed.", { bold: true })] : []), p(`${i + 1}.  ${x.text}`), p(`Why it is here: ${x.why}`, { italics: true, indent: 480, after: 200 })]);
  const body = [
    p("FIRST SET OF DISCOVERY: DRAFT FROM THE COMPLAINT", { bold: true, after: 200 }),
    ...s.notes.map((n) => p(`•  ${n}`)), p("", { after: 160 }),
    p("INTERROGATORIES", { bold: true }), ...numbered(s.interrogatories, s.limit?.count),
    p("DOCUMENT REQUESTS", { bold: true }), ...numbered(s.requests),
    p("DEPOSITION OUTLINE: PLAINTIFF", { bold: true }),
    ...s.outline.flatMap((o) => [p(o.heading, { bold: true }), ...o.points.map((t) => (t.startsWith("    ") ? p(t.trim(), { indent: 720 }) : p(`•  ${t}`, { indent: 240 })))]),
  ];
  return Packer.toBuffer(new Document({ sections: [{ children: body }] }));
}
