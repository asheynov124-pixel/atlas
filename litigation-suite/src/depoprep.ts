// Deposition preparation, read off the record with no model: every document that names the witness, the foundation
// to lay for each, the passages to confront the witness with, and the elements of each pleaded claim the witness can
// speak to. The questions are a skeleton; the lawyer supplies the cross.
import { mkdir, readdir } from "node:fs/promises";
import { writeKeeping } from "./keep.ts";
import { join } from "node:path";
import { Document, Packer, Paragraph, TextRun } from "docx";
import { sentences } from "./citator.ts";
import { type ClaimMap, elementCue, mapClaims } from "./claimmap.ts";
import { readParas } from "./toa.ts";
import type { Forum, RecordDoc } from "./types.ts";

export interface PrepExhibit { label: string; title: string; own: boolean; pages: number[]; passages: { page: number; text: string }[]; foundation: string[] }
export interface PrepTopic { claim: string; element: string; authority: string; ask: string[]; passages: { cite: string; text: string }[] }
export interface WitnessPrep { witness: string; own?: string; exhibits: PrepExhibit[]; said: { cite: string; text: string }[]; topics: PrepTopic[] }

const RULES: Record<Forum, { auth: string; biz: string }> = {
  "nj-state": { auth: "N.J.R.E. 901", biz: "N.J.R.E. 803(c)(6)" },
  dnj: { auth: "Fed. R. Evid. 901", biz: "Fed. R. Evid. 803(6)" },
};
const BUSINESS = /report|log|record|invoice|minutes|policy|manual|memo|e-?mail|letter|inspection|work order|ledger|statement|notice|contract|agreement/i;
const clip = (s: string, n = 300) => { const t = s.replace(/\s+/g, " ").trim().replace(/\s+\d{1,3}\.$/, ""); return t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, "")}…` : t; };

/** Build the preparation for one witness. The witness is found by surname, so "Dana Rivera" also finds "Ms. Rivera". */
export function witnessPrep(witness: string, record: RecordDoc[], forum: Forum, map?: ClaimMap): WitnessPrep {
  const surname = witness.trim().split(/\s+/).pop()!.replace(/[^\p{L}'-]/gu, "");
  if (surname.length < 2) throw new Error("Give the witness's name.");
  const named = new RegExp(`\\b${surname.replace(/[-']/g, "\\$&")}\\b`, "i");
  const own = record.find((d) => d.kind === "transcript" && named.test(d.title));
  const rules = RULES[forum];

  const exhibits: PrepExhibit[] = [], said: WitnessPrep["said"] = [];
  for (const d of record) {
    if (d === own) continue;
    const hits = d.pages.filter((pg) => named.test(pg.text));
    if (!hits.length) continue;
    // A certification, affidavit or statement by the witness is the witness's own words: every sentence of substance is fair game, not only those with the name in them.
    const mine = d.kind !== "transcript" && named.test(d.title);
    const prose = (t: string) => t.length > 40 && (t.match(/\b[a-z]{3,}\b/g)?.length ?? 0) >= 5;
    const passages = (mine ? d.pages : hits).flatMap((pg) => sentences(pg.text.replace(/\n/g, " ")).filter((t) => prose(t) && (mine || named.test(t))).slice(0, mine ? 4 : 2).map((text) => ({ page: pg.n, text: clip(text) }))).slice(0, mine ? 10 : 6);
    if (d.kind === "transcript") { said.push(...passages.map((x) => ({ cite: `${d.aliases[0] ?? d.title} ${x.page}`, text: x.text }))); continue; }
    exhibits.push({ label: d.label, title: d.title, own: mine, pages: hits.map((pg) => pg.n), passages, foundation: [
      `Do you recognize the document marked Exhibit ${d.label}? What is it? (${rules.auth})`,
      "Did you write it, sign it or receive it? When did you first see it?",
      ...(BUSINESS.test(d.title) ? [`Was it made at or near the time of the events it records, by someone with knowledge, and kept in the ordinary course of business? Was making it a regular practice? (${rules.biz})`] : []),
      "Is anything in it inaccurate or incomplete? What, and how do you know?",
    ] });
  }

  const topics: PrepTopic[] = [];
  for (const c of map?.counts ?? []) {
    if (!c.claim) continue;
    for (const e of c.elements) {
      const cue = elementCue(e.element.id);
      const passages = cue ? record.filter((d) => d !== own).flatMap((d) => d.pages.flatMap((pg) => sentences(pg.text.replace(/\n/g, " ")).filter((s) => named.test(s) && cue.test(s)).map((text) => ({ cite: `Ex. ${d.label} at ${pg.n}`, text: clip(text) })))).slice(0, 4) : [];
      // An element belongs in this witness's outline when the record ties the witness to it, or when nothing is pleaded behind it and every witness should be asked.
      if (passages.length || !e.alleged.length) topics.push({ claim: c.claim.name, element: e.element.text, authority: e.element.authority, ask: e.ask, passages });
    }
  }
  return { witness: witness.trim(), own: own ? `Ex. ${own.label} (${own.title})` : undefined, exhibits, said, topics };
}

const p = (text: string, o: { bold?: boolean; indent?: number; after?: number } = {}) => new Paragraph({ children: [new TextRun({ text, bold: o.bold })], indent: o.indent ? { left: o.indent } : undefined, spacing: { after: o.after ?? 100 } });

export function witnessPrepDocx(w: WitnessPrep): Promise<Buffer> {
  const body: Paragraph[] = [p(`DEPOSITION PREPARATION: ${w.witness.toUpperCase()}`, { bold: true, after: 200 })];
  if (w.own) body.push(p(`This witness has already testified: ${w.own}. That transcript is left out below; use it for impeachment at trial.`, { after: 200 }));
  body.push(p("I. BACKGROUND", { bold: true }), ...["Name, employer, position and how long in it.", "Duties at the time of the events in the complaint; who the witness reported to and who reported to the witness.", "What the witness did to prepare: documents reviewed, people spoken to (other than counsel), notes made.", "Prior testimony, statements or interviews about these events."].map((t, i) => p(`${i + 1}. ${t}`, { indent: 240 })), p("", { after: 120 }));
  body.push(p("II. EXHIBITS THAT NAME THE WITNESS", { bold: true }));
  if (!w.exhibits.length) body.push(p("No document in the matter folder names this witness.", { indent: 240 }));
  for (const x of w.exhibits) {
    body.push(p(`Exhibit ${x.label}: ${x.title} (page${x.pages.length === 1 ? "" : "s"} ${x.pages.join(", ")})`, { bold: true, indent: 240 }), ...x.foundation.map((t) => p(t, { indent: 480 })));
    for (const q of x.passages) body.push(p(x.own ? `Page ${q.page}, your words: "${q.text}" Is that still your testimony? What do you base it on: what you saw, what you were told, or a document?` : `Page ${q.page} says: "${q.text}" Is that accurate? What is your basis for saying so?`, { indent: 480 }));
    body.push(p("", { after: 80 }));
  }
  if (w.said.length) body.push(p("III. WHAT OTHER WITNESSES SAID ABOUT THIS ONE", { bold: true }), ...w.said.map((s) => p(`${s.cite}: "${s.text}" Do you agree? If not, what happened instead?`, { indent: 240 })), p("", { after: 120 }));
  if (w.topics.length) {
    body.push(p(`${w.said.length ? "IV" : "III"}. THE ELEMENTS THIS WITNESS CAN SPEAK TO`, { bold: true }));
    for (const t of w.topics) body.push(p(`${t.claim}: ${t.element}`, { bold: true, indent: 240 }), p(t.authority, { indent: 480 }), ...t.ask.map((a) => p(`Ask: ${a}`, { indent: 480 })), ...t.passages.map((q) => p(`${q.cite}: "${q.text}"`, { indent: 480 })), ...(t.passages.length ? [] : [p("Nothing in the record ties this witness to the element yet. Ask what the witness knows.", { indent: 480 })]), p("", { after: 80 }));
  }
  body.push(p("Every quotation is from the record at the cite given. The questions are a skeleton: one fact to a question, documents before characterizations, and close each door before moving on.", { after: 0 }));
  return Packer.toBuffer(new Document({ sections: [{ children: body }] }));
}

/** Read the complaint when it is in the folder, build the preparation, and save it in the notebook. */
export async function prepareWitness(matterDir: string, witness: string, record: RecordDoc[], forum: Forum): Promise<WitnessPrep & { file: string; kept?: string; complaint?: string }> {
  const complaint = (await readdir(matterDir)).find((n) => /complaint/i.test(n) && /\.(?:pdf|docx)$/i.test(n) && !/^~\$/.test(n));
  const map = complaint ? await mapClaims(await readParas(join(matterDir, complaint))).catch(() => undefined) : undefined;
  const w = witnessPrep(witness, record, forum, map);
  const dir = join(matterDir, "Notebook"), file = `Deposition Prep - ${w.witness.replace(/[\\/:*?"<>|]+/g, " ").slice(0, 60)}.docx`;
  await mkdir(dir, { recursive: true });
  const kept = await writeKeeping(join(dir, file), await witnessPrepDocx(w));
  return { ...w, file: join("Notebook", file), kept, complaint };
}
