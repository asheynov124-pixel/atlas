// Trial preparation: a chronology read straight off the record, an exhibit list, and a proof chart that
// shows which elements have evidence behind them and which do not.
import { Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import { z } from "zod";
import { sentences, stripCourtStamp } from "./citator.ts";
import type { Claim } from "./elements.ts";
import type { ModelProvider } from "./model.ts";
import type { RecordDoc } from "./types.ts";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DATE = new RegExp(String.raw`\b(?:(${MONTHS.join("|")}|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+((?:19|20)\d{2})|(\d{1,2})\/(\d{1,2})\/((?:19|20)?\d{2}))\b`, "gi");

export interface Event { date: string; text: string; cite: string }

/** Every dated statement in the record, in date order, each with its cite. Deterministic; a date in the record is all it needs. */
export function chronology(record: RecordDoc[]): Event[] {
  const out: Event[] = [];
  const seen = new Set<string>();
  for (const d of record)
    for (const p of d.pages) {
      const lines = p.lines ? Object.entries(p.lines).map(([l, t]) => ({ line: +l, t })) : undefined;
      for (const s of sentences(stripCourtStamp(p.text.replace(/\n/g, " ")))) {
        // A lawyer marking an exhibit or a discovery request restating its own subject is not an event.
        if (/marked for identification|\bmark this document\b|^\s*(?:DOCUMENT REQUEST|INTERROGATORY|REQUEST FOR)\b/i.test(s)) continue;
        for (const m of s.matchAll(DATE)) {
          let y: number, mo: number, day: number;
          if (m[1]) { mo = MONTHS.findIndex((x) => x.startsWith(m[1].toLowerCase().slice(0, 3))) + 1; day = +m[2]; y = +m[3]; }
          else { mo = +m[4]; day = +m[5]; y = +m[6] < 100 ? 2000 + +m[6] : +m[6]; }
          if (mo < 1 || mo > 12 || day < 1 || day > 31) continue;
          const date = `${y}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const line = lines?.find((l) => l.t.includes(m[0]))?.line;
          const cite = `Ex. ${d.label} at ${p.n}${line ? `:${line}` : ""}`;
          const key = `${date}|${cite}|${s.slice(0, 60)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ date, text: s.trim().replace(/\s+\d{1,3}\.$/, ""), cite });
        }
      }
    }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.cite.localeCompare(b.cite));
}

const cell = (text: string, bold = false, width = 25) => new TableCell({ width: { size: width, type: WidthType.PERCENTAGE }, children: [new Paragraph({ children: [new TextRun({ text, bold })] })] });
const table = (head: string[], rows: string[][], widths: number[]) => new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [new TableRow({ children: head.map((h, i) => cell(h, true, widths[i])) }), ...rows.map((r) => new TableRow({ children: r.map((c, i) => cell(c, false, widths[i])) }))] });
const doc = (title: string, t: Table) => Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph({ children: [new TextRun({ text: title, bold: true })], spacing: { after: 240 } }), t] }] }));

export const chronologyDocx = (events: Event[]) => doc("CHRONOLOGY", table(["Date", "Event (as stated in the record)", "Source"], events.map((e) => [e.date, e.text, e.cite]), [15, 65, 20]));

/** Exhibit list for the pretrial exchange. Objection columns are left for the lawyer. */
export const exhibitListDocx = (record: RecordDoc[], party: string) =>
  doc(`${party.toUpperCase()}'S EXHIBIT LIST`, table(["Ex.", "Description", "Pages", "Offered through", "Objection / ruling"], record.map((d) => [d.label, d.title, String(d.pages.length), "", ""]), [8, 42, 10, 20, 20]));

const Chart = z.object({ rows: z.array(z.object({ element: z.string(), evidence: z.array(z.object({ cite: z.string(), what: z.string(), witness: z.string() })), assessment: z.enum(["strong", "contested", "thin", "none"]), note: z.string() })) });
export type ProofChart = z.infer<typeof Chart>["rows"];

/** Element-by-element proof chart: what proves each element, through whom, and where the holes are. */
export async function proofChart(claim: Claim, record: RecordDoc[], side: string, model: ModelProvider): Promise<ProofChart> {
  const res = await model.json({
    schema: Chart,
    system: `You build trial proof charts for ${side}. For each element or defense, list the evidence in the record that bears on it (with exhibit cite and the witness who can sponsor it), then assess candidly: strong, contested, thin or none. Use only the record given. An honest "none" is worth more than a stretch.`,
    user: `CLAIM: ${claim.name}\n\n${[...claim.elements, ...claim.defenses].map((e) => `[${e.id}] ${e.text}`).join("\n")}\n\nRECORD:\n${record.map((d) => `Ex. ${d.label} (${d.title}):\n${d.pages.map((p) => `[page ${p.n}] ${p.text}`).join("\n")}`).join("\n\n")}`,
  });
  // Evidence that cites an exhibit not in the record, or a page that exhibit does not have, is dropped; an element
  // left with nothing is marked "none" whatever the model thought of it.
  return res.rows.map((r) => {
    const evidence = r.evidence.filter((e) => {
      const m = e.cite.match(/Ex(?:h(?:ibit)?)?\.?\s*([A-Z]{1,2}|\d{1,3})\b(?:\D{0,12}?(\d{1,4}))?/i);
      const d = m && record.find((x) => x.label === m[1].toUpperCase());
      return !!d && (!m![2] || d.pages.some((p) => p.n === +m![2]));
    });
    return { ...r, evidence, assessment: evidence.length ? r.assessment : "none" as const };
  });
}

export const proofChartDocx = (rows: ProofChart, claim: Claim) => {
  const text = new Map([...claim.elements, ...claim.defenses].map((e) => [e.id, e.text]));
  return doc(`PROOF CHART: ${claim.name.toUpperCase()}`, table(["Element", "Evidence", "Assessment", "Note"], rows.map((r) => [text.get(r.element) ?? r.element, r.evidence.map((e) => `${e.what} (${e.cite}; ${e.witness})`).join("\n") || "None found", r.assessment, r.note]), [25, 40, 12, 23]));
};
