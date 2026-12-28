import Anthropic from "@anthropic-ai/sdk";
import type { BetaContentBlockParam, BetaMessageParam, BetaTextBlockParam, BetaToolUnion } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { BUILD_LOOP } from "@/lib/build-prompt";
import { buildTurn } from "@/lib/build-turn";
import { noon, readBuild } from "@/lib/build-wire";
import { AGENTS, MODELS, ROUTER_PROMPT, THINKING, costUSD, isAgentId, isModelKey, isThinkKey, type AgentId, type ModelKey, type ThinkKey } from "@/lib/crew";
import { DIRECT, claudeErrorMessage, followSearches, kept, makeClient, modelId, noteFor, webSearchTools } from "@/lib/claude-server";
import { meter } from "@/lib/meter";
import { skillsPack } from "@/lib/skills-server";

export const runtime = "nodejs";
export const maxDuration = 300;

type InFile = { kind: "image" | "pdf" | "text"; name: string; type: string; data: string };
type InMsg = { role: "user" | "assistant"; content: string; files?: InFile[] };

const MAX_MESSAGES = 200;
const MAX_CHARS = 400_000;
const MAX_FILE_TEXT = 500_000; // characters of attached text files, on top of the conversation
const IMAGES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

function isFile(f: unknown): f is InFile {
  if (!f || typeof f !== "object") return false;
  const { kind, name, type, data } = f as Record<string, unknown>;
  if (typeof name !== "string" || typeof data !== "string" || !data) return false;
  if (kind === "text") return true;
  return /^[A-Za-z0-9+/]+={0,2}$/.test(data) && ((kind === "image" && IMAGES.has(String(type))) || (kind === "pdf" && type === "application/pdf"));
}

const label = (name: string) => name.replace(/[\r\n<>"]/g, " ").slice(0, 120);

/** A message as Claude takes it: each file under its name, then the words. */
function toBlocks(m: InMsg, cache: boolean): BetaMessageParam {
  if (!m.files?.length) return { role: m.role, content: m.content };
  const blocks: BetaContentBlockParam[] = [];
  for (const f of m.files) {
    if (f.kind === "text") {
      blocks.push({ type: "text", text: `<file name="${label(f.name)}">\n${f.data}\n</file>` });
      continue;
    }
    blocks.push({ type: "text", text: `File: ${label(f.name)}` });
    if (f.kind === "pdf") blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data } });
    else blocks.push({ type: "image", source: { type: "base64", media_type: f.type as "image/jpeg", data: f.data } });
  }
  if (m.content.trim()) blocks.push({ type: "text", text: m.content });
  // Files are sent again with every message in the chat. Cached, that costs a small part as much.
  if (cache) {
    const last = blocks[blocks.length - 1];
    if (last.type === "text" || last.type === "image" || last.type === "document") last.cache_control = { type: "ephemeral" };
  }
  return { role: m.role, content: blocks };
}

type You = { name: string; notes: string };

/** What you've told the crew about yourself. A new device uses the name set on the server. */
function readYou(x: unknown): You {
  const v = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const name = typeof v.name === "string" ? v.name : (process.env.WAYFOLD_NAME ?? "");
  return { name: name.replace(/\s+/g, " ").trim().slice(0, 40), notes: typeof v.notes === "string" ? v.notes.trim().slice(0, 2000) : "" };
}

function skillBlock(skillId: string, building: boolean): string {
  const pack = skillsPack();
  const info = pack.index.find((k) => k.id === skillId);
  const body = pack.bodies[skillId];
  if (!info || !body) return "";
  return [
    `## Skill in use: ${info.name}`,
    "The user switched on this skill for this conversation. Treat it as your operating instructions and follow its method, steps and output format closely, in your own crew voice.",
    `${building ? "You have only the four build tools here." : "Wayfold is a chat app: you can't run scripts, open files, browse, or call tools or connectors here."} Do every step that can be done in conversation. When a step needs a tool, file or another skill you don't have, say in one line what the user should do instead (for example, run it in Claude Code), then carry on.`,
    "If the skill needs material the user hasn't given yet (a draft, facts, a record), ask for it before you start.",
    "",
    `<skill name="${skillId}">`,
    body,
    "</skill>",
  ].join("\n");
}

/** `buildDay` is set when Chassis has the build tools. The prompt can't change during a build, not even at midnight. */
function systemPrompt(agentId: keyof typeof AGENTS, mode: string | undefined, method: ThinkKey | undefined, you: You, buildDay?: string): string {
  const agent = AGENTS[agentId];
  const today = (buildDay ? noon(buildDay) : new Date()).toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "America/New_York",
  });
  if (mode === "verdict") {
    return [
      "Three members of an assistant crew each answered the same question. You read their takes and make one call for the user.",
      `Today is ${today}.`,
      "Weigh the reasons, not the votes. Be decisive, and never invent facts the takes don't contain.",
      "Write in plain English, in exactly this shape. First line: the call itself in under 12 words, with no label, no Markdown and no quotation marks. Then a blank line, then one or two sentences on the reason that settles it. Then, only if they truly disagree about something that matters, a new paragraph that starts with **Where they split:** and says who thinks what, in one or two sentences.",
      ...(you.notes ? ["The user wrote these notes about themselves:", you.notes] : []),
    ].join("\n");
  }
  const lines = [
    agent.prompt,
    "",
    "You are one of seven agents in Wayfold, a chat app where a conversation can split into separate roads. " + (you.name ? `The user is ${you.name}.` : "You don't know the user's name."),
    `Today is ${today}.`,
    "Write in plain, warm English. Use Markdown when it helps (short headings, lists, tables, code blocks), but keep everyday replies conversational and no longer than they need to be.",
  ];
  if (you.notes) {
    lines.push("", "The user wrote these notes about themselves for the whole crew. Use them when they help, without pointing them out:", "<notes>", you.notes.replace(/<\/?notes>/g, ""), "</notes>");
  }
  if (mode !== "council") {
    lines.push(
      "",
      "Only when the user asks you to remember something about them, say you've suggested it for their notes and put it alone on the last line as <remember>one short sentence about the user</remember>. Wayfold shows them a button to save it. Never put anything confidential there.",
    );
  }
  if (mode === "council") {
    lines.push(
      "",
      "Right now you are one of three crew members answering the same question side by side. Give your own take from your specialty in under 200 words. Don't mention the other agents.",
    );
  }
  if (mode === "second") {
    lines.push(
      "",
      "Another crew member has just answered, and the user wants you as well. Give your own answer to their question from your specialty. Say plainly where you agree, what you'd change and what was missed. Don't repeat what's already covered.",
    );
  }
  const methodPrompt = buildDay ? BUILD_LOOP : method ? THINKING[method].prompt : undefined;
  if (methodPrompt) lines.push("", methodPrompt);
  if (method === "research" && mode !== "council") lines.push("The user sees a numbered link after each claim you cite, so don't write links or source numbers yourself.");
  if (mode === "reroll") {
    lines.push("", "This is another angle on the same question: answer the last message afresh, from a noticeably different angle than an obvious first answer.");
  }
  return lines.join("\n");
}

export async function POST(request: Request) {
  let body: { agentId?: unknown; model?: unknown; messages?: unknown; mode?: unknown; skillId?: unknown; thinking?: unknown; you?: unknown; build?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Bad request." }, { status: 400 });
  }

  const wantsAuto = body.agentId === "auto";
  let agentId: AgentId = isAgentId(body.agentId) ? body.agentId : "blip";
  const askedModel: ModelKey | undefined = isModelKey(body.model) ? body.model : undefined;
  const mode = typeof body.mode === "string" ? body.mode : undefined;
  const think: ThinkKey = isThinkKey(body.thinking) ? body.thinking : "auto";

  const raw = Array.isArray(body.messages) ? body.messages : [];
  const messages: InMsg[] = raw
    .filter((m): m is InMsg => !!m && typeof m === "object" && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({ role: m.role, content: m.content, files: m.role === "user" && Array.isArray(m.files) ? m.files.filter(isFile).slice(0, 20) : undefined }))
    .filter((m) => m.content.trim() !== "" || !!m.files?.length)
    .slice(-MAX_MESSAGES);

  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return Response.json({ error: "The last message must be from you." }, { status: 400 });
  }
  const total = messages.reduce((n, m) => n + m.content.length, 0);
  const fileText = messages.reduce((n, m) => n + (m.files ?? []).reduce((k, f) => k + (f.kind === "text" ? f.data.length : 0), 0), 0);
  if (total > MAX_CHARS || fileText > MAX_FILE_TEXT) {
    return Response.json({ error: "This chat is too long to go on. Start a new one." }, { status: 413 });
  }

  const build = readBuild(body.build);
  if (typeof build === "string") {
    console.error("build refused", build);
    return Response.json({ error: "This build got out of step. Send your message again." }, { status: 400 });
  }

  let client: Anthropic;
  try {
    client = await makeClient();
  } catch (err) {
    console.error("no gateway credentials", err instanceof Error ? err.message : String(err));
    return Response.json({ error: "Wayfold can't reach Claude: no AI Gateway credentials on the server." }, { status: 500 });
  }

  // Auto: a quick Haiku call picks the crew member, who then answers on their own model.
  let routeCost = 0;
  if (wantsAuto) {
    const asked = messages[messages.length - 1];
    const files = (asked.files ?? []).map((f) => `${f.kind === "image" ? "a photo" : f.kind === "pdf" ? "a PDF" : "a document"} called ${label(f.name)}`);
    const last = asked.content.slice(0, 4000) + (files.length ? `\n\n(Attached: ${files.join(", ")})` : "");
    try {
      // One word needs no thinking. The cap leaves room for some anyway, because thinking counts toward it.
      const r = await client.messages.create(
        {
          model: modelId(MODELS.haiku.id),
          max_tokens: 512,
          thinking: { type: "disabled" },
          system: ROUTER_PROMPT,
          messages: [{ role: "user", content: last }],
        },
        { signal: request.signal },
      );
      const word = r.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim().toLowerCase();
      const hit = (Object.keys(AGENTS) as AgentId[]).find((id) => word.startsWith(id));
      if (hit) agentId = hit;
      else console.error("router named nobody", r.stop_reason, JSON.stringify(word.slice(0, 40)));
      routeCost = costUSD("haiku", r.usage.input_tokens, r.usage.output_tokens);
    } catch (err) {
      if (!request.signal.aborted) console.error("router failed", err instanceof Error ? err.message : String(err));
    }
  }
  const modelKey: ModelKey = wantsAuto ? AGENTS[agentId].model : (askedModel ?? AGENTS[agentId].model);
  const agent = AGENTS[agentId];

  const model = MODELS[modelKey];
  const encoder = new TextEncoder();
  // Depth comes from the thinking picker; the method (web search, build plan…) comes from the
  // crew member, unless an older chat saved a specialist mode in its thinking setting.
  const opt = THINKING[think];
  const method: ThinkKey | undefined = opt.kind === "mode" ? think : agent.method;
  const methodOpt = method ? THINKING[method] : undefined;
  // A build goes a turn at a time: the browser runs the tools and posts again. Without one, Chassis answers in one go.
  const building = method === "build" && mode !== "council" && mode !== "verdict" ? build : null;
  const effort = mode === "verdict" ? "medium" : (opt.kind === "depth" ? opt.effort : null) ?? (building ? "medium" : methodOpt?.effort) ?? model.effort;
  const maxTokens = mode === "verdict" ? 8000 : mode === "council" ? 16000 : building?.again || effort === "max" || effort === "xhigh" ? 64000 : 32000;
  const sys = systemPrompt(agentId, mode, method, readYou(body.you), building?.day);
  const skill = typeof body.skillId === "string" ? skillBlock(body.skillId, !!building) : "";
  // A skill is large and the same from message to message, and a build sends everything again each turn, so those are cached.
  const system: BetaTextBlockParam[] = [{ type: "text", text: sys }, ...(skill ? [{ type: "text" as const, text: skill }] : [])];
  if (skill || building) system[system.length - 1].cache_control = { type: "ephemeral" };
  // Server-side refusal fallback is a beta of the Anthropic API itself; use it when calling Anthropic directly.
  const fallback = DIRECT && modelKey !== "haiku";

  const lastFiles = messages.findLastIndex((m) => m.files?.length);

  const bill = meter(modelKey, routeCost + (building?.spent ?? 0));
  // Every line carries what the reply has cost so far, in case it is the last one the browser sees.
  const send = (controller: ReadableStreamDefaultController, obj: object) =>
    controller.enqueue(encoder.encode(JSON.stringify({ ...obj, spent: bill.total() }) + "\n"));

  const stream = new ReadableStream({
    async start(controller) {
      try {
        const convo: BetaMessageParam[] = messages.map((m, i) => toBlocks(m, i === lastFiles));
        // Three-takes answers stay short and fast, so they skip web search.
        let useWeb = !!methodOpt?.web && mode !== "council" && mode !== "verdict";
        if (wantsAuto) send(controller, { agent: agentId, model: modelKey });
        if (building) {
          await buildTurn({
            client,
            model: modelId(model.id),
            system,
            history: convo,
            build: building,
            effort,
            maxTokens,
            fallback,
            direct: DIRECT,
            signal: request.signal,
            see: bill.see,
            send: (line) => send(controller, "done" in line ? { ...line, cost: bill.total(), model: modelKey } : line),
          });
          return;
        }
        let inTok = 0;
        let outTok = 0;
        let note: string | undefined;
        const searches = followSearches((line) => send(controller, line));
        const runTurn = (tools: BetaToolUnion[] | undefined) =>
          client.beta.messages.stream(
            {
              model: modelId(model.id),
              max_tokens: maxTokens,
              system,
              thinking: { type: "adaptive", display: "summarized" },
              output_config: { effort },
              messages: tools ? kept(convo) : convo,
              ...(tools ? { tools } : {}),
              ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
            },
            { signal: request.signal },
          );

        const webTools = webSearchTools().map((t) => (effort === "low" ? ({ ...t, max_uses: 2 } as BetaToolUnion) : t)); // Quick: each search adds a lot to read
        let webStep = 0;

        // Web search can pause a long turn (stop_reason "pause_turn"); continue it a few times.
        for (let round = 0; round < 5; round++) {
          let s;
          try {
            s = runTurn(useWeb ? [webTools[webStep]] : undefined);
            for await (const event of s) {
              bill.see(event);
              if (event.type === "content_block_delta") {
                if (event.delta.type === "text_delta") send(controller, { t: event.delta.text });
                else if (event.delta.type === "thinking_delta") send(controller, { th: event.delta.thinking });
              } else if (event.type === "content_block_start") {
                if (event.content_block.type === "server_tool_use") send(controller, { st: "Searching the web" });
                else if (event.content_block.type === "web_search_tool_result") send(controller, { st: "Reading sources" });
                else if (event.content_block.type === "thinking") send(controller, { st: "Thinking" });
                else if (event.content_block.type === "text") send(controller, { st: "" });
              }
              searches.see(event);
            }
          } catch (err) {
            // If the route to Claude can't run web search, answer without it rather than fail.
            // Try the next, older search tool first; drop search only when none is accepted.
            if (useWeb && round === 0 && err instanceof Anthropic.APIError && err.status === 400) {
              console.error("web search tool refused", webTools[webStep].type, JSON.stringify(err.error ?? err.message).slice(0, 300));
              if (webStep < webTools.length - 1) webStep++;
              else {
                useWeb = false;
                note = "Live web search isn't available on this connection, so this answer is from Claude's own knowledge.";
              }
              round--;
              continue;
            }
            throw err;
          }
          const final = await s.finalMessage();
          const u = final.usage;
          inTok += u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
          outTok += u.output_tokens;
          send(controller, {});
          if (final.stop_reason === "pause_turn") {
            convo.push({ role: "assistant", content: final.content });
            continue;
          }
          note = noteFor(final.stop_reason) ?? note;
          break;
        }
        send(controller, {
          done: true,
          cost: bill.total(),
          inTok,
          outTok,
          model: modelKey,
          note,
          sources: searches.sources(),
        });
      } catch (err) {
        const message = claudeErrorMessage(err);
        // The browser may already be gone if the owner pressed Stop.
        if (!request.signal.aborted) send(controller, { error: message, cost: bill.total() });
      } finally {
        if (!request.signal.aborted) controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
