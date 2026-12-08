import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type * as z from "zod";
import { env } from "@/lib/env";
import { settings } from "@/config/settings";
import { claudeCostUSD } from "@/lib/cost";
import { logUsage } from "@/lib/usage";
import { ProviderError } from "@/lib/vendors/provider-error";

/**
 * Claude via the official SDK. Haiku 5.5 is the default; Sonnet 5.5 writes Deeper answers and legal updates.
 * Both models think adaptively by default; `effort` keeps classification calls cheap.
 */
let client: Anthropic | null = null;
function anthropic(): Anthropic {
  if (!client) client = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY"), maxRetries: 2, timeout: 120_000 });
  return client;
}

export type ModelChoice = "default" | "deep";
export type Effort = "low" | "medium" | "high";

export interface ClaudeCall {
  model: ModelChoice;
  prompt: string;
  system?: string;
  maxTokens?: number;
  effort?: Effort;
  purpose: string;
  userId?: string | null;
  threadId?: string | null;
}

export interface ClaudeText {
  text: string;
  refused: boolean;
  stopReason: string | null;
  inputTokens: number;
  outputTokens: number;
  model: string;
}

/** Map SDK errors to ProviderError so the app can show provider-state banners (§11). */
export function toProviderError(e: unknown): ProviderError | unknown {
  if (!(e instanceof Anthropic.APIError)) return e;
  const status = e.status;
  const body = JSON.stringify((e as { error?: unknown }).error ?? {}).slice(0, 400);
  if (/enforced_spend_limit_reached|spend_limit|billing_error|credit balance/i.test(`${body} ${e.message}`) || status === 402) {
    return new ProviderError("anthropic", "spend_limit", `spend limit or billing (${status})`, status);
  }
  if (status === 401 || status === 403) return new ProviderError("anthropic", "auth", `not authorised (${status})`, status);
  if (status === 404) return new ProviderError("anthropic", "not_found", "model not found", 404);
  if (status === 429) return new ProviderError("anthropic", "rate_limited", "rate limited", 429);
  if (status === 400) return new ProviderError("anthropic", "bad_request", e.message.slice(0, 300), 400);
  return new ProviderError("anthropic", "http", `HTTP ${status ?? "?"}`, status ?? undefined);
}

function modelId(choice: ModelChoice): string {
  return choice === "deep" ? settings.models.deep : settings.models.default;
}

async function record(call: ClaudeCall, model: string, usage: { input_tokens: number; output_tokens: number }) {
  await logUsage({
    kind: "claude",
    model,
    userId: call.userId,
    threadId: call.threadId,
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    estCostUSD: claudeCostUSD(model, usage.input_tokens, usage.output_tokens),
    purpose: call.purpose,
  });
}

/** Plain-text call. A refusal (`stop_reason: "refusal"`) returns refused=true and empty text, never throws. */
export async function claudeText(call: ClaudeCall): Promise<ClaudeText> {
  const model = modelId(call.model);
  try {
    const res = await anthropic().messages.create({
      model,
      max_tokens: call.maxTokens ?? 4000,
      ...(call.system ? { system: call.system } : {}),
      messages: [{ role: "user", content: call.prompt }],
      output_config: { effort: call.effort ?? "medium" },
    });
    await record(call, model, res.usage);
    const refused = res.stop_reason === "refusal";
    // A Sonnet refusal is retried once on Haiku (see DECISIONS.md #17).
    if (refused && call.model === "deep") return claudeText({ ...call, model: "default", purpose: `${call.purpose}:refusal_retry` });
    const text = refused
      ? ""
      : res.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("")
          .trim();
    return { text, refused, stopReason: res.stop_reason, inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens, model };
  } catch (e) {
    throw toProviderError(e);
  }
}

/** Structured call: the reply is validated against `schema`. Returns null on refusal or unparseable output. */
export async function claudeJson<S extends z.ZodType>(call: ClaudeCall & { schema: S }): Promise<{ data: z.infer<S> | null; refused: boolean }> {
  const model = modelId(call.model);
  try {
    const res = await anthropic().messages.parse({
      model,
      max_tokens: call.maxTokens ?? 2000,
      ...(call.system ? { system: call.system } : {}),
      messages: [{ role: "user", content: call.prompt }],
      output_config: { effort: call.effort ?? "low", format: zodOutputFormat(call.schema) },
    });
    await record(call, model, res.usage);
    if (res.stop_reason === "refusal") {
      if (call.model === "deep") return claudeJson({ ...call, model: "default", purpose: `${call.purpose}:refusal_retry` });
      return { data: null, refused: true };
    }
    return { data: (res.parsed_output ?? null) as z.infer<S> | null, refused: false };
  } catch (e) {
    throw toProviderError(e);
  }
}

/** Keys check: confirms the key works and the model exists, without generating tokens. */
export async function anthropicModelInfo(choice: ModelChoice): Promise<{ id: string; displayName: string }> {
  try {
    const m = await anthropic().models.retrieve(modelId(choice));
    return { id: m.id, displayName: m.display_name };
  } catch (e) {
    throw toProviderError(e);
  }
}
