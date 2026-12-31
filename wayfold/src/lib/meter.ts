import type { BetaRawMessageStreamEvent, BetaMessageDeltaUsage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { MODELS, costUSD, type ModelKey } from "./crew";

// Adds up what a reply costs while Claude is still writing it, so a reply that is stopped or
// fails partway is counted too.

const SEARCH_USD = 0.01; // web search is billed at $10 per 1,000 searches
const CACHE_WRITE = 1.25; // against the price of normal input
const CHARS_PER_TOKEN = 3; // rough; used only until Claude reports the real count
const PAGE_TOKENS = 1_650; // what one found page adds to read, going by a real answer; used the same way

type Usage = Partial<Pick<BetaMessageDeltaUsage, "input_tokens" | "output_tokens" | "cache_creation_input_tokens" | "cache_read_input_tokens" | "server_tool_use">>;

/** `already` is money spent before the reply started, such as picking who answers. */
export function meter(model: ModelKey, already = 0) {
  let earlier = already; // finished rounds
  let usage: Usage = {};
  let chars = 0; // written since Claude last reported a count
  let searches = 0;
  let found = 0; // tokens of found pages Claude has read
  let waiting = 0; // and of those it hasn't read yet
  let reread = 0; // what going back over everything after each search comes to, in tokens at the full price

  const read = (u: Usage) => {
    for (const [k, v] of Object.entries(u)) if (v != null) usage = { ...usage, [k]: v };
    searches = u.server_tool_use?.web_search_requests ?? searches;
  };
  const round = () => {
    const billedIn = (usage.input_tokens ?? 0) + CACHE_WRITE * (usage.cache_creation_input_tokens ?? 0) + MODELS[model].cacheRead * (usage.cache_read_input_tokens ?? 0) + reread;
    return costUSD(model, billedIn, (usage.output_tokens ?? 0) + chars / CHARS_PER_TOKEN) + searches * SEARCH_USD;
  };

  /** Claude carries on after a search. It reads the whole question again, and every page so far. The count comes only at the end. */
  const readOn = () => {
    const cached = (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
    const before = (usage.input_tokens ?? 0) + cached + found;
    reread += cached ? CACHE_WRITE * waiting + MODELS[model].cacheRead * before : waiting + before;
    found += waiting;
    waiting = 0;
  };

  return {
    /** Take in one event from Claude's stream. The last one of each round carries exact counts. */
    see(event: BetaRawMessageStreamEvent) {
      if (event.type === "message_start") {
        earlier += round();
        usage = {};
        chars = 0;
        searches = found = waiting = reread = 0;
        read(event.message.usage);
      } else if (event.type === "content_block_start") {
        const b = event.content_block;
        if (b.type === "web_search_tool_result") waiting += Array.isArray(b.content) ? b.content.length * PAGE_TOKENS : 0;
        else if (waiting) readOn();
        if (b.type === "server_tool_use") searches++;
      } else if (event.type === "content_block_delta") {
        if (event.delta.type === "text_delta") chars += event.delta.text.length;
        else if (event.delta.type === "thinking_delta") chars += event.delta.thinking.length;
        else if (event.delta.type === "input_json_delta") chars += event.delta.partial_json.length;
      } else if (event.type === "message_delta") {
        read(event.usage);
        chars = found = waiting = reread = 0;
      }
    },
    /** Dollars so far. */
    total: () => earlier + round(),
  };
}
