import type { BetaRawMessageStreamEvent, BetaMessageDeltaUsage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { costUSD, type ModelKey } from "./crew";

// Adds up what a reply costs while Claude is still writing it, so a reply that is stopped or
// fails partway is counted too.

const SEARCH_USD = 0.01; // web search is billed at $10 per 1,000 searches
const CHARS_PER_TOKEN = 3; // rough; used only until Claude reports the real count

type Usage = Partial<Pick<BetaMessageDeltaUsage, "input_tokens" | "output_tokens" | "cache_creation_input_tokens" | "cache_read_input_tokens" | "server_tool_use">>;

/** `already` is money spent before the reply started, such as picking who answers. */
export function meter(model: ModelKey, already = 0) {
  let earlier = already; // finished rounds
  let usage: Usage = {};
  let chars = 0; // written since Claude last reported a count
  let searches = 0;

  const read = (u: Usage) => {
    for (const [k, v] of Object.entries(u)) if (v != null) usage = { ...usage, [k]: v };
    searches = u.server_tool_use?.web_search_requests ?? searches;
  };
  const round = () => {
    // Price cache writes at 1.25x and cache reads at 0.1x of normal input.
    const billedIn = (usage.input_tokens ?? 0) + 1.25 * (usage.cache_creation_input_tokens ?? 0) + 0.1 * (usage.cache_read_input_tokens ?? 0);
    return costUSD(model, billedIn, (usage.output_tokens ?? 0) + chars / CHARS_PER_TOKEN) + searches * SEARCH_USD;
  };

  return {
    /** Take in one event from Claude's stream. The last one of each round carries exact counts. */
    see(event: BetaRawMessageStreamEvent) {
      if (event.type === "message_start") {
        earlier += round();
        usage = {};
        chars = 0;
        searches = 0;
        read(event.message.usage);
      } else if (event.type === "content_block_start") {
        if (event.content_block.type === "server_tool_use") searches++;
      } else if (event.type === "content_block_delta") {
        if (event.delta.type === "text_delta") chars += event.delta.text.length;
        else if (event.delta.type === "thinking_delta") chars += event.delta.thinking.length;
      } else if (event.type === "message_delta") {
        read(event.usage);
        chars = 0;
      }
    },
    /** Dollars so far. */
    total: () => earlier + round(),
  };
}
