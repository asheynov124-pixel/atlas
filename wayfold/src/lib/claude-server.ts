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

/**
 * What a researcher is told about sources. The Anthropic API says which page each claim rests on. The Gateway passes the
 * pages on but not that, so there Claude writes it down itself, and `linker` makes numbers of it.
 */
export const citeLine = (direct = DIRECT) =>
  direct
    ? "The user sees a numbered link after each claim you cite, so don't write links or source numbers yourself."
    : "Right after each claim that rests on a page you found, write [source](address), with that page's exact address from the search results. The app turns each one into a small number, so every sentence must read well without it. Link only pages the search returned, and don't list the sources again at the end.";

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

/** The page's address as the search gave it, or undefined when the search never returned this one. */
function pageFor(url: string, found: ReadonlyMap<string, unknown>): string | undefined {
  if (found.has(url)) return url;
  const plain = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, "").replace(/#.*$/, "").replace(/%28/g, "(").replace(/%29/g, ")").replace(/\/$/, "").toLowerCase();
  return [...found.keys()].find((u) => plain(u) === plain(url));
}

const LINK = / ?\[([^\]\n]{0,120})\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/g;
const PART = /(?: ?\[[^\]\n]{0,120}(?:\](?:\((?:[^\s()]|\([^\s()]*\))*(?:\([^\s()]*)?)?)?| )$/; // the end may be the start of one

/**
 * Makes numbers of the links Claude writes to pages it found, as the text comes in. `number` gives the mark for a page.
 * A source the search never returned is left out, and any other link stays as it was.
 */
export function linker(found: ReadonlyMap<string, unknown>, number: (url: string) => string) {
  let held = "";
  const settle = (text: string) =>
    text.replace(LINK, (all: string, label: string, url: string) => {
      const page = pageFor(url, found);
      const bare = /^\s*(sources?|\d{1,2})\s*$/i.test(label); // says nothing by itself
      if (!page) return bare ? "" : all;
      return `${bare ? "" : `${all.startsWith(" ") ? " " : ""}${label}`}${number(page)}`;
    });
  return {
    add(text: string): string {
      if (!found.size) return text;
      const t = settle(held + text);
      held = PART.exec(t)?.[0] ?? "";
      return held ? t.slice(0, -held.length) : t;
    },
    end(): string {
      const t = held;
      held = "";
      return t;
    },
  };
}

/** The same for a text that is all there. The pages it goes by are added to `cited`. */
export function numberLinks(text: string, found: ReadonlyMap<string, string>, cited: Map<string, string>): string {
  const links = linker(found, (url) => {
    if (!cited.has(url)) cited.set(url, found.get(url)!);
    return linkTo([...cited.keys()].indexOf(url) + 1, url);
  });
  return links.add(text) + links.end();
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
 * Follows a reply as it streams and sends on its words. It tells the browser what each web search asked and brought back,
 * and puts a numbered link after the words that rest on a page. Pages are numbered in the order they are first cited.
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
  /** The mark for a page, unless it is the one just given. */
  function mark(url: string, page: Source): string {
    if (!cited.has(url)) cited.set(url, page);
    const n = [...cited.keys()].indexOf(url) + 1;
    if (n === last || n > MOST_NUMBERED) return "";
    last = n;
    return linkTo(n, url);
  }
  const say = (t: string) => void (t && send({ t }));
  const links = linker(found, (url) => mark(url, found.get(url)!));

  return {
    see(e: BetaRawMessageStreamEvent) {
      const kind = e.type === "content_block_start" ? e.content_block.type : e.type === "content_block_delta" ? e.delta.type : e.type;
      kinds[kind] = (kinds[kind] ?? 0) + 1;
      if (e.type === "message_stop" || (e.type === "content_block_start" && e.content_block.type !== "text")) say(links.end());
      if (e.type === "content_block_start") {
        const b = e.content_block;
        // Whoever passes the stream on can hand over what the words rest on at once, and not piece by piece.
        cites = b.type === "text" ? (b.citations ?? []).filter((c) => c.type === "web_search_result_location") : [];
        search = b.type === "server_tool_use" && b.name === "web_search" ? { id: b.id, input: b.input, json: "" } : null;
        if (b.type === "web_search_tool_result") cameBack(b);
      } else if (e.type === "content_block_delta") {
        if (e.delta.type === "text_delta") say(links.add(e.delta.text));
        else if (e.delta.type === "input_json_delta" && search) search.json += e.delta.partial_json;
        else if (e.delta.type === "citations_delta" && e.delta.citation.type === "web_search_result_location") cites.push(e.delta.citation);
      } else if (e.type === "content_block_stop") {
        if (search) askedFor(search);
        if (cites.length) say(links.end());
        for (const c of cites) say(mark(c.url, { ...pageOf(c), ...(c.cited_text.trim() && { quote: short(c.cited_text, MOST_QUOTE) }) }));
      }
    },
    /** What was held back, when the reply breaks off. */
    cutOff: () => say(links.end()),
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
