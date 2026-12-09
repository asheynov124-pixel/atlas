import { settings } from "@/config/settings";

const p = settings.pricesUSD;

/** Estimated Claude cost from reported token usage × settings prices (§11). */
export function claudeCostUSD(model: string, inputTokens: number, outputTokens: number): number {
  if (model.includes("sonnet")) {
    return (inputTokens / 1e6) * p.sonnetInPerM + (outputTokens / 1e6) * p.sonnetOutPerM;
  }
  const mult = inputTokens > p.haikuLongPromptThreshold ? p.haikuLongPromptMultiplier : 1;
  return ((inputTokens / 1e6) * p.haikuInPerM + (outputTokens / 1e6) * p.haikuOutPerM) * mult;
}

/** Exa search estimate when the response carries no costDollars: one search + contents per page. */
export function exaSearchCostUSD(pagesWithContents: number): number {
  return p.exaSearchPer1k / 1000 + (pagesWithContents * p.exaContentsPer1kPages) / 1000;
}

export function exaMonitorRunsCostUSD(runs: number): number {
  return (runs * p.exaMonitorRunPer1k) / 1000;
}
