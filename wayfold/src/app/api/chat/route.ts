import Anthropic from "@anthropic-ai/sdk";
import { getVercelOidcToken } from "@vercel/oidc";
import type { BetaContentBlock, BetaMessageParam, BetaToolUnion } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { AGENTS, MODELS, ROUTER_PROMPT, THINKING, costUSD, isAgentId, isModelKey, isThinkKey, type AgentId, type ModelKey, type ThinkKey } from "@/lib/crew";
import { skillsPack } from "@/lib/skills-server";

export const runtime = "nodejs";
export const maxDuration = 300;

type InMsg = { role: "user" | "assistant"; content: string };

const MAX_MESSAGES = 200;
const MAX_CHARS = 400_000;

// Two ways to reach Claude: your own Anthropic API key (direct), or Vercel AI Gateway
// (an AI_GATEWAY_API_KEY, or the deployment's OIDC token).
const DIRECT = !!process.env.ANTHROPIC_API_KEY;

async function makeClient(): Promise<Anthropic> {
  if (DIRECT) return new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const key = process.env.AI_GATEWAY_API_KEY || (await getVercelOidcToken());
  return new Anthropic({ apiKey: key, baseURL: "https://ai-gateway.vercel.sh" });
}

// Gateway ids look like "anthropic/claude-opus-5.5"; the Anthropic API wants "claude-opus-5-5".
function modelId(gatewayId: string): string {
  return DIRECT ? gatewayId.replace(/^anthropic\//, "").replace(/\./g, "-") : gatewayId;
}

function skillBlock(skillId: string): string {
  const pack = skillsPack();
  const info = pack.index.find((k) => k.id === skillId);
  const body = pack.bodies[skillId];
  if (!info || !body) return "";
  return [
    `## Skill in use: ${info.name}`,
    "Adi switched on this skill for this conversation. Treat it as your operating instructions and follow its method, steps and output format closely, in your own crew voice.",
    "Wayfold is a chat app: you can't run scripts, open files, browse, or call tools or connectors here. Do every step that can be done in conversation. When a step needs a tool, file or another skill you don't have, say in one line what Adi should do instead (for example, run it in Claude Code), then carry on.",
    "If the skill needs material Adi hasn't given yet (a draft, facts, a record), ask for it before you start.",
    "",
    `<skill name="${skillId}">`,
    body,
    "</skill>",
  ].join("\n");
}

function systemPrompt(agentId: keyof typeof AGENTS, mode: string | undefined, method: ThinkKey | undefined): string {
  const agent = AGENTS[agentId];
  const today = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "America/New_York",
  });
  const lines = [
    agent.prompt,
    "",
    "You are one of seven agents in Wayfold, a chat app where conversations can fork into alternate dimensions. The user is Adelin.",
    `Today is ${today}.`,
    "Write in plain, warm English. Use Markdown when it helps (short headings, lists, tables, code blocks), but keep everyday replies conversational and no longer than they need to be.",
  ];
  if (mode === "council") {
    lines.push(
      "",
      "Right now you are one of three crew members answering the same question side by side. Give your own take from your specialty in under 200 words. Don't mention the other agents.",
    );
  }
  const methodPrompt = method ? THINKING[method].prompt : undefined;
  if (methodPrompt) lines.push("", methodPrompt);
  if (mode === "reroll") {
    lines.push("", "This is an alternate-dimension take: answer the last message afresh, from a noticeably different angle than an obvious first answer.");
  }
  return lines.join("\n");
}

/** Gather cited pages; also keep every page the search returned, as a fallback when nothing is cited. */
function collectSources(content: BetaContentBlock[], cited: Map<string, string>, found: Map<string, string>) {
  for (const block of content) {
    if (block.type === "text" && block.citations) {
      for (const c of block.citations) {
        if (c.type === "web_search_result_location" && c.url && !cited.has(c.url)) cited.set(c.url, c.title || new URL(c.url).hostname);
      }
    } else if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
      for (const r of block.content) {
        if (r.type === "web_search_result" && r.url && !found.has(r.url)) found.set(r.url, r.title || new URL(r.url).hostname);
      }
    }
  }
}

export async function POST(request: Request) {
  let body: { agentId?: unknown; model?: unknown; messages?: unknown; mode?: unknown; skillId?: unknown; thinking?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Bad request." }, { status: 400 });
  }

  const wantsAuto = body.agentId === "auto";
  let agentId: AgentId = isAgentId(body.agentId) ? body.agentId : "blip";
  const askedModel: ModelKey | undefined = isModelKey(body.model) ? body.model : undefined;
  const mode = typeof body.mode === "string" ? body.mode : undefined;
  const skill = typeof body.skillId === "string" ? skillBlock(body.skillId) : "";
  const think: ThinkKey = isThinkKey(body.thinking) ? body.thinking : "auto";

  const raw = Array.isArray(body.messages) ? body.messages : [];
  const messages: InMsg[] = raw
    .filter(
      (m): m is InMsg =>
        !!m && typeof m === "object" && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim() !== "",
    )
    .slice(-MAX_MESSAGES);

  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return Response.json({ error: "The last message must be from you." }, { status: 400 });
  }
  const total = messages.reduce((n, m) => n + m.content.length, 0);
  if (total > MAX_CHARS) {
    return Response.json({ error: "This dimension is too long. Fork it or start a new chat." }, { status: 413 });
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
    const last = messages[messages.length - 1].content.slice(0, 4000);
    try {
      const r = await client.messages.create({
        model: modelId(MODELS.haiku.id),
        max_tokens: 8,
        system: ROUTER_PROMPT,
        messages: [{ role: "user", content: last }],
      });
      const word = r.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim().toLowerCase();
      const hit = (Object.keys(AGENTS) as AgentId[]).find((id) => word.startsWith(id));
      if (hit) agentId = hit;
      routeCost = costUSD("haiku", r.usage.input_tokens, r.usage.output_tokens);
    } catch (err) {
      console.error("router failed", err instanceof Error ? err.message : String(err));
    }
  }
  const modelKey: ModelKey = wantsAuto ? AGENTS[agentId].model : (askedModel ?? AGENTS[agentId].model);
  const agent = AGENTS[agentId];

  const model = MODELS[modelKey];
  const encoder = new TextEncoder();
  const send = (controller: ReadableStreamDefaultController, obj: unknown) =>
    controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));

  // Depth comes from the thinking picker; the method (web search, build plan…) comes from the
  // crew member, unless an older chat saved a specialist mode in its thinking setting.
  const opt = THINKING[think];
  const method: ThinkKey | undefined = opt.kind === "mode" ? think : agent.method;
  const methodOpt = method ? THINKING[method] : undefined;
  const effort = (opt.kind === "depth" ? opt.effort : null) ?? methodOpt?.effort ?? model.effort;
  const maxTokens = mode === "council" ? 16000 : effort === "max" || effort === "xhigh" ? 64000 : 32000;
  // The skill block is large and identical turn to turn, so it's cached.
  const sys = systemPrompt(agentId, mode, method);
  const system = skill
    ? [
        { type: "text" as const, text: sys },
        { type: "text" as const, text: skill, cache_control: { type: "ephemeral" as const } },
      ]
    : sys;
  // Server-side refusal fallback is a beta of the Anthropic API itself; use it when calling Anthropic directly.
  const fallback = DIRECT && modelKey !== "haiku";

  const stream = new ReadableStream({
    async start(controller) {
      try {
        const convo: BetaMessageParam[] = messages.map((m) => ({ role: m.role, content: m.content }));
        // Three-takes answers stay short and fast, so they skip web search.
        let useWeb = !!methodOpt?.web && mode !== "council";
        if (wantsAuto) send(controller, { agent: agentId, model: modelKey });
        let billedIn = 0;
        let inTok = 0;
        let outTok = 0;
        let searches = 0;
        let note: string | undefined;
        const sources = new Map<string, string>();
        const found = new Map<string, string>();
        const runTurn = (tools: BetaToolUnion[] | undefined) =>
          client.beta.messages.stream(
            {
              model: modelId(model.id),
              max_tokens: maxTokens,
              system,
              thinking: { type: "adaptive", display: "summarized" },
              output_config: { effort },
              messages: convo,
              ...(tools ? { tools } : {}),
              ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
            },
            { signal: request.signal },
          );

        // The AI Gateway documents the 2025 search tool and ignores newer ones it doesn't know,
        // so it gets that version; a direct Anthropic key gets the current one.
        const webTools: BetaToolUnion[] = DIRECT
          ? [
              { type: "web_search_20260318", name: "web_search", max_uses: 8 },
              { type: "web_search_20250305", name: "web_search", max_uses: 5 },
            ]
          : [
              { type: "web_search_20250305", name: "web_search", max_uses: 5 },
              { type: "web_search_20250305", name: "web_search", max_uses: 1 },
            ];
        let webStep = 0;

        // Web search can pause a long turn (stop_reason "pause_turn"); continue it a few times.
        for (let round = 0; round < 5; round++) {
          let s;
          try {
            s = runTurn(useWeb ? [webTools[webStep]] : undefined);
            for await (const event of s) {
              if (event.type === "content_block_delta") {
                if (event.delta.type === "text_delta") send(controller, { t: event.delta.text });
                else if (event.delta.type === "thinking_delta") send(controller, { th: event.delta.thinking });
              } else if (event.type === "content_block_start") {
                if (event.content_block.type === "server_tool_use") send(controller, { st: "Searching the web" });
                else if (event.content_block.type === "web_search_tool_result") send(controller, { st: "Reading sources" });
                else if (event.content_block.type === "thinking") send(controller, { st: "Thinking" });
                else if (event.content_block.type === "text") send(controller, { st: "" });
              }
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
          // Price cache writes at 1.25x and cache reads at 0.1x of normal input.
          billedIn += u.input_tokens + 1.25 * (u.cache_creation_input_tokens ?? 0) + 0.1 * (u.cache_read_input_tokens ?? 0);
          outTok += u.output_tokens;
          searches += u.server_tool_use?.web_search_requests ?? 0;
          collectSources(final.content, sources, found);
          if (final.stop_reason === "pause_turn") {
            convo.push({ role: "assistant", content: final.content });
            continue;
          }
          if (final.stop_reason === "refusal") note = "Claude declined to continue this one. Try rephrasing, or ask another crew member.";
          if (final.stop_reason === "max_tokens") note = "The reply hit its length limit. Ask to continue.";
          break;
        }
        // Web search is billed at $10 per 1,000 searches.
        const cost = costUSD(modelKey, billedIn, outTok) + searches * 0.01 + routeCost;
        send(controller, {
          done: true,
          cost,
          inTok,
          outTok,
          model: modelKey,
          note,
          sources: [...(sources.size ? sources : found)].slice(0, sources.size ? 12 : 6).map(([url, title]) => ({ url, title })),
        });
      } catch (err) {
        let message = "Something went wrong reaching Claude.";
        if (err instanceof Anthropic.APIError) {
          console.error("gateway error", err.status, JSON.stringify(err.error ?? err.message).slice(0, 500));
          const detail = JSON.stringify(err.error ?? err.message);
          if (/free tier/i.test(detail)) message = "Claude needs AI Gateway credit: the free tier doesn't include Claude models. Add credit in Vercel (AI Gateway → Top up).";
          else if (err.status === 402) message = "The AI Gateway is out of credit. Top it up in Vercel to keep chatting.";
          else if (err.status === 401 || err.status === 403) message = DIRECT ? "Your Anthropic API key was rejected. Check ANTHROPIC_API_KEY in Vercel." : "Wayfold isn't authorized with the AI Gateway.";
          else if (err.status === 429) message = "Too many requests right now. Wait a moment and try again.";
          else if (err.status && err.status >= 500) message = "Claude is having trouble right now. Try again in a moment.";
          else message = `Request failed (${err.status ?? "network"}).`;
        } else if (err instanceof Error && err.name === "AbortError") {
          message = "Stopped.";
        } else {
          console.error("chat error", err instanceof Error ? err.message : String(err));
        }
        send(controller, { error: message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
