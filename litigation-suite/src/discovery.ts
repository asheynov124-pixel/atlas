// Discovery tools that need no AI model: response deadlines, a privilege-log screen, and a screen of the other
// side's written responses for the defects that support a deficiency letter.
import { Document, Packer, Paragraph, TextRun } from "docx";
import type { Finding, Forum, Para } from "./types.ts";

// ---------- Deadlines ----------

export interface DeadlineRule { id: string; label: string; days: number; rule: string; /** Count back from the event instead of forward. */ before?: boolean; note?: string }

/** Response periods, by forum. Each carries its rule so the lawyer can check it; court orders and consent extensions override all of them. */
export const DEADLINES: Record<Forum, DeadlineRule[]> = {
  "nj-state": [
    { id: "rogs", label: "Answers to interrogatories", days: 60, rule: "R. 4:17-4(b)", note: "Consent orders enlarging the time are prohibited." },
    { id: "rfp", label: "Response to request for production", days: 35, rule: "R. 4:18-1(b)(2)", note: "A defendant may instead respond within 50 days after service of the summons and complaint." },
    { id: "rfa", label: "Response to requests for admission", days: 30, rule: "R. 4:22-1", note: "A defendant need not answer before 45 days after service of the summons and complaint." },
    { id: "msj-file", label: "Summary judgment motion served and filed", days: 28, rule: "R. 4:46-1", before: true, note: "Counted back from the return date, which must be no later than 30 days before the scheduled trial date." },
    { id: "msj-opp", label: "Opposition to summary judgment", days: 10, rule: "R. 4:46-1", before: true },
    { id: "msj-reply", label: "Reply on summary judgment", days: 4, rule: "R. 4:46-1", before: true },
  ],
  dnj: [
    { id: "rogs", label: "Answers to interrogatories", days: 30, rule: "Fed. R. Civ. P. 33(b)(2)" },
    { id: "rfp", label: "Response to request for production", days: 30, rule: "Fed. R. Civ. P. 34(b)(2)(A)" },
    { id: "rfa", label: "Response to requests for admission", days: 30, rule: "Fed. R. Civ. P. 36(a)(3)" },
  ],
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (s: string) => new Date(`${s}T00:00:00Z`);

/**
 * Count a period in days. The day of the event is not counted; a period that ends on a Saturday, Sunday or listed
 * holiday runs to the next day that is none of those (R. 1:3-1; Fed. R. Civ. P. 6(a)(1)). Counting back from an
 * event, a last day that falls on a weekend or holiday moves earlier, to the previous business day, which is the
 * safe reading. Holidays are supplied by the caller because the court's list changes yearly.
 */
export function computeDeadline(event: string, days: number, opts: { before?: boolean; holidays?: string[]; /** R. 1:3-1: in a period of less than 7 days, Saturdays, Sundays and legal holidays are not counted. */ shortPeriodsSkipClosedDays?: boolean } = {}): string {
  const d = utc(event);
  const step = opts.before ? -1 : 1;
  const closed = (x: Date) => x.getUTCDay() === 0 || x.getUTCDay() === 6 || (opts.holidays ?? []).includes(iso(x));
  if (opts.shortPeriodsSkipClosedDays && days < 7) { for (let left = days; left > 0;) { d.setUTCDate(d.getUTCDate() + step); if (!closed(d)) left--; } return iso(d); }
  d.setUTCDate(d.getUTCDate() + step * days);
  while (closed(d)) d.setUTCDate(d.getUTCDate() + step);
  return iso(d);
}

export const deadlinesFor = (forum: Forum, event: string, ids: string[], holidays?: string[]) =>
  DEADLINES[forum].filter((r) => ids.includes(r.id)).map((r) => ({ ...r, due: computeDeadline(event, r.days, { before: r.before, holidays, shortPeriodsSkipClosedDays: forum === "nj-state" }) }));

// ---------- Privilege log ----------

/** Parse CSV with quoted fields. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  const head = rows.shift()?.map((h) => h.trim().toLowerCase()) ?? [];
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
}

const col = (row: Record<string, string>, ...names: string[]) => { for (const n of names) for (const k of Object.keys(row)) if (k.includes(n)) return row[k]; return ""; };
const VAGUE = /^(?:(?:e-?mail|letter|memo(?:randum)?|document|communication|correspondence|attachment)s?\s*)?(?:(?:re(?:garding)?|concerning|about)\s+)?(?:legal (?:advice|matters?|issues?)|privileged(?: (?:communication|matter))?|attorney[- ]client(?: (?:communication|privilege))?|work product|confidential)?\.?$/i;

export interface PrivLogOptions { /** Names of lawyers and legal staff; an attorney-client entry should involve at least one. */ attorneys?: string[]; /** E-mail domains inside the privilege (client and firm). Anyone else is a third party. */ insideDomains?: string[] }

/**
 * Screen a privilege log, yours before it goes out or theirs when it comes in. A log must describe each withheld
 * document well enough for the other side to assess the claim without revealing the privileged content
 * (R. 4:10-2(e); Fed. R. Civ. P. 26(b)(5)(A)).
 */
export function checkPrivilegeLog(rows: Record<string, string>[], opts: PrivLogOptions = {}): Finding[] {
  const out: Finding[] = [];
  const attorneys = (opts.attorneys ?? []).map((a) => a.toLowerCase());
  rows.forEach((r, i) => {
    const at = { para: i, num: col(r, "bates", "control", "id", "no") || String(i + 1) };
    const basis = col(r, "privilege", "basis", "claim"), desc = col(r, "description", "subject", "desc"), date = col(r, "date");
    const author = col(r, "author", "from"), to = [col(r, "recipient", "to"), col(r, "cc"), col(r, "bcc")].filter(Boolean).join("; ");
    if (!basis) out.push({ ...at, severity: "error", code: "NO_BASIS", message: "No privilege or protection is asserted for this entry." });
    if (!date) out.push({ ...at, severity: "warn", code: "NO_DATE", message: "No date. The date is needed to test work-product claims and waiver." });
    if (!author) out.push({ ...at, severity: "warn", code: "NO_AUTHOR", message: "No author." });
    if (!desc || VAGUE.test(desc) || desc.split(/\s+/).length < 4)
      out.push({ ...at, severity: "error", code: "VAGUE_DESCRIPTION", message: `Description "${desc || "(blank)"}" does not let the other side assess the claim. Say what kind of document it is and its general subject, for example "E-mail from counsel to risk manager giving legal advice on the notice of claim."` });
    const people = `${author}; ${to}`.toLowerCase();
    if (/attorney|a\/?c\b|acp/i.test(basis) && attorneys.length && !attorneys.some((a) => people.includes(a)) && !/esq|counsel|attorney/i.test(people))
      out.push({ ...at, severity: "warn", code: "NO_LAWYER", message: "Attorney-client privilege is claimed but no lawyer appears as author or recipient. Confirm the communication was made to obtain or give legal advice." });
    if (/work[- ]product|wp\b/i.test(basis) && !/litigation|claim|suit|trial|anticipat/i.test(desc))
      out.push({ ...at, severity: "info", code: "WP_NO_LITIGATION", message: "Work product is claimed but the description does not tie the document to litigation, pending or anticipated." });
    if (opts.insideDomains?.length) {
      const outside = [...people.matchAll(/[\w.+-]+@([\w.-]+\.\w+)/g)].map((m) => m[0]).filter((e) => !opts.insideDomains!.some((d) => e.endsWith(d.toLowerCase())));
      if (outside.length) out.push({ ...at, severity: "warn", code: "THIRD_PARTY", message: `Sent to or from someone outside the privilege (${[...new Set(outside)].join(", ")}). Disclosure to a third party can waive the privilege unless an exception applies.` });
    }
  });
  return out;
}

// ---------- Written discovery responses ----------

const BOILER = /\b(overly? ?broad|unduly burdensome|vague(?: and ambiguous)?|ambiguous|not reasonably calculated|irrelevant|harass(?:ing|ment)|oppressive|disproportionate)\b/gi;

/** Split responses into numbered requests: "RESPONSE TO REQUEST NO. 4:" / "Interrogatory No. 4" / "4." */
export function splitResponses(paras: Para[]): { num: string; text: string; para: number }[] {
  const blocks: { num: string; text: string; para: number; isResponse: boolean }[] = [];
  for (const p of paras) {
    const m = p.text.match(/^\s*((?:RESPONSE|ANSWER)\s+TO\s+)?(?:REQUEST|INTERROGATORY|DEMAND)?(?:\s+FOR\s+\w+)?\s*(?:NO\.?|NUMBER|#)\s*(\d+)\s*[:.]?/i);
    if (m) blocks.push({ num: m[2], text: p.text.slice(m[0].length), para: p.index, isResponse: !!m[1] });
    else if (p.num && /^\d+$/.test(p.num)) blocks.push({ num: p.num, text: p.text, para: p.index, isResponse: false });
    else if (blocks.length && p.text.trim()) blocks[blocks.length - 1].text += " " + p.text;
  }
  // When the request and its response are separate numbered blocks, keep the response.
  const byNum = new Map<string, (typeof blocks)[number]>();
  for (const b of blocks) { const had = byNum.get(b.num); if (!had || b.isResponse || !had.isResponse) byNum.set(b.num, b); }
  return [...byNum.values()].map(({ isResponse: _i, ...r }) => r);
}

/** Screen an adversary's responses (or your own draft) for the defects courts order cured. */
export function checkResponses(paras: Para[], forum: Forum, kind: "rogs" | "rfp"): Finding[] {
  const out: Finding[] = [];
  const general = paras.find((p) => /general objections?/i.test(p.text) && p.text.length < 80);
  if (general) out.push({ para: general.index, severity: "warn", code: "GENERAL_OBJECTIONS", message: `The responses open with general objections.${forum === "nj-state" && kind === "rfp" ? ' R. 4:18-1(b)(4): "General objections to the request as a whole are not permitted and shall be disregarded."' : " An objection must be made to a specific request and state its grounds; a blanket set does not show what, if anything, is being withheld from any answer."}` });
  for (const r of splitResponses(paras)) {
    const at = { para: r.para, num: r.num };
    const objections = [...new Set([...r.text.matchAll(BOILER)].map((m) => m[1].toLowerCase()))];
    // The reason has to sit in the sentence that makes the objection; a reason given for a different objection does not carry over.
    const WHY = /\bbecause\b|\bin that\b|\binsofar as\b|\bas it\b|\bto the extent (?:that )?(?:it|they)\b|\buse of the (?:term|phrase|word)|\bwould require\b|\bit is unclear\b|\bfails to\b/i;
    const bare = [...new Set(r.text.split(/(?<=[.;])\s+/).filter((x) => !WHY.test(x)).flatMap((x) => [...x.matchAll(BOILER)].map((m) => m[1].toLowerCase())))];
    const explains = !bare.length;
    const subjectTo = /subject to(?: and without waiv\w+)?|without waiv\w+|notwithstanding/i.test(r.text);
    const saysWithheld = /\b(?:no|not)\b[^.]{0,60}\bwithh[eo]ld|\bwithh[eo]ld(?:ing)?\b[^.]{0,80}\b(?:on the basis|pursuant|privilege)|are being withheld|will be withheld/i.test(r.text);
    if (objections.length && !explains)
      out.push({ ...at, severity: "warn", code: "BOILERPLATE", message: `Objects that the request is ${bare.join(", ")} without saying why.${forum === "dnj" ? " Fed. R. Civ. P. 33(b)(4) and 34(b)(2)(B) require the grounds to be stated with specificity." : " An objection should state its reasons so the request can be narrowed or the objection tested."}` });
    if (objections.length && subjectTo && !saysWithheld)
      out.push({ ...at, severity: "error", code: "WITHHOLDING_UNSTATED", message: `Answers "subject to" objections without saying whether anything is being withheld.${forum === "dnj" && kind === "rfp" ? " Fed. R. Civ. P. 34(b)(2)(C) requires that statement." : forum === "nj-state" && kind === "rfp" ? " R. 4:18-1(c) requires a certification that the production is complete and accurate; ask for it." : " The requesting party cannot tell whether the answer is complete."}` });
    if (/\bprivilege|work[- ]product\b/i.test(r.text) && !/privilege log/i.test(r.text))
      out.push({ ...at, severity: "warn", code: "NO_PRIVILEGE_LOG", message: `Asserts privilege without referring to a privilege log (${forum === "dnj" ? "Fed. R. Civ. P. 26(b)(5)(A)" : "R. 4:10-2(e)"}).` });
    if (kind === "rfp" && /will (?:be )?produced?|will produce/i.test(r.text) && !/\b(?:by|on|within)\b[^.]{0,40}(?:\d|days)|bates|herewith|attached|enclosed/i.test(r.text))
      out.push({ ...at, severity: "warn", code: "NO_PRODUCTION_DATE", message: "Promises production without a date or a Bates range." });
    if (/see (?:the )?(?:documents?|records?|production|answer to)\b/i.test(r.text) && kind === "rogs" && !/bates|[A-Z]{2,}\d{4,}|no\.\s*\d+/i.test(r.text))
      out.push({ ...at, severity: "warn", code: "VAGUE_REFERENCE", message: "Answers by pointing to documents without identifying them. A reference to records must be specific enough to locate the answer." });
    if (r.text.replace(/\s+/g, " ").trim().length < 12)
      out.push({ ...at, severity: "error", code: "NO_ANSWER", message: "No answer was given." });
  }
  return out;
}

/** Draft a deficiency letter from the screen. Bracketed text is for the lawyer to finish. */
export async function deficiencyLetter(findings: Finding[], forum: Forum, kind: "rogs" | "rfp"): Promise<Buffer> {
  const what = kind === "rogs" ? "answers to interrogatories" : "responses to the request for production of documents";
  const P = (text: string, bold = false) => new Paragraph({ children: [new TextRun({ text, bold })], spacing: { after: 200 } });
  const byNum = new Map<string, Finding[]>();
  for (const f of findings.filter((x) => x.num && x.severity !== "info")) byNum.set(f.num!, [...(byNum.get(f.num!) ?? []), f]);
  const body = [
    P("[Date]"), P("[Counsel name and address]"), P("Re: [Caption and docket number]", true), P("Dear [Counsel]:"),
    P(`I write about your client's ${what}, served [date]. Several are deficient. I set them out below so that we can resolve this without motion practice${forum === "dnj" ? ", as L. Civ. R. 37.1 requires us to try to do" : ""}.`),
    ...findings.filter((f) => f.code === "GENERAL_OBJECTIONS").map((f) => P(`General objections. ${f.message}`)),
    ...[...byNum.entries()].sort((a, b) => +a[0] - +b[0]).flatMap(([num, fs]) => [P(`${kind === "rogs" ? "Interrogatory" : "Request"} No. ${num}`, true), ...fs.map((f) => P(f.message))]),
    P(`Please serve amended ${kind === "rogs" ? "answers" : "responses"} within [10] days. If I do not have them by then I will ask the Court for relief.`),
    P("Very truly yours,"), P("[Name]"),
  ];
  return Packer.toBuffer(new Document({ sections: [{ children: body }] }));
}
