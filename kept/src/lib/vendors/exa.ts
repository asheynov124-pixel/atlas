import "server-only";
import { env } from "@/lib/env";
import { exaSearchCostUSD } from "@/lib/cost";
import { logUsage } from "@/lib/usage";
import { ProviderError } from "@/lib/vendors/provider-error";

/** Exa REST client (https://exa.ai/docs). Search for answers and re-checks; Monitors for active Threads. */
const BASE = "https://api.exa.ai";

async function exaFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { "content-type": "application/json", "x-api-key": env("EXA_API_KEY"), ...(init.headers ?? {}) },
      cache: "no-store",
    });
  } catch (e) {
    throw new ProviderError("exa", "network", e instanceof Error ? e.message : "network error");
  }
  if (res.ok) {
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }
  const body = await res.text().catch(() => "");
  const msg = body.slice(0, 300);
  if (res.status === 402 || /credit|balance|insufficient/i.test(msg)) {
    throw new ProviderError("exa", "out_of_credit", `credit error (${res.status})`, res.status);
  }
  if (res.status === 401 || res.status === 403) throw new ProviderError("exa", "auth", `not authorised (${res.status}) ${msg}`, res.status);
  if (res.status === 404) throw new ProviderError("exa", "not_found", `not found ${path}`, 404);
  if (res.status === 429) {
    const ra = Number(res.headers.get("retry-after"));
    throw new ProviderError("exa", "rate_limited", "rate limited", 429, Number.isFinite(ra) ? ra * 1000 : undefined);
  }
  if (res.status === 400 || res.status === 422) throw new ProviderError("exa", "bad_request", `bad request: ${msg}`, res.status);
  throw new ProviderError("exa", "http", `HTTP ${res.status}: ${msg}`, res.status);
}

// ---------- Search ----------

export interface ExaResult {
  id?: string;
  title?: string | null;
  url: string;
  publishedDate?: string | null;
  author?: string | null;
  text?: string;
  highlights?: string[];
}

export interface ExaSearchParams {
  query: string;
  numResults: number;
  includeDomains?: string[];
  excludeDomains?: string[];
  startPublishedDate?: string;
  endPublishedDate?: string;
  /** Full text capped at this many characters per result; omit for highlights only. */
  textMaxCharacters?: number;
  highlights?: boolean;
}

export interface ExaSearchResponse {
  requestId?: string;
  results: ExaResult[];
  costDollars?: { total?: number };
}

export async function exaSearch(
  params: ExaSearchParams,
  log: { userId?: string | null; threadId?: string | null; purpose: string },
): Promise<ExaSearchResponse> {
  const contents: Record<string, unknown> = {};
  if (params.textMaxCharacters) contents.text = { maxCharacters: params.textMaxCharacters };
  if (params.highlights || !params.textMaxCharacters) contents.highlights = true;
  const body: Record<string, unknown> = {
    query: params.query,
    type: "auto",
    numResults: params.numResults,
    contents,
  };
  if (params.includeDomains?.length) body.includeDomains = params.includeDomains;
  if (params.excludeDomains?.length) body.excludeDomains = params.excludeDomains;
  if (params.startPublishedDate) body.startPublishedDate = params.startPublishedDate;
  if (params.endPublishedDate) body.endPublishedDate = params.endPublishedDate;

  const res = await exaFetch<ExaSearchResponse>("/search", { method: "POST", body: JSON.stringify(body) });
  const results = res.results ?? [];
  const reported = res.costDollars?.total;
  await logUsage({
    kind: "exa_search",
    userId: log.userId,
    threadId: log.threadId,
    units: results.length,
    estCostUSD: typeof reported === "number" ? reported : exaSearchCostUSD(results.length),
    purpose: log.purpose,
  });
  return { ...res, results };
}

// ---------- Monitors ----------

export interface ExaMonitor {
  id: string;
  name: string | null;
  status: "active" | "paused" | "disabled";
  trigger: { type: "interval"; period: string } | null;
  metadata: Record<string, string> | null;
  webhook: { url: string; events?: string[] };
  nextRunAt: string | null;
  createdAt: string;
  updatedAt: string;
  webhookSecret?: string;
}

export interface ExaRun {
  id: string;
  monitorId: string;
  status: "pending" | "running" | "completed" | "failed" | "cancelled";
  output: { results?: ExaResult[] | null; content?: unknown; grounding?: unknown } | null;
  failReason: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface CreateMonitorParams {
  name: string;
  query: string;
  period: string; // "1d" | "7d" ...
  webhookUrl: string;
  numResults?: number;
  includeDomains?: string[];
  excludeDomains?: string[];
  metadata?: Record<string, string>;
}

export async function createMonitor(p: CreateMonitorParams): Promise<ExaMonitor & { webhookSecret: string }> {
  const search: Record<string, unknown> = { query: p.query, numResults: p.numResults ?? 10, contents: { highlights: true } };
  if (p.includeDomains?.length) search.includeDomains = p.includeDomains;
  if (p.excludeDomains?.length) search.excludeDomains = p.excludeDomains;
  return exaFetch("/monitors", {
    method: "POST",
    body: JSON.stringify({
      name: p.name.slice(0, 120),
      search,
      trigger: { type: "interval", period: p.period },
      webhook: { url: p.webhookUrl, events: ["monitor.run.completed"] },
      metadata: p.metadata ?? {},
    }),
  });
}

export async function updateMonitor(
  id: string,
  patch: { status?: "active" | "paused"; trigger?: { type: "interval"; period: string }; name?: string },
): Promise<ExaMonitor> {
  return exaFetch(`/monitors/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });
}

/** Deletes a monitor. A 404 counts as already deleted. */
export async function deleteMonitor(id: string): Promise<void> {
  try {
    await exaFetch(`/monitors/${encodeURIComponent(id)}`, { method: "DELETE" });
  } catch (e) {
    if (e instanceof ProviderError && e.kind === "not_found") return;
    throw e;
  }
}

export async function triggerMonitor(id: string): Promise<unknown> {
  return exaFetch(`/monitors/${encodeURIComponent(id)}/trigger`, { method: "POST" });
}

export async function listMonitors(): Promise<ExaMonitor[]> {
  const out: ExaMonitor[] = [];
  let cursor: string | null | undefined;
  for (let page = 0; page < 50; page++) {
    const qs = new URLSearchParams({ limit: "100" });
    if (cursor) qs.set("cursor", cursor);
    const res = await exaFetch<{ data: ExaMonitor[]; hasMore: boolean; nextCursor?: string | null }>(`/monitors?${qs}`);
    out.push(...(res.data ?? []));
    if (!res.hasMore || !res.nextCursor) break;
    cursor = res.nextCursor;
  }
  return out;
}

/** Most recent runs first. */
export async function listRuns(monitorId: string, limit = 20): Promise<ExaRun[]> {
  const qs = new URLSearchParams({ limit: String(Math.min(Math.max(limit, 1), 100)) });
  const res = await exaFetch<{ data: ExaRun[] }>(`/monitors/${encodeURIComponent(monitorId)}/runs?${qs}`);
  return res.data ?? [];
}

export async function getRun(monitorId: string, runId: string): Promise<ExaRun> {
  return exaFetch(`/monitors/${encodeURIComponent(monitorId)}/runs/${encodeURIComponent(runId)}`);
}

/** Cheap authenticated call for the keys check: lists at most one monitor. */
export async function exaPing(): Promise<void> {
  await exaFetch("/monitors?limit=1");
}
