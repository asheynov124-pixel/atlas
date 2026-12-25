import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { getVercelOidcToken } from "@vercel/oidc";
import type { BetaContentBlock, BetaToolUnion } from "@anthropic-ai/sdk/resources/beta/messages/messages";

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

/** Gather cited pages; also keep every page the search returned, as a fallback when nothing is cited. */
export function collectSources(content: BetaContentBlock[], cited: Map<string, string>, found: Map<string, string>) {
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
    console.error("chat error", err instanceof Error ? err.message : String(err));
  }
  return message;
}
