// A stand-in for the Claude API on 127.0.0.1. Each request is answered by the next function in `script`.
import http from "node:http";

export async function fakeClaude() {
  const seen = []; // the body of every request, in order
  const heads = []; // and its headers
  const script = [];
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    seen.push(body);
    heads.push(req.headers);
    const answer = script.shift();
    if (!answer) return void res.writeHead(500).end("{}");
    await answer(res, body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  return {
    seen,
    heads,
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
  const open = (content_block) => event("content_block_start", { index, content_block });
  const add = (delta) => event("content_block_delta", { index, delta });
  const close = () => event("content_block_stop", { index: index++ });
  const block = (content_block, deltas = []) => {
    open(content_block);
    deltas.forEach(add);
    close();
  };
  const json = (text, size = 24) => (text.match(new RegExp(`[^]{1,${size}}`, "g")) ?? []).map((partial_json) => ({ type: "input_json_delta", partial_json }));
  return {
    open, // these three write a block by hand, for a reply that is slow or never finishes
    add,
    close,
    json,
    start(input_tokens) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      event("message_start", { message: { id: "msg", type: "message", role: "assistant", model: "fake", content: [], stop_reason: null, stop_sequence: null, usage: usage({ input_tokens, output_tokens: 1 }) } });
    },
    /** `cites` are the pages these words rest on: { url, title, cited_text }. */
    text: (text, cites = []) =>
      block({ type: "text", text: "", citations: null }, [{ type: "text_delta", text }, ...cites.map((c) => ({ type: "citations_delta", citation: { type: "web_search_result_location", encrypted_index: "x", ...c } }))]),
    think: (signature = "sig==") => block({ type: "thinking", thinking: "", signature: "" }, [{ type: "signature_delta", signature }]),
    /** Use one of our tools. `input` can be JSON text, to send something broken. */
    call: (id, name, input) => block({ type: "tool_use", id, name, input: {} }, json(typeof input === "string" ? input : JSON.stringify(input))),
    look: (id, query) => block({ type: "server_tool_use", id, name: "web_search", input: {} }, json(JSON.stringify({ query }), 7)),
    /** What a search brought back: pages, or the code of what went wrong. */
    back: (id, pages) =>
      block({
        type: "web_search_tool_result",
        tool_use_id: id,
        content: typeof pages === "string" ? { type: "web_search_tool_result_error", error_code: pages } : pages.map((p) => ({ type: "web_search_result", encrypted_content: "x", page_age: null, ...p })),
      }),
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
