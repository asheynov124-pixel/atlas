import Anthropic from "@anthropic-ai/sdk";
import { getVercelOidcToken } from "@vercel/oidc";
import { AGENTS, MODELS, costUSD, isAgentId, isModelKey, type ModelKey } from "@/lib/crew";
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

function systemPrompt(agentId: keyof typeof AGENTS, mode: string | undefined): string {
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
  if (mode === "reroll") {
    lines.push("", "This is an alternate-dimension take: answer the last message afresh, from a noticeably different angle than an obvious first answer.");
  }
  return lines.join("\n");
}

export async function POST(request: Request) {
  let body: { agentId?: unknown; model?: unknown; messages?: unknown; mode?: unknown; skillId?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Bad request." }, { status: 400 });
  }

  const agentId = isAgentId(body.agentId) ? body.agentId : "blip";
  const modelKey: ModelKey = isModelKey(body.model) ? body.model : AGENTS[agentId].model;
  const mode = typeof body.mode === "string" ? body.mode : undefined;
  const skill = typeof body.skillId === "string" ? skillBlock(body.skillId) : "";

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

  const model = MODELS[modelKey];
  const encoder = new TextEncoder();
  const send = (controller: ReadableStreamDefaultController, obj: unknown) =>
    controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));

  const stream = new ReadableStream({
    async start(controller) {
      try {
        const s = client.messages.stream(
          {
            model: modelId(model.id),
            max_tokens: mode === "council" ? 4000 : 32000,
            // The skill block is large and identical turn to turn, so it's cached.
            system: skill
              ? [
                  { type: "text", text: systemPrompt(agentId, mode) },
                  { type: "text", text: skill, cache_control: { type: "ephemeral" } },
                ]
              : systemPrompt(agentId, mode),
            output_config: { effort: model.effort },
            messages,
          },
          { signal: request.signal },
        );
        for await (const event of s) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            send(controller, { t: event.delta.text });
          }
        }
        const final = await s.finalMessage();
        const u = final.usage;
        const inTok = u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
        // Price cache writes at 1.25x and cache reads at 0.1x of normal input.
        const billedIn = u.input_tokens + 1.25 * (u.cache_creation_input_tokens ?? 0) + 0.1 * (u.cache_read_input_tokens ?? 0);
        const outTok = final.usage.output_tokens;
        let note: string | undefined;
        if (final.stop_reason === "refusal") note = "Claude declined to continue this one. Try rephrasing, or ask another crew member.";
        if (final.stop_reason === "max_tokens") note = "The reply hit its length limit. Ask to continue.";
        send(controller, { done: true, cost: costUSD(modelKey, billedIn, outTok), inTok, outTok, model: modelKey, note });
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
