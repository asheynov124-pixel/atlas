// Case strategy. The timeline screens are arithmetic on dates and need no model. The case assessment uses the
// model, is built on the proof chart, and is told to argue the other side's case as hard as its own.
import { z } from "zod";
import { computeDeadline } from "./discovery.ts";
import type { Claim } from "./elements.ts";
import type { ModelProvider } from "./model.ts";
import type { ProofChart } from "./trial.ts";
import type { Finding } from "./types.ts";

const addMonths = (iso: string, months: number) => { const d = new Date(`${iso}T00:00:00Z`); const day = d.getUTCDate(); d.setUTCMonth(d.getUTCMonth() + months); if (d.getUTCDate() !== day) d.setUTCDate(0); return d.toISOString().slice(0, 10); };

export interface TcaDates { accrual: string; noticeServed?: string; noticeReceived?: string; suitFiled?: string; lateNoticeMotion?: string }

/**
 * Tort Claims Act timing screen (N.J.S.A. 59:8-8, 59:8-9): notice of claim by the 90th day after accrual; no suit
 * until six months after the notice is received; suit barred two years after accrual; late notice only by motion
 * within one year. Accrual itself is a legal question (discovery rule, minority) the screen does not decide.
 */
export function tcaTimeline(d: TcaDates): Finding[] {
  const out: Finding[] = [];
  const f = (severity: Finding["severity"], code: string, message: string) => out.push({ para: 0, severity, code, message });
  const day90 = computeDeadline(d.accrual, 90, {}), twoYears = addMonths(d.accrual, 24), oneYear = addMonths(d.accrual, 12);
  const raw90 = (() => { const x = new Date(`${d.accrual}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + 90); return x.toISOString().slice(0, 10); })();
  f("info", "TCA_DATES", `Accrual ${d.accrual}. 90th day ${raw90}${day90 !== raw90 ? ` (a weekend; next business day ${day90})` : ""}. One year ${oneYear}. Two years ${twoYears}.`);
  if (!d.noticeServed) f("warn", "TCA_NO_NOTICE", `No notice of claim date given. If none was presented by ${day90}, the claim is barred unless leave to file late was sought by ${oneYear} on a showing of extraordinary circumstances (N.J.S.A. 59:8-8(a), 59:8-9).`);
  else if (d.noticeServed > day90) {
    if (!d.lateNoticeMotion) f("error", "TCA_LATE_NOTICE", `Notice of claim was presented ${d.noticeServed}, after the 90th day (${day90}), and no motion for leave to file late is recorded. The claim is barred (N.J.S.A. 59:8-8(a)).`);
    else if (d.lateNoticeMotion > oneYear) f("error", "TCA_LATE_MOTION", `Leave to file a late notice was sought ${d.lateNoticeMotion}, more than one year after accrual (${oneYear}). The court has no discretion to allow it (N.J.S.A. 59:8-9).`);
    else f("warn", "TCA_LATE_WITH_MOTION", `Notice was late (${d.noticeServed}; due ${day90}) but leave was sought within one year. The question is extraordinary circumstances and substantial prejudice (N.J.S.A. 59:8-9).`);
  } else f("info", "TCA_NOTICE_TIMELY", `Notice of claim presented ${d.noticeServed}, within 90 days.`);
  const received = d.noticeReceived ?? d.noticeServed;
  if (d.suitFiled) {
    if (d.suitFiled > twoYears) f("error", "TCA_TWO_YEARS", `Suit was filed ${d.suitFiled}, more than two years after accrual (${twoYears}). Barred (N.J.S.A. 59:8-8(b)).`);
    if (received && d.suitFiled < addMonths(received, 6)) f("warn", "TCA_PREMATURE", `Suit was filed ${d.suitFiled}, before six months had run from receipt of the notice of claim (${addMonths(received, 6)}) (N.J.S.A. 59:8-8).`);
  } else f("info", "TCA_SUIT_WINDOW", `Suit may be filed from ${received ? addMonths(received, 6) : "six months after the notice is received"} and must be filed by ${twoYears}.`);
  return out;
}

/** LAD timing screen: two years from accrual (Montells v. Haynes, 133 N.J. 282 (1993)). Continuing violations and discrete acts are for the lawyer. */
export function ladTimeline(lastAct: string, suitFiled?: string): Finding[] {
  const due = addMonths(lastAct, 24);
  if (!suitFiled) return [{ para: 0, severity: "info", code: "LAD_DUE", message: `Two years from ${lastAct} is ${due}.` }];
  return [suitFiled > due
    ? { para: 0, severity: "error", code: "LAD_TIME_BARRED", message: `Suit was filed ${suitFiled}, more than two years after the act of ${lastAct} (${due}). Barred unless an earlier or later accrual date applies.` }
    : { para: 0, severity: "info", code: "LAD_TIMELY", message: `Suit filed ${suitFiled} is within two years of ${lastAct} (${due}).` }];
}

const Assessment = z.object({
  ourTheory: z.string().describe("Our case in three sentences a juror would follow."),
  theirTheory: z.string().describe("The adversary's best case in three sentences, stated as their lawyer would."),
  elements: z.array(z.object({ element: z.string(), ourPosition: z.enum(["winning", "even", "losing", "unknown"]), why: z.string(), needed: z.string().describe("The discovery or evidence that would move this element, or 'nothing'.") })),
  motions: z.array(z.object({ motion: z.string(), basis: z.string(), odds: z.enum(["strong", "possible", "long shot"]), when: z.string() })),
  risks: z.array(z.string()).describe("What could go wrong, worst first."),
  nextSteps: z.array(z.string()).describe("Concrete tasks in the order to do them."),
});
export type CaseAssessment = z.infer<typeof Assessment>;

/** A candid case assessment built on the proof chart. It drops any element or motion that is not on the claim's map. */
export async function assessCase(claim: Claim, chart: ProofChart, side: string, posture: string, model: ModelProvider): Promise<CaseAssessment> {
  const ids = new Map([...claim.elements, ...claim.defenses].map((e) => [e.id, e.text]));
  const res = await model.json({
    schema: Assessment,
    system: `You are a senior litigator giving ${side} a candid case assessment. Work only from the proof chart given; do not assume facts. State the adversary's case at full strength before answering it. For each element say where we stand and what evidence would change that. Recommend motions only where the chart supports them, and say honestly when the odds are long. No cheerleading: a client who is told the truth early can plan for it.`,
    user: `CLAIM: ${claim.name}\nPOSTURE: ${posture}\n\nPROOF CHART:\n${chart.map((r) => `[${r.element}] ${ids.get(r.element) ?? ""}\n  assessment: ${r.assessment}; ${r.note}\n${r.evidence.map((e) => `  - ${e.what} (${e.cite}; ${e.witness})`).join("\n") || "  - no evidence"}`).join("\n")}`,
  });
  return { ...res, elements: res.elements.filter((e) => ids.has(e.element)) };
}

export function assessmentText(a: CaseAssessment, claim: Claim): string {
  const text = new Map([...claim.elements, ...claim.defenses].map((e) => [e.id, e.text]));
  return [`OUR THEORY\n${a.ourTheory}`, `THEIR THEORY\n${a.theirTheory}`,
    `ELEMENT BY ELEMENT\n${a.elements.map((e) => `- [${e.ourPosition.toUpperCase()}] ${text.get(e.element)}\n  ${e.why}\n  Needed: ${e.needed}`).join("\n")}`,
    `MOTIONS\n${a.motions.map((m) => `- ${m.motion} (${m.odds}; ${m.when}): ${m.basis}`).join("\n") || "None recommended."}`,
    `RISKS\n${a.risks.map((r) => `- ${r}`).join("\n")}`, `NEXT STEPS\n${a.nextSteps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`].join("\n\n");
}
