import { docFor, findRecordCites, findUnpublished } from "./cites.ts";
import { resolve } from "./record.ts";
import type { Finding, Forum, Para, RecordDoc, RecordCite } from "./types.ts";

const RULE = {
  "nj-state": { fact: "R. 4:46-2(a)", response: "R. 4:46-2(b)" },
  dnj: { fact: "L. Civ. R. 56.1(a)", response: "L. Civ. R. 56.1(a)" },
} as const;

const STOP = new Set("that this with from were have been will would which their there about after before under over into upon when what where while than then them they also such only other said says plaintiff plaintiffs defendant defendants township exhibit".split(" "));
const stem = (w: string) => w.toLowerCase().replace(/[^a-z]/g, "").replace(/(ing|ed|es|s)$/, "");
const words = (s: string) => s.split(/\s+/).map(stem).filter((w) => w.length >= 4 && !STOP.has(w));

/** Numbers, dollar amounts and years asserted in a statement of fact. */
function figures(s: string): string[] {
  return [...s.matchAll(/\$?\d[\d,]*(?:\.\d+)?/g)].map((m) => m[0]).filter((f) => f.startsWith("$") || f.replace(/\D/g, "").length >= 2).map((f) => f.replace(/[$,]/g, "").replace(/\.$/, ""));
}

export interface CheckOptions { forum: Forum; /** "sumf": every numbered paragraph must cite the record. */ mode: "sumf" | "brief" }

/** Check every record cite in a document against the indexed record. Deterministic: no AI model is involved. */
export function checkDocument(paras: Para[], record: RecordDoc[], opts: CheckOptions): Finding[] {
  const findings: Finding[] = [];
  const rule = RULE[opts.forum];
  const missing = new Map<string, { count: number; finding: Finding }>();
  let carry: RecordCite | undefined;
  for (const p of paras) {
    if (!p.text.trim()) continue;
    const at = { para: p.index, num: p.num };
    const cites = findRecordCites(p.text, record, carry);
    if (cites.length) carry = cites[cites.length - 1];
    if (opts.mode === "sumf" && p.num && cites.length === 0)
      findings.push({ ...at, severity: "error", code: "NO_RECORD_CITE", message: `Paragraph ${p.num} cites nothing in the motion record. ${rule.fact} requires a record citation for each fact.` });

    let statement = p.text;
    // Drop each cite and the rest of its citation sentence ("Exh. 19 § 5.1.4; Defs. 1266."), so section and Bates
    // numbers that belong to the citation are not mistaken for facts the passage must contain.
    for (const c of [...cites].reverse()) {
      const tail = statement.slice(c.end).search(/\.["”’)]?\s+(?=[A-Z][a-z]+,?\s+[a-z])/);
      statement = statement.slice(0, c.start) + (tail < 0 ? "" : statement.slice(c.end + tail));
    }
    const passages: string[] = [];
    let pinpointed = false;
    for (const c of cites) {
      const doc = docFor(c, record);
      if (!doc) {
        // One finding per missing exhibit, not one per cite: a statement can cite the same absent transcript a hundred times.
        const key = c.label ?? c.alias ?? c.raw, seen = missing.get(key);
        if (seen) { seen.count++; seen.finding.message = `Exhibit ${key} is not in the record folder. It is cited ${seen.count} times, first here; none of those cites could be checked.`; }
        else { const finding: Finding = { ...at, severity: "error", code: "UNKNOWN_EXHIBIT", cite: c.raw, message: `"${c.raw}" points to an exhibit that is not in the record folder.` }; missing.set(key, { count: 1, finding }); findings.push(finding); }
        continue;
      }
      if (c.loc.kind === "whole") { findings.push({ ...at, severity: "info", code: "NO_PINPOINT", cite: c.raw, message: `"${c.raw}" has no page, line or paragraph pinpoint.` }); continue; }
      const r = resolve(doc, c.loc);
      if (!r.ok) { findings.push({ ...at, severity: "error", code: "CITE_NOT_FOUND", cite: c.raw, message: `"${c.raw}": ${r.reason}.` }); continue; }
      pinpointed = true;
      passages.push(r.passage);
      findings.push({ ...at, severity: "info", code: "PASSAGE", cite: c.raw, message: `Record text at ${c.raw}`, passage: r.passage });
    }
    if (pinpointed) {
      const hay = passages.join(" ");
      const hayNums = hay.replace(/(\d),(?=\d{3})/g, "$1");
      const missing = [...new Set(figures(statement))].filter((f) => !new RegExp(`(?<![\\d.])${f.replace(".", "\\.")}(?![\\d])`).test(hayNums) && f !== p.num);
      if (missing.length)
        findings.push({ ...at, severity: "warn", code: "FIGURE_NOT_IN_PASSAGE", message: `The cited passage does not contain ${missing.map((f) => `"${f}"`).join(", ")}. Check the date or amount against the record.`, passage: hay });
      const want = [...new Set(words(statement))];
      const have = new Set(words(hay));
      const hit = want.filter((w) => have.has(w)).length;
      if (want.length >= 4 && hit / want.length < 0.34)
        findings.push({ ...at, severity: "warn", code: "WEAK_SUPPORT", message: `Only ${hit} of ${want.length} key words in this statement appear in the cited passage. It may not support the statement (word-overlap screen, not a legal judgment).`, passage: hay });
    }
    const unpub = findUnpublished(p.text);
    if (unpub.length)
      findings.push({ ...at, severity: opts.forum === "nj-state" ? "warn" : "info", code: "UNPUBLISHED", cite: unpub.join("; "),
        message: opts.forum === "nj-state"
          ? `Unpublished opinion cited (${unpub.join("; ")}). R. 1:36-3: not precedent, and may be cited to the court only if the court and all parties are served with it and with all contrary unpublished opinions known to counsel.`
          : `Unpublished opinion cited (${unpub.join("; ")}). Confirm its weight and attach a copy if the judge's preferences require one.` });
  }
  return findings;
}

/** Check a responding statement against the movant's: every paragraph answered, every dispute backed by the record. */
export function checkResponse(movant: Para[], response: Para[], record: RecordDoc[], forum: Forum): Finding[] {
  const rule = RULE[forum];
  const findings: Finding[] = [];
  const answers = new Map(response.filter((p) => p.num).map((p) => [p.num!, p]));
  for (const m of movant.filter((p) => p.num)) {
    const a = answers.get(m.num!);
    if (!a) { findings.push({ para: m.index, num: m.num, severity: "error", code: "UNANSWERED", message: `Movant's paragraph ${m.num} has no response. Under ${rule.response} an unanswered fact is deemed admitted.` }); continue; }
    const disputes = /\b(den(y|ied|ies)|disput)/i.test(a.text);
    const admits = /\b(admit|undisputed)/i.test(a.text);
    if (disputes && findRecordCites(a.text, record).length === 0)
      findings.push({ para: a.index, num: a.num, severity: "error", code: "DISPUTE_WITHOUT_CITE", message: `Response ${a.num} disputes the fact but cites nothing in the record. ${rule.response} requires a record citation for each dispute.` });
    if (!disputes && !admits)
      findings.push({ para: a.index, num: a.num, severity: "warn", code: "UNCLEAR_RESPONSE", message: `Response ${a.num} neither admits nor disputes the fact.` });
  }
  return [...findings, ...checkDocument(response, record, { forum, mode: "brief" }).filter((f) => f.code !== "PASSAGE")];
}

export const summarize = (f: Finding[]) => ({
  errors: f.filter((x) => x.severity === "error").length,
  warnings: f.filter((x) => x.severity === "warn").length,
  citesVerified: f.filter((x) => x.code === "PASSAGE").length,
});
