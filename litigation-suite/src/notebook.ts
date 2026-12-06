// The case notebook: one command, or one menu click, that reads the matter folder and writes the working papers a
// litigator otherwise builds by hand. Everything here is read off the record with a cite; no model is involved.
// The files go in "Notebook" inside the matter folder and are rebuilt, not appended to, each time.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Document, Packer, Paragraph, TextRun } from "docx";
import { indexTranscript } from "./depo.ts";
import { expertDepoTopics, screenExpertReport } from "./experts.ts";
import { limineDocx, spotLimineIssues } from "./limine.ts";
import { chronology, chronologyDocx, exhibitListDocx } from "./trial.ts";
import type { Forum, RecordDoc } from "./types.ts";

const p = (text: string, o: { bold?: boolean; indent?: number; after?: number } = {}) => new Paragraph({ children: [new TextRun({ text, bold: o.bold })], indent: o.indent ? { left: o.indent } : undefined, spacing: { after: o.after ?? 100 } });
const pack = (children: Paragraph[]) => Packer.toBuffer(new Document({ sections: [{ children }] }));
const EXPERT = /\bexpert\b|\breport\b|\bIME\b|engineer|\bM\.?D\b|\bP\.?E\b/i;

export interface Notebook { dir: string; files: string[]; summary: string[] }

export async function buildNotebook(matterDir: string, record: RecordDoc[], forum: Forum, party = "Defendant"): Promise<Notebook> {
  const dir = join(matterDir, "Notebook");
  await mkdir(dir, { recursive: true });
  const files: string[] = [], summary: string[] = [];
  const put = async (name: string, bytes: Buffer) => { await writeFile(join(dir, name), bytes); files.push(name); };

  const events = chronology(record);
  await put("Chronology.docx", await chronologyDocx(events));
  summary.push(`Chronology: ${events.length} dated event${events.length === 1 ? "" : "s"}, each with its record cite.`);

  await put("Exhibit List.docx", await exhibitListDocx(record, party));
  summary.push(`Exhibit list: ${record.length} exhibit${record.length === 1 ? "" : "s"}.`);

  const spots = spotLimineIssues(record);
  if (spots.length) { await put("In Limine Issues.docx", await limineDocx(spots, party)); summary.push(`In limine: ${spots.length} passage${spots.length === 1 ? "" : "s"} worth a motion.`); }
  else summary.push("In limine: nothing in the record tripped the issue spotter.");

  // Depositions: where the fights were. Objections, instructions not to answer, and each exhibit as it was marked.
  const depos = record.filter((d) => d.kind === "transcript");
  if (depos.length) {
    const body: Paragraph[] = [p("DEPOSITION INDEX", { bold: true, after: 200 })];
    let instr = 0;
    for (const d of depos) {
      const ix = indexTranscript(d);
      instr += ix.instructions.length;
      body.push(p(`Ex. ${d.label}: ${d.title}`, { bold: true }),
        p(`Instructions not to answer (${ix.instructions.length})`, { indent: 240 }), ...ix.instructions.map((s) => p(`${s.page}:${s.line}  ${s.text}`, { indent: 480 })),
        p(`Objections (${ix.objections.length})`, { indent: 240 }), ...ix.objections.map((s) => p(`${s.page}:${s.line}  ${s.text}`, { indent: 480 })),
        p(`Exhibits marked (${ix.exhibitsMarked.length})`, { indent: 240 }), ...ix.exhibitsMarked.map((s) => p(`${s.page}:${s.line}  ${s.exhibit}`, { indent: 480 })), p("", { after: 160 }));
    }
    await put("Deposition Index.docx", await pack(body));
    summary.push(`Depositions: ${depos.length} transcript${depos.length === 1 ? "" : "s"} indexed${instr ? `; ${instr} instruction${instr === 1 ? "" : "s"} not to answer, each a possible motion to compel` : ""}.`);
  }

  // Experts: what each report is missing under the rule, and the questions those gaps hand the cross-examiner.
  const reports = record.filter((d) => d.kind === "document" && EXPERT.test(d.title) && d.pages.length >= 2 && /\bopinion|\bconclu|\bdegree of (?:medical|engineering|scientific|professional) (?:certainty|probability)/i.test(d.pages.map((x) => x.text).join(" ")));
  if (reports.length) {
    const body: Paragraph[] = [p("EXPERT REPORTS: SCREEN AND DEPOSITION TOPICS", { bold: true, after: 200 })];
    let n = 0;
    for (const d of reports) {
      const screen = screenExpertReport(d.pages, forum).filter((f) => f.severity !== "info" || f.code !== "OK");
      const topics = expertDepoTopics(screen, []);
      n += screen.filter((f) => f.severity !== "info").length;
      body.push(p(`Ex. ${d.label}: ${d.title}`, { bold: true }), ...screen.map((f) => p(`${f.severity.toUpperCase()}${f.para ? ` (page ${f.para})` : ""}: ${f.message}`, { indent: 240 })),
        p("Deposition topics", { indent: 240, bold: true }), ...topics.map((t, i) => p(`${i + 1}. ${t}`, { indent: 480 })), p("", { after: 160 }));
    }
    await put("Expert Reports.docx", await pack(body));
    summary.push(`Experts: ${reports.length} report${reports.length === 1 ? "" : "s"} screened; ${n} point${n === 1 ? "" : "s"} to raise.`);
  }
  return { dir, files, summary };
}
