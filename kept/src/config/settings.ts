/**
 * Every model name, price, cap and limit Kept uses lives here (BUILD.md §5).
 * Prices are dated; the monthly drift check in RUNBOOK.md compares them with the vendor pages.
 */
export const settings = {
  models: { default: "claude-haiku-5-5", deep: "claude-sonnet-5-5" },

  /** USD, dated 2026-12-01. Recheck monthly. */
  pricesUSD: {
    datedAt: "2026-12-01",
    haikuInPerM: 0.1,
    haikuOutPerM: 0.5,
    /** Haiku prices apply to prompts up to this many tokens; above it they are ×5. */
    haikuLongPromptThreshold: 100_000,
    haikuLongPromptMultiplier: 5,
    sonnetInPerM: 2.0,
    sonnetOutPerM: 10.0,
    exaSearchPer1k: 7.0,
    exaContentsPer1kPages: 1.0,
    exaMonitorRunPer1k: 2.0,
  },

  budget: { monthlyUSD: 45, paceBurstMultiplier: 3, deeperPerDay: 5 },
  dormant: { recheckEveryDays: 30, lifetimeDays: 180, maxDueChecksPerDay: 60, max: 1500 },
  active: { dailyIntervalHours: 24, weeklyIntervalHours: 168, maxActive: 100 },
  search: { resultsDefault: 8, textTokensPerResult: 1500, resultsDeeper: 12, textTokensDeeper: 2500 },
  courtlistener: {
    /** Verified against /api/rest/v4/courts/ on 2026-12-08. */
    searchCourts: ["nj", "njsuperctappdiv", "njd", "ca3", "scotus"],
    /** SCOTUS search alerts have no webhooks, so SCOTUS is search-only. */
    alertCourts: ["nj", "njsuperctappdiv", "njd", "ca3"],
    resultsPerSearch: 5,
    courtNames: {
      nj: "NJ Supreme Court",
      njsuperctappdiv: "App. Div.",
      njd: "D.N.J.",
      ca3: "3d Cir.",
      scotus: "U.S. Supreme Court",
    } as Record<string, string>,
  },
  materiality: { leanDays: 14, minConfidence: 0.6 },
  replay: { max: 50, batchSize: 5 },

  /** Daily batch job: four cron slots share maxDueChecksPerDay; each slot stays under Vercel's 300-second limit. */
  batch: { slots: 4, perSlotMax: 15, slotTimeBudgetMs: 240_000 },

  /** Rough characters-per-token used to cap Exa text by tokens. */
  charsPerToken: 4,
} as const;

export type Settings = typeof settings;
