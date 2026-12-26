// A stand-in for the Claude API on 127.0.0.1. Each request is answered by the next function in `script`.
import http from "node:http";

export async function fakeClaude() {
  const seen = []; // the body of every request, in order
  const script = [];
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    seen.push(body);
    const answer = script.shift();
    if (!answer) return void res.writeHead(500).end("{}");
    await answer(res, body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  return {
    seen,
    script,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

const usage = (u) => ({ input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: null, cache_read_input_tokens: null, server_tool_use: null, ...u });

/** Write one streamed message, a piece at a time. */
export function sse(res) {
  let index = 0;
  const event = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  const block = (content_block, deltas = []) => {
    event("content_block_start", { index, content_block });
    for (const delta of deltas) event("content_block_delta", { index, delta });
    event("content_block_stop", { index: index++ });
  };
  return {
    start(input_tokens) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      event("message_start", { message: { id: "msg", type: "message", role: "assistant", model: "fake", content: [], stop_reason: null, stop_sequence: null, usage: usage({ input_tokens, output_tokens: 1 }) } });
    },
    text: (text) => block({ type: "text", text: "", citations: null }, [{ type: "text_delta", text }]),
    found: (url) => block({ type: "web_search_tool_result", tool_use_id: "srv", content: [{ type: "web_search_result", url, title: "A page", encrypted_content: "x", page_age: null }] }),
    search: () => block({ type: "server_tool_use", id: `srv${index}`, name: "web_search", input: {} }),
    end(stop_reason, u) {
      event("message_delta", { delta: { stop_reason, stop_sequence: null }, usage: usage(u) });
      event("message_stop", {});
      res.end();
    },
  };
}

/** Answer a request that isn't streamed, the way a model that thinks first does: a small cap runs out before any text. */
export const oneWord = (word) => (res, body) => {
  const thinks = body.thinking?.type !== "disabled";
  const cut = thinks && body.max_tokens < 200;
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      id: "msg",
      type: "message",
      role: "assistant",
      model: "fake",
      content: [...(thinks ? [{ type: "thinking", thinking: "", signature: "x" }] : []), ...(cut ? [] : [{ type: "text", text: word, citations: null }])],
      stop_reason: cut ? "max_tokens" : "end_turn",
      stop_sequence: null,
      usage: usage({ input_tokens: 500, output_tokens: 5 }),
    }),
  );
};

export const refuse = (status, message) => (res) => {
  res.writeHead(status, { "Content-Type": "application/json", "x-should-retry": "false" });
  res.end(JSON.stringify({ type: "error", error: { type: "error", message } }));
};
