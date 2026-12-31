// One turn of a build, on the server: what the chat route does in place of its web search rounds.
import Anthropic from "@anthropic-ai/sdk";
import type { BetaContentBlock, BetaMessageParam, BetaRawMessageStreamEvent, BetaTextBlockParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { buildTools, conversation, toKeep, withoutThinking, type BuildSoFar } from "./build-wire";
import { noteFor } from "./claude-server";
import type { Effort } from "./crew";

let smooth = true; // until whatever carries the request to Claude refuses it

type Turn = {
  client: Anthropic;
  model: string;
  system: BetaTextBlockParam[]; // the last one ends the cached part
  history: BetaMessageParam[];
  build: BuildSoFar;
  effort: Effort;
  maxTokens: number;
  fallback: boolean; // let another model take over when this one declines
  direct: boolean; // straight to Anthropic, not through the gateway
  signal: AbortSignal;
  see: (event: BetaRawMessageStreamEvent) => void; // the meter
  send: (line: TurnLine) => void;
};

/** What a turn tells the browser. It ends with exactly one of `turn`, `long` or `done`. */
export type TurnLine =
  | { t: string }
  | { th: string }
  | { st: string }
  | { tool: string } // Claude has started using a tool
  | { in: string } // more of what it gives that tool
  | { redo: true } // forget this turn so far: it is being asked for again
  | { turn: { content: BetaContentBlock[]; lost?: true } } // run the tools and come back. lost: take the thinking out of earlier steps first
  | { long: true } // cut off in the middle of a tool, so nothing in the turn counts
  | { done: true; note?: string };

function open({ client, model, system, history, build, effort, maxTokens, fallback, direct, signal }: Turn) {
  return client.beta.messages.stream(
    {
      model,
      max_tokens: maxTokens,
      system,
      tools: buildTools(smooth),
      tool_choice: { type: build.wrap ? "none" : "auto" },
      thinking: { type: "adaptive", display: "summarized" },
      output_config: { effort },
      messages: conversation(history, build),
      ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      // The cache and the thinking both belong to one provider and account. This asks the gateway to start with one…
      ...(direct ? {} : { providerOptions: { gateway: { order: ["anthropic"] } } }),
    },
    // …and this to stay with it for the whole build.
    { signal, headers: direct ? {} : { "x-session-id": build.id } },
  );
}

function tell(e: BetaRawMessageStreamEvent, send: Turn["send"]) {
  if (e.type === "content_block_start") {
    if (e.content_block.type === "tool_use") send({ tool: e.content_block.name });
    else if (e.content_block.type === "thinking") send({ st: "Thinking" });
    else if (e.content_block.type === "text") send({ st: "" });
  } else if (e.type === "content_block_delta") {
    if (e.delta.type === "text_delta") send({ t: e.delta.text });
    else if (e.delta.type === "thinking_delta") send({ th: e.delta.thinking });
    else if (e.delta.type === "input_json_delta" && e.delta.partial_json) send({ in: e.delta.partial_json });
  }
}

/** Streams one turn. What it can't put right it throws, for the route to put in plain words. */
export async function buildTurn(turn: Turn): Promise<void> {
  const { send, see } = turn;
  let build = turn.build;
  let lost = false;
  let spoiled = 0;
  for (;;) {
    let started = false;
    const given: string[] = []; // what Claude writes for its tools, a block at a time
    try {
      const stream = open({ ...turn, build });
      for await (const event of stream) {
        started = true;
        see(event);
        tell(event, send);
        if (event.type === "content_block_start") given.push("");
        else if (event.type === "content_block_delta" && event.delta.type === "input_json_delta") given[given.length - 1] += event.delta.partial_json;
      }
      const { content, stop_reason } = await stream.finalMessage();
      const keep = toKeep(content);
      const tools = keep.some((b) => b.type === "tool_use");
      // Tools run only when Claude stopped for them. One that was cut off can look whole and have lost its end.
      if (tools && stop_reason === "tool_use") {
        // The SDK closes JSON that breaks off as if it were whole, and half of the edits would go in as all of them.
        for (const json of given) if (json) JSON.parse(json);
        return send({ turn: { content: keep, ...(lost && { lost }) } });
      }
      if (tools && (stop_reason === "max_tokens" || stop_reason === "model_context_window_exceeded")) return send({ long: true });
      return send({ done: true, note: noteFor(stop_reason) });
    } catch (err) {
      const refused = err instanceof Anthropic.APIError && err.status === 400 && !started ? JSON.stringify(err.error ?? err.message) : "";
      if (smooth && refused.includes("eager_input_streaming")) smooth = false;
      else if (!lost && build.steps.length && /signature|bound to a different/i.test(refused)) {
        console.error("thinking refused", refused.slice(0, 300));
        build = { ...build, steps: withoutThinking(build.steps) };
        lost = true;
      } else if (started && isSpoiled(err) && ++spoiled <= 2) send({ redo: true });
      else throw err;
    }
  }
}

/** The line to Claude dropped, or what Claude gave a tool isn't JSON. Nothing in the turn can be used, but it can be asked for again. */
const isSpoiled = (err: unknown) => err instanceof Anthropic.APIConnectionError || err instanceof SyntaxError || (err instanceof Anthropic.AnthropicError && /tool parameter JSON/.test(err.message));
