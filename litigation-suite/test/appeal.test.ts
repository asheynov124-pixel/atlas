import { test } from "node:test";
import assert from "node:assert/strict";
import { agencyAppealTimeline, checkAppellateBrief } from "../src/appeal.ts";

test("agency appeal: 45 days from service, rolled off a weekend, with the 30-day outside date", () => {
  const t = agencyAppealTimeline({ served: "2026-09-25" });          // day 45 is Monday 2026-11-09
  assert.match(t.find((f) => f.code === "NOTICE_OF_APPEAL")!.message, /due 2026-11-09 \(Monday\)/);
  const sat = agencyAppealTimeline({ served: "2026-09-23" });        // day 45 is Saturday 2026-11-07
  assert.match(sat.find((f) => f.code === "NOTICE_OF_APPEAL")!.message, /due 2026-11-09 \(Monday\)/);
  assert.equal(agencyAppealTimeline({ served: "2026-09-25", filed: "2026-11-09" }).some((f) => f.code === "TIMELY"), true);
  assert.equal(agencyAppealTimeline({ served: "2026-09-25", filed: "2026-11-20" }).some((f) => f.code === "LATE_CURABLE"), true);
  assert.equal(agencyAppealTimeline({ served: "2026-09-25", filed: "2027-01-15" }).some((f) => f.code === "LATE"), true);
});

test("appellate brief: a point heading must say where the ruling is, or that the issue was not raised below", () => {
  const P = (text: string, index: number) => ({ text, index });
  const brief = ["TABLE OF JUDGMENTS, ORDERS AND RULINGS", "PROCEDURAL HISTORY", "The Board issued its final decision on May 1, 2026. Pa12.", "STATEMENT OF FACTS", "Appellant worked for the County for nine years. Pa3; 1T15.",
    "POINT I: THE BOARD'S DECISION WAS ARBITRARY BECAUSE IT IGNORED THE ONLY MEDICAL TESTIMONY IN THE RECORD (Pa12-14)", "The decision is arbitrary, capricious, or unreasonable. In re Stallworth, 208 N.J. 182, 194 (2011).",
    "POINT II: THE BOARD APPLIED THE WRONG STATUTE", "It did.", "POINT III: THE PENALTY WAS DISPROPORTIONATE (Not Raised Below)", "It was.", "CONCLUSION", "The decision should be reversed."].map(P);
  const f = checkAppellateBrief(brief as never);
  assert.deepEqual(f.filter((x) => x.code === "HEADING_NO_RECORD_PLACE").map((x) => x.para), [7]);
  assert.equal(f.some((x) => x.code === "NO_SECTION" || x.code === "NO_STANDARD" || x.code === "NO_APPENDIX_CITES"), false);
});
