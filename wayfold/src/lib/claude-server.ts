import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { getVercelOidcToken } from "@vercel/oidc";
import type { BetaCitationsWebSearchResultLocation, BetaContentBlock, BetaMessageParam, BetaRawMessageStreamEvent, BetaToolUnion, BetaWebSearchToolResultBlock } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { Source } from "./kept";
import type { Did, Page } from "./work";

// How Wayfold's server reaches Claude. Shared by chat replies and by checks on kept questions.

// Two ways to reach Claude: your own Anthropic API key (direct), or Vercel AI Gateway
// (an AI_GATEWAY_API_KEY, or the deployment's OIDC token).
export const DIRECT = !!process.env.ANTHROPIC_API_KEY;

export async function makeClient(): Promise<Anthropic> {
  if (DIRECT) return new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const key = process.env.AI_GATEWAY_API_KEY || (await getVercelOidcToken());
  return new Anthropic({ apiKey: key, baseURL: "https://ai-gateway.vercel.sh" });
}

// Gateway ids look like "anthropic/claude-opus-5.5"; the Anthropic API wants "claude-opus-5-5".
export function modelId(gatewayId: string): string {
  return DIRECT ? gatewayId.replace(/^anthropic\//, "").replace(/\./g, "-") : gatewayId;
}

// The AI Gateway documents the 2025 search tool and ignores newer ones it doesn't know,
// so it gets that version; a direct Anthropic key gets the current one.
export function webSearchTools(): BetaToolUnion[] {
  return DIRECT
    ? [
        { type: "web_search_20260318", name: "web_search", max_uses: 8 },
        { type: "web_search_20250305", name: "web_search", max_uses: 5 },
      ]
    : [
        { type: "web_search_20250305", name: "web_search", max_uses: 5 },
        { type: "web_search_20250305", name: "web_search", max_uses: 1 },
      ];
}

/**
 * The conversation, marked where it ends for now. Each time Claude searches again it reads everything so far once more:
 * marked, that costs a small part of the price. Without a mark the API keeps none of it.
 */
export function kept(convo: BetaMessageParam[]): BetaMessageParam[] {
  const last = convo.at(-1);
  const blocks = typeof last?.content === "string" ? [{ type: "text" as const, text: last.content }] : [...(last?.content ?? [])];
  const end = blocks.pop();
  if (!last || last.role !== "user" || !end || (end.type !== "text" && end.type !== "image" && end.type !== "document")) return convo;
  return [...convo.slice(0, -1), { ...last, content: [...blocks, { ...end, cache_control: { type: "ephemeral" } }] }];
}

// A page without a title goes by its site.
const pageOf = (p: { url: string; title: string | null }): Page => ({ url: p.url, title: p.title || (URL.parse(p.url)?.hostname ?? p.url) });

/** Gather cited pages; also keep every page the search returned, as a fallback when nothing is cited. */
export function collectSources(content: BetaContentBlock[], cited: Map<string, string>, found: Map<string, string>) {
  for (const block of content) {
    if (block.type === "text" && block.citations) {
      for (const c of block.citations) {
        if (c.type === "web_search_result_location" && c.url && !cited.has(c.url)) cited.set(c.url, pageOf(c).title);
      }
    } else if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
      for (const r of block.content) {
        if (r.type === "web_search_result" && r.url && !found.has(r.url)) found.set(r.url, pageOf(r).title);
      }
    }
  }
}

const MOST_NUMBERED = 20;
const MOST_QUOTE = 220;

/** Cut at the end of a word, with room for the dots. */
function short(text: string, most: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= most) return t;
  const end = t.lastIndexOf(" ", most - 1);
  return t.slice(0, end > 0 ? end : most - 1) + "…";
}

// A space or a bracket in an address would end the link early.
const linkTo = (n: number, url: string) => ` [${n}](${url.replace(/\s/g, encodeURIComponent).replace(/\(/g, "%28").replace(/\)/g, "%29")})`;

/**
 * Follows the web searches in a reply as it streams. It tells the browser what each search asked and brought back, and
 * puts a numbered link after the words that rest on a page. Pages are numbered in the order they are first cited.
 */
export function followSearches(send: (line: { t: string } | { q: string } | { did: Omit<Extract<Did, { k: "search" }>, "at"> }) => void) {
  const asked = new Map<string, string>(); // each search's words, by its id
  const cited = new Map<string, Source>();
  const found = new Map<string, Source>();
  let search: { id: string; input: unknown; json: string } | null = null; // the one being written
  let cites: BetaCitationsWebSearchResultLocation[] = []; // what the text being written rests on
  let last = 0; // the number sent last
  const kinds: Record<string, number> = {}; // what the stream was made of, by the names of its parts and never their words

  function askedFor({ id, input, json }: NonNullable<typeof search>) {
    let words: unknown;
    try {
      words = (json ? JSON.parse(json) : input)?.query;
    } catch {} // not JSON: the search goes on without its words
    if (typeof words !== "string" || !words.trim()) return;
    const q = short(words, 200);
    asked.set(id, q);
    send({ q });
  }
  function cameBack({ tool_use_id, content }: BetaWebSearchToolResultBlock) {
    const pages = Array.isArray(content) ? content.map(pageOf) : []; // not a list: the search failed
    for (const p of pages) if (!found.has(p.url)) found.set(p.url, p);
    send({ did: { k: "search", q: asked.get(tool_use_id) ?? "", found: pages.length, pages: pages.slice(0, 6) } });
  }
  function number(c: BetaCitationsWebSearchResultLocation) {
    if (!cited.has(c.url)) cited.set(c.url, { ...pageOf(c), ...(c.cited_text.trim() && { quote: short(c.cited_text, MOST_QUOTE) }) });
    const n = [...cited.keys()].indexOf(c.url) + 1;
    if (n === last || n > MOST_NUMBERED) return;
    last = n;
    send({ t: linkTo(n, c.url) });
  }

  return {
    see(e: BetaRawMessageStreamEvent) {
      const kind = e.type === "content_block_start" ? e.content_block.type : e.type === "content_block_delta" ? e.delta.type : e.type;
      kinds[kind] = (kinds[kind] ?? 0) + 1;
      if (e.type === "content_block_start") {
        const b = e.content_block;
        // Whoever passes the stream on can hand over what the words rest on at once, and not piece by piece.
        cites = b.type === "text" ? (b.citations ?? []).filter((c) => c.type === "web_search_result_location") : [];
        search = b.type === "server_tool_use" && b.name === "web_search" ? { id: b.id, input: b.input, json: "" } : null;
        if (b.type === "web_search_tool_result") cameBack(b);
      } else if (e.type === "content_block_delta") {
        if (e.delta.type === "input_json_delta" && search) search.json += e.delta.partial_json;
        else if (e.delta.type === "citations_delta" && e.delta.citation.type === "web_search_result_location") cites.push(e.delta.citation);
      } else if (e.type === "content_block_stop") {
        if (search) askedFor(search);
        cites.forEach(number);
      }
    },
    /** The pages cited, in the order of their numbers. When none were, the first few that were found. */
    sources: (): Source[] => {
      if (found.size && !cited.size) console.warn("searched, and nothing was cited", JSON.stringify(kinds));
      return cited.size ? [...cited.values()].slice(0, MOST_NUMBERED) : [...found.values()].slice(0, 6);
    },
  };
}

/** Why an answer stopped early, in words for the user. */
export function noteFor(stop: string | null): string | undefined {
  if (stop === "refusal") return "Claude declined to continue this one. Try rephrasing, or ask another crew member.";
  if (stop === "max_tokens") return "The reply hit its length limit. Ask to continue.";
}

/** Say what went wrong in plain English, and log the detail on the server. */
export function claudeErrorMessage(err: unknown): string {
  let message = "Something went wrong reaching Claude.";
  if (err instanceof Anthropic.APIUserAbortError || (err instanceof Error && err.name === "AbortError")) {
    message = "Stopped.";
  } else if (err instanceof Anthropic.APIError) {
    console.error("gateway error", err.status, JSON.stringify(err.error ?? err.message).slice(0, 500));
    const detail = JSON.stringify(err.error ?? err.message);
    if (/free tier/i.test(detail)) message = "Claude needs AI Gateway credit: the free tier doesn't include Claude models. Add credit in Vercel (AI Gateway → Top up).";
    else if (err.status === 402) message = "The AI Gateway is out of credit. Top it up in Vercel to keep chatting.";
    else if (err.status === 401 || err.status === 403) message = DIRECT ? "Your Anthropic API key was rejected. Check ANTHROPIC_API_KEY in Vercel." : "Wayfold isn't authorized with the AI Gateway.";
    else if (err.status === 429) message = "Too many requests right now. Wait a moment and try again.";
    else if (err.status && err.status >= 500) message = "Claude is having trouble right now. Try again in a moment.";
    else message = `Request failed (${err.status ?? "network"}).`;
  } else {
    console.error("chat error", (err instanceof Error ? err.message : String(err)).slice(0, 500));
  }
  return message;
}
