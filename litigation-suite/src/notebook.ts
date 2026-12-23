// The case notebook: one command, or one menu click, that reads the matter folder and writes the working papers a
// litigator otherwise builds by hand. Everything here is read off the record with a cite; no model is involved.
// The files go in "Notebook" inside the matter folder and are rebuilt, not appended to, each time. One the lawyer has
// edited since the last build is kept beside the new one.
import { mkdir } from "node:fs/promises";
import { writeKeeping } from "./keep.ts";
import { join } from "node:path";
import { Document, Packer, Paragraph, TextRun } from "docx";
import { digestDeposition, findImpeachment, indexTranscript } from "./depo.ts";
import { checkPremises, expertDepoTopics, expertMotionOutline, screenExpertReport } from "./experts.ts";
import type { ModelProvider } from "./model.ts";
import { readdir } from "node:fs/promises";
import { mapClaims } from "./claimmap.ts";
import { chargeDocx, limineDocx, spotLimineIssues } from "./limine.ts";
import { readParas } from "./toa.ts";
import { chronology, chronologyDocx, exhibitListDocx } from "./trial.ts";
import { unreadNote } from "./record.ts";
import type { Forum, RecordDoc } from "./types.ts";

const p = (text: string, o: { bold?: boolean; indent?: number; after?: number } = {}) => new Paragraph({ children: [new TextRun({ text, bold: o.bold })], indent: o.indent ? { left: o.indent } : undefined, spacing: { after: o.after ?? 100 } });
const pack = (children: Paragraph[]) => Packer.toBuffer(new Document({ sections: [{ children }] }));
const EXPERT = /\bexpert\b|\breport\b|\bIME\b|engineer|\bM\.?D\b|\bP\.?E\b/i;

const putter = (dir: string, files: string[], summary: string[]) => async (name: string, bytes: Buffer) => {
  const kept = await writeKeeping(join(dir, name), bytes);
  files.push(name);
  if (kept) summary.push(`You had edited "${name}". Your version is kept as "${kept}".`);
};
export interface Notebook { dir: string; files: string[]; summary: string[] }

export async function buildNotebook(matterDir: string, record: RecordDoc[], forum: Forum, party = "Defendant"): Promise<Notebook> {
  const dir = join(matterDir, "Notebook");
  await mkdir(dir, { recursive: true });
  const files: string[] = [], summary: string[] = [];
  const put = putter(dir, files, summary);
  for (const d of record) if (d.unread) summary.push(`NOT READ. ${unreadNote(`Ex. ${d.label}`, d.unread)}`);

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
      // The same findings, arranged as the motion: the standard first, then each ground with the pages that carry it.
      const motion = expertMotionOutline(d.title, screen, forum);
      if (motion) await put(`Motion to Bar - Ex. ${d.label} ${d.title.replace(/[\/:*?"<>|]+/g, " ").slice(0, 50)} (outline).docx`, await pack([p(motion.heading, { bold: true, after: 200 }), p("THE STANDARD", { bold: true }), ...motion.standard.map((t) => p(t, { indent: 240, after: 140 })),
        p("GROUNDS", { bold: true }), ...motion.grounds.flatMap((g, i) => [p(`${i + 1}. ${g.ground}`, { bold: true, indent: 240 }), ...g.points.map((t) => p(t, { indent: 480 }))]),
        p("Each quotation is from the report at the page given. Read the report before filing: a reason may sit on another page.", { after: 0 })]));
    }
    await put("Expert Reports.docx", await pack(body));
    summary.push(`Experts: ${reports.length} report${reports.length === 1 ? "" : "s"} screened; ${n} point${n === 1 ? "" : "s"} to raise.`);
  }
  // Requests to charge and verdict-sheet questions, one set for each claim the complaint pleads, when the complaint is in the folder.
  const complaint = (await readdir(matterDir)).find((n) => /complaint/i.test(n) && /\.(?:pdf|docx)$/i.test(n) && !/^~\$/.test(n));
  if (complaint) {
    try {
      const claims = [...new Map((await mapClaims(await readParas(join(matterDir, complaint)))).counts.filter((c) => c.claim).map((c) => [c.claim!.id, c.claim!])).values()];
      for (const c of claims) await put(`Requests to Charge - ${c.name.replace(/\s*\(.*$/, "").replace(/[\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 70)}.docx`, await chargeDocx(c, party));
      summary.push(claims.length ? `Requests to charge and verdict-sheet questions: ${claims.length} claim${claims.length === 1 ? "" : "s"} from "${complaint}".` : `"${complaint}" was read, but none of its counts matched an element map, so no requests to charge were drafted.`);
    } catch (e) { summary.push(`Requests to charge: "${complaint}" could not be read (${String((e as Error).message ?? e).slice(0, 120)}).`); }
  } else summary.push("Requests to charge: put the complaint in the matter folder (a file with \"complaint\" in its name) and build again.");
  return { dir, files, summary };
}

const isReport = (d: RecordDoc) => d.kind === "document" && EXPERT.test(d.title) && d.pages.length >= 2;

/**
 * The part of the notebook that needs a reader: a digest of each deposition, testimony that conflicts with a document,
 * and each expert's assumptions tested against the record. Every quotation is checked against the exhibit before it is
 * kept, so what is written here can be found where it says. `side` is the client, e.g. "the defendant Township".
 */
export async function buildAiNotebook(matterDir: string, record: RecordDoc[], forum: Forum, model: ModelProvider, side: string, log: (s: string) => void = () => {}): Promise<Notebook> {
  const dir = join(matterDir, "Notebook");
  await mkdir(dir, { recursive: true });
  const files: string[] = [], summary: string[] = [];
  const put = putter(dir, files, summary);
  const depos = record.filter((d) => d.kind === "transcript"), reports = record.filter(isReport);
  if (depos.length) {
    const body: Paragraph[] = [p(`DEPOSITION DIGESTS AND IMPEACHMENT (read by ${model.name}; every quotation checked against the transcript)`, { bold: true, after: 200 })];
    let topicsN = 0, conflictsN = 0;
    for (const d of depos) {
      log(`Reading Ex. ${d.label}: ${d.title}`);
      const topics = await digestDeposition(d, model, side), conflicts = await findImpeachment(d, record, model);
      topicsN += topics.length; conflictsN += conflicts.length;
      body.push(p(`Ex. ${d.label}: ${d.title}`, { bold: true }),
        ...topics.flatMap((t) => [p(`${t.cite}  [${t.helps === "us" ? "helps" : t.helps === "them" ? "hurts" : "neutral"}]  ${t.title}`, { indent: 240, bold: true }), p(t.summary, { indent: 480 }), ...(t.quote ? [p(`"${t.quote}"`, { indent: 480 })] : [])]),
        p(`Testimony that conflicts with a document (${conflicts.length})`, { indent: 240, bold: true }),
        ...conflicts.flatMap((c) => [p(`${c.testimony.cite}: "${c.testimony.quote}"`, { indent: 480 }), p(`against ${c.other.cite}: "${c.other.quote}"`, { indent: 480 }), p(c.why, { indent: 480, after: 160 })]), p("", { after: 160 }));
    }
    await put("Deposition Digests (AI).docx", await pack(body));
    summary.push(`Depositions: ${topicsN} topic${topicsN === 1 ? "" : "s"} digested; ${conflictsN} conflict${conflictsN === 1 ? "" : "s"} between testimony and a document.`);
  }
  if (reports.length) {
    const body: Paragraph[] = [p(`EXPERT PREMISES TESTED AGAINST THE RECORD (read by ${model.name})`, { bold: true, after: 200 })];
    let bad = 0;
    for (const d of reports) {
      log(`Reading Ex. ${d.label}: ${d.title}`);
      const prem = await checkPremises(d, record, model);
      bad += prem.filter((x) => x.status !== "supported").length;
      body.push(p(`Ex. ${d.label}: ${d.title}`, { bold: true }),
        ...prem.flatMap((x) => [p(`${x.status.toUpperCase()}  ${x.reportCite}: "${x.assumed}"`, { indent: 240 }), ...(x.recordCite ? [p(`${x.recordCite}: "${x.record}"`, { indent: 480 })] : []), p(x.why, { indent: 480, after: 140 })]),
        p("Deposition topics", { indent: 240, bold: true }), ...expertDepoTopics(screenExpertReport(d.pages, forum), prem).map((t, i) => p(`${i + 1}. ${t}`, { indent: 480 })), p("", { after: 160 }));
    }
    await put("Expert Premises (AI).docx", await pack(body));
    summary.push(`Experts: ${bad} assumption${bad === 1 ? "" : "s"} the record contradicts or does not contain.`);
  }
  if (!files.length) summary.push("No transcripts or expert reports were found in the matter folder.");
  return { dir, files, summary };
}
