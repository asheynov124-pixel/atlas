import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { getVercelOidcToken } from "@vercel/oidc";
import type { BetaCitationsWebSearchResultLocation, BetaContentBlock, BetaMessageParam, BetaRawMessageStreamEvent, BetaToolUnion, BetaWebSearchToolResultBlock } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { Source } from "./kept";
import { linkedPages, pageFor } from "./pages";
import { inLink, type Did, type Page } from "./work";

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
 * The Anthropic API says which page each claim rests on. The Gateway passes the pages on but not that, so there Claude
 * marks them itself, in a way that nothing else in an answer looks like: `[[address]]`.
 */
export const CITE_LINE = DIRECT
  ? "The user sees a numbered link after each claim you cite, so don't write links or source numbers yourself."
  : "Right after each claim that rests on a page you found, put that page's address in double square brackets, like this: Rents rose 4% last year [[https://example.com/report]]. Use the exact address from the search results; for two pages, write two such marks in a row, without brackets or commas around them. The user sees each one as a small number, so every sentence must read well without it. Never number sources yourself, mark a page the search didn't return, put a mark inside code, or list the pages again at the end. If you didn't search, use no marks.";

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

// A mark, `[[address]]`, with the slips Claude makes in it: a title after the address, or two pages in one mark.
const PAIR = "\\[[^\\s[\\]]*\\]"; // some addresses hold brackets themselves
const ADDRESS = `[ <]{0,2}https?:\\/\\/(?:[^\\s[\\]]|${PAIR}){1,2000}`;
const TITLE = `[ \\t](?:[^[\\]\\n]|${PAIR}){0,300}`;
const MARK = `\\[\\[${ADDRESS}(?:${TITLE})?\\]\\]`;
const ROW = `${MARK}(?:[,;]? ?${MARK})*`; // several together, whose commas and round brackets go with them
const MARKS = new RegExp(` {0,3}(?:\\((${ROW})\\)|(${ROW})|(\\[\\[${ADDRESS}(?:\\](?!\\])|(?=\\s))))`, "g"); // the last: one that wasn't closed
// The end of a text that may be the start of marks, or of more of them.
const begun = ["h", "t", "t", "p", "s?", ":", "\\/", "\\/", `(?:[^\\s[\\]]|${PAIR}){0,2000}(?:${TITLE})?(?:\\[[^\\s[\\]]*)?\\]?`].reduceRight((rest, part) => `(?:${part}${rest})?`, "");
const OPEN = new RegExp(` {0,3}\\(?(?:${MARK}[,;]? ?)*(?:\\[(?:\\[[ <]{0,2}${begun})?)?$`);
const HELD = 4000; // no longer than this

/** The addresses in a row of marks. Each comes as it is, then without a title or a comma that may have come along. */
const addressesIn = (row: string) =>
  row.split(/(?<=[[\s,;|<])(?=https?:\/\/)/).flatMap((x) => {
    const [address] = /^https?:\/\/(?:[^\s[\]]|\[[^\s[\]]*\])+/.exec(x) ?? [];
    return address ? [[x.replace(/\]+[^\]]*$/, "").trim(), address, address.replace(/(?:[|>]|[,;]+$).*$/, "")]] : [];
  });

/** The first of these that the search returned. */
function oneOf(addresses: string[], found: ReadonlyMap<string, unknown>): string | undefined {
  for (const a of addresses) {
    const url = pageFor(a, found.keys());
    if (url) return url;
  }
}

/** Reads a text as it comes in and takes out Claude's marks. What may still become one is held back until it's clear. */
function readMarks(words: (text: string) => void, page: (addresses: string[]) => void) {
  let held = "";
  function settle(text: string) {
    let from = 0;
    for (const m of text.matchAll(MARKS)) {
      if (m.index > from) words(text.slice(from, m.index));
      addressesIn(m[1] ?? m[2] ?? m[3]).forEach(page);
      from = m.index + m[0].length;
    }
    if (from < text.length) words(text.slice(from));
  }
  return {
    add(text: string) {
      held += text;
      let at = OPEN.exec(held)!.index;
      if (held.length - at > HELD) at = held.length;
      settle(held.slice(0, at));
      held = held.slice(at);
    },
    /** Nothing more comes: half a mark is dropped, and any other words were only words. */
    end() {
      settle(held.replace(/[,;]? {0,3}\(?\[\[(?:h(?:(?!\]\])\S)*)?$/, ""));
      held = "";
    },
  };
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

/** Gives each page a number when it is first named, up to `most`. A page named twice with nothing `between` gets one mark. */
function numbering<P>(cited: Map<string, P>, most: number, between: RegExp) {
  let last = 0; // the number given last
  return {
    words(text: string) {
      if (between.test(text)) last = 0;
    },
    mark(url: string, page: P): string {
      if (!cited.has(url)) {
        if (cited.size >= most) return "";
        cited.set(url, page);
      }
      const n = [...cited.keys()].indexOf(url) + 1;
      if (n === last) return "";
      last = n;
      return ` [${n}](${inLink(url)})`;
    },
  };
}

/** A text that is all there, with numbers for its marks. The pages it goes by are added to `cited`. */
export function numberMarks(text: string, found: ReadonlyMap<string, string>, cited: Map<string, string>, most: number): string {
  const numbers = numbering(cited, most, /\S/);
  let out = "";
  const marks = readMarks(
    (words) => {
      numbers.words(words);
      out += words;
    },
    (addresses) => {
      const url = oneOf(addresses, found);
      if (url) out += numbers.mark(url, found.get(url)!);
    },
  );
  marks.add(text);
  marks.end();
  return out;
}

/**
 * Follows a reply as it streams and tells the browser: its words, its thinking, what it is busy with, and what each web
 * search asked and brought back. After words that rest on a page it puts a numbered link. Pages are numbered in the order
 * they are first cited. `marked`: Claude marks those pages itself, as `CITE_LINE` asks.
 */
export function followReply(send: (line: { t: string } | { th: string } | { st: string } | { q: string } | { did: Omit<Extract<Did, { k: "search" }>, "at"> }) => void, marked: boolean) {
  const asked = new Map<string, string>(); // each search's words, by its id
  const cited = new Map<string, Source>();
  const found = new Map<string, Source>();
  let search: { id: string; input: unknown; json: string } | null = null; // the one being written
  let cites: BetaCitationsWebSearchResultLocation[] = []; // what the text being written rests on
  const kinds: Record<string, number> = {}; // what the stream was made of, by the names of its parts and never their words
  // Claude puts a mark where it wants one. The API cites every few words, so there a page is numbered once a line.
  const numbers = numbering(cited, MOST_NUMBERED, marked ? /\S/ : /\n/);

  let written = "";

  function say(t: string) {
    numbers.words(t);
    written += t;
    send({ t });
  }
  function cite(url: string, page: Source) {
    const t = numbers.mark(url, page);
    if (t) send({ t });
  }
  const marks = readMarks(say, (addresses) => {
    const url = oneOf(addresses, found);
    if (url) cite(url, found.get(url)!);
  });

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

  return {
    see(e: BetaRawMessageStreamEvent) {
      const kind = e.type === "content_block_start" ? e.content_block.type : e.type === "content_block_delta" ? e.delta.type : e.type;
      kinds[kind] = (kinds[kind] ?? 0) + 1;
      if (e.type === "content_block_start") {
        const b = e.content_block;
        if (b.type !== "text") marks.end(); // the words so far come before what it does next
        if (b.type === "server_tool_use") send({ st: "Searching the web" });
        else if (b.type === "web_search_tool_result") send({ st: "Reading sources" });
        else if (b.type === "thinking") send({ st: "Thinking" });
        else if (b.type === "text") send({ st: "" });
        // Whoever passes the stream on can hand over what the words rest on at once, and not piece by piece.
        cites = b.type === "text" ? (b.citations ?? []).filter((c) => c.type === "web_search_result_location") : [];
        search = b.type === "server_tool_use" && b.name === "web_search" ? { id: b.id, input: b.input, json: "" } : null;
        if (b.type === "web_search_tool_result") cameBack(b);
      } else if (e.type === "content_block_delta") {
        if (e.delta.type === "text_delta") (marked ? marks.add : say)(e.delta.text);
        else if (e.delta.type === "thinking_delta") send({ th: e.delta.thinking });
        else if (e.delta.type === "input_json_delta" && search) search.json += e.delta.partial_json;
        else if (e.delta.type === "citations_delta" && e.delta.citation.type === "web_search_result_location") cites.push(e.delta.citation);
      } else if (e.type === "content_block_stop") {
        if (search) askedFor(search);
        if (cites.length) marks.end();
        for (const c of cites) cite(c.url, { ...pageOf(c), ...(c.cited_text.trim() && { quote: short(c.cited_text, MOST_QUOTE) }) });
      }
    },
    /** The reply is over, or broke off: send on what was held back. */
    end: marks.end,
    /** The pages cited, in the order of their numbers, then any it only links to. When there are none, the first few that were found. */
    sources: (): Source[] => {
      for (const [url, page] of linkedPages(written, found)) if (!cited.has(url) && cited.size < MOST_NUMBERED) cited.set(url, page);
      if (found.size && !cited.size) console.warn("searched, and nothing was cited", JSON.stringify(kinds));
      return cited.size ? [...cited.values()] : [...found.values()].slice(0, 6);
    },
  };
}

/** Why an answer stopped early, in words for the user. */
export function noteFor(stop: string | null): string | undefined {
  if (stop === "refusal") return "Claude declined to continue this one. Try rephrasing, or ask for another kind of help.";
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
