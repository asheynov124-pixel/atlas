import "server-only";
import { env } from "@/lib/env";
import { settings } from "@/config/settings";
import { logUsage } from "@/lib/usage";
import { ProviderError } from "@/lib/vendors/provider-error";

/** CourtListener REST v4 (https://wiki.free.law/c/courtlistener/help/api/rest/v4/overview). Free; calls are logged at $0. */
const BASE = "https://www.courtlistener.com/api/rest/v4";

/** CourtListener throttles per minute; space our own calls out and honour 429 waits. */
let lastCallAt = 0;
const MIN_GAP_MS = 1100;

async function pace() {
  const wait = lastCallAt + MIN_GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCallAt = Date.now();
}

function retryAfterMs(res: Response, body: string): number | undefined {
  const ra = Number(res.headers.get("retry-after"));
  if (Number.isFinite(ra) && ra > 0) return ra * 1000;
  const m = body.match(/"wait_until"\s*:\s*"([^"]+)"/);
  if (m) {
    const t = Date.parse(m[1]);
    if (Number.isFinite(t)) return Math.max(0, t - Date.now());
  }
  const s = body.match(/available in (\d+) seconds?/i);
  if (s) return Number(s[1]) * 1000;
  return undefined;
}

async function clFetch<T>(path: string, init: RequestInit = {}, attempt = 0): Promise<T> {
  await pace();
  const url = path.startsWith("http") ? path : `${BASE}${path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { Authorization: `Token ${env("COURTLISTENER_TOKEN")}`, Accept: "application/json", ...(init.headers ?? {}) },
      cache: "no-store",
    });
  } catch (e) {
    throw new ProviderError("courtlistener", "network", e instanceof Error ? e.message : "network error");
  }
  if (res.ok) {
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }
  const body = await res.text().catch(() => "");
  if (res.status === 429) {
    const wait = retryAfterMs(res, body);
    if (attempt === 0 && wait !== undefined && wait <= 15_000) {
      await new Promise((r) => setTimeout(r, wait + 250));
      return clFetch<T>(path, init, 1);
    }
    throw new ProviderError("courtlistener", "rate_limited", "rate limited", 429, wait);
  }
  if (res.status === 401 || res.status === 403) throw new ProviderError("courtlistener", "auth", `not authorised (${res.status})`, res.status);
  if (res.status === 404) throw new ProviderError("courtlistener", "not_found", `not found ${path.split("?")[0]}`, 404);
  if (res.status === 400) throw new ProviderError("courtlistener", "bad_request", `bad request: ${body.slice(0, 300)}`, 400);
  throw new ProviderError("courtlistener", "http", `HTTP ${res.status}: ${body.slice(0, 200)}`, res.status);
}

// ---------- Search (type o = case law) ----------

export interface ClOpinionHit {
  clusterId: number;
  caseName: string;
  court: string;
  courtId: string;
  dateFiled: string | null;
  citations: string[];
  status: string; // "Published" | "Unpublished" | ...
  url: string;
  snippet: string;
  docketNumber: string;
}

interface RawSearchResult {
  cluster_id: number;
  caseName: string;
  court: string;
  court_id: string;
  dateFiled: string | null;
  citation?: string[];
  status?: string;
  absolute_url: string;
  docketNumber?: string;
  opinions?: { snippet?: string }[];
}

export interface ClSearchParams {
  q: string;
  courts?: readonly string[];
  filedAfter?: string; // YYYY-MM-DD
  filedBefore?: string; // YYYY-MM-DD
  orderBy?: "score desc" | "dateFiled desc";
  pageSize?: number;
}

export function buildSearchQuery(p: ClSearchParams): URLSearchParams {
  const qs = new URLSearchParams({ type: "o", q: p.q });
  if (p.courts?.length) qs.set("court", p.courts.join(" "));
  if (p.filedAfter) qs.set("filed_after", p.filedAfter);
  if (p.filedBefore) qs.set("filed_before", p.filedBefore);
  qs.set("order_by", p.orderBy ?? "score desc");
  return qs;
}

export async function clSearch(
  p: ClSearchParams,
  log: { userId?: string | null; threadId?: string | null; purpose: string },
): Promise<ClOpinionHit[]> {
  const qs = buildSearchQuery(p);
  qs.set("page_size", String(p.pageSize ?? settings.courtlistener.resultsPerSearch));
  const res = await clFetch<{ results: RawSearchResult[] }>(`/search/?${qs}`);
  await logUsage({ kind: "courtlistener", userId: log.userId, threadId: log.threadId, units: 1, estCostUSD: 0, purpose: log.purpose });
  return (res.results ?? []).slice(0, p.pageSize ?? settings.courtlistener.resultsPerSearch).map((r) => ({
    clusterId: r.cluster_id,
    caseName: r.caseName,
    court: r.court,
    courtId: r.court_id,
    dateFiled: r.dateFiled,
    citations: r.citation ?? [],
    status: r.status ?? "",
    url: `https://www.courtlistener.com${r.absolute_url}`,
    snippet: (r.opinions?.[0]?.snippet ?? "").replace(/<\/?mark>/g, "").replace(/\s+/g, " ").trim(),
    docketNumber: r.docketNumber ?? "",
  }));
}

// ---------- Search alerts ----------

export interface ClAlert {
  id: number;
  name: string;
  query: string;
  rate: string;
  date_created?: string;
  estimated_hits?: number;
}

/** `query` is the front-end query string, e.g. `q=...&type=o&court=nj njd`. Webhook delivery is configured in the CourtListener profile. */
export async function createAlert(name: string, query: string, rate: "rt" | "dly" | "wly" | "mly" = "dly"): Promise<ClAlert> {
  const form = new URLSearchParams({ name: name.slice(0, 75), query, rate });
  return clFetch<ClAlert>("/alerts/", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
}

/** Deletes an alert. A 404 counts as already deleted. */
export async function deleteAlert(id: string | number): Promise<void> {
  try {
    await clFetch(`/alerts/${encodeURIComponent(String(id))}/`, { method: "DELETE" });
  } catch (e) {
    if (e instanceof ProviderError && e.kind === "not_found") return;
    throw e;
  }
}

export async function listAlerts(): Promise<ClAlert[]> {
  const out: ClAlert[] = [];
  let next: string | null = "/alerts/?page_size=100";
  for (let i = 0; next && i < 20; i++) {
    const page: { results: ClAlert[]; next: string | null } = await clFetch(next);
    out.push(...(page.results ?? []));
    next = page.next;
  }
  return out;
}

// ---------- Citation lookup ----------

export interface ClCitationResult {
  citation: string;
  normalized_citations: string[];
  start_index: number;
  end_index: number;
  status: number; // 200 found, 404 not found, 400 bad reporter, 300 ambiguous, 429 over limit
  error_message?: string;
  clusters: { case_name?: string; case_name_short?: string; absolute_url?: string; date_filed?: string }[];
}

export async function citationLookup(
  text: string,
  log: { userId?: string | null; threadId?: string | null; purpose: string },
): Promise<ClCitationResult[]> {
  const res = await clFetch<ClCitationResult[]>("/citation-lookup/", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ text: text.slice(0, 63_000) }).toString(),
  });
  await logUsage({ kind: "courtlistener", userId: log.userId, threadId: log.threadId, units: 1, estCostUSD: 0, purpose: log.purpose });
  return res ?? [];
}

/** Keys check: one authenticated read. */
export async function courtListenerPing(): Promise<{ courtId: string; name: string }> {
  const c = await clFetch<{ id: string; full_name: string }>("/courts/nj/?fields=id,full_name");
  return { courtId: c.id, name: c.full_name };
}
