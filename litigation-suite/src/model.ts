// The one door every AI feature goes through. It is shut by default: with no provider configured the suite
// runs its deterministic checks only and no document text leaves the machine. When opened, it talks to a
// model deployed inside a cloud account the firm controls (Microsoft Foundry or Amazon Bedrock). A third setting,
// "anthropic", uses a personal Claude API key: it is for testing on the sample matter and public filings, is not a
// firm-controlled cloud, and labels itself that way everywhere its name is shown.
import type Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";

export interface ModelRequest<T> { system: string; user: string; schema: z.ZodType<T>; maxTokens?: number }

export interface ModelProvider {
  /** Human-readable description shown in audit lines, e.g. "foundry:my-resource/claude-opus-5-5". */
  readonly name: string;
  json<T>(req: ModelRequest<T>): Promise<T>;
}

export class ModelRefused extends Error {}

/** A provider backed by any Anthropic-SDK client (Foundry, Bedrock). */
export function sdkProvider(client: Anthropic, model: string, name: string): ModelProvider {
  return {
    name,
    async json<T>(req: ModelRequest<T>): Promise<T> {
      const res = await client.messages.parse({
        model,
        max_tokens: req.maxTokens ?? 16000,
        thinking: { type: "adaptive" },
        system: req.system,
        messages: [{ role: "user", content: req.user }],
        output_config: { format: zodOutputFormat(req.schema) },
      });
      if (res.stop_reason === "refusal") throw new ModelRefused("The model declined this request.");
      if (res.stop_reason === "max_tokens" || res.parsed_output == null) throw new Error(`Model returned no usable answer (stop reason: ${res.stop_reason}).`);
      return res.parsed_output as T;
    },
  };
}

/**
 * Reads the provider from the environment. Returns undefined when AI is off (the default).
 *   LS_MODEL_PROVIDER=foundry  ANTHROPIC_FOUNDRY_RESOURCE=<resource>  (key or Entra ID per the Foundry SDK)
 *   LS_MODEL_PROVIDER=bedrock  AWS_REGION=<region>                    (standard AWS credential chain)
 *   LS_MODEL_PROVIDER=anthropic  ANTHROPIC_API_KEY=<key>              (personal testing only; not firm-controlled)
 *   LS_MODEL=<deployment or model id>  (default claude-opus-5-5; Bedrock adds the "anthropic." prefix)
 */
export async function providerFromEnv(env: NodeJS.ProcessEnv = process.env): Promise<ModelProvider | undefined> {
  const which = (env.LS_MODEL_PROVIDER ?? "off").toLowerCase();
  const model = env.LS_MODEL ?? "claude-opus-5-5";
  if (which === "off" || which === "") return undefined;
  if (which === "foundry") {
    const { default: AnthropicFoundry } = await import("@anthropic-ai/foundry-sdk");
    const client = new AnthropicFoundry();
    return sdkProvider(client as unknown as Anthropic, model, `foundry:${env.ANTHROPIC_FOUNDRY_RESOURCE ?? "custom"}/${model}`);
  }
  if (which === "bedrock") {
    const { AnthropicBedrockMantle } = await import("@anthropic-ai/bedrock-sdk");
    const client = new AnthropicBedrockMantle();
    const id = model.startsWith("anthropic.") ? model : `anthropic.${model}`;
    return sdkProvider(client as unknown as Anthropic, id, `bedrock:${env.AWS_REGION ?? "default"}/${id}`);
  }
  if (which === "anthropic") {
    if (!env.ANTHROPIC_API_KEY) throw new Error("LS_MODEL_PROVIDER=anthropic needs a Claude API key in ANTHROPIC_API_KEY.");
    const { default: Client } = await import("@anthropic-ai/sdk");
    return sdkProvider(new Client({ apiKey: env.ANTHROPIC_API_KEY }), model, `personal Claude API key, testing only, not firm cloud: ${model}`);
  }
  throw new Error(`Unknown LS_MODEL_PROVIDER "${which}". Use "foundry", "bedrock", "anthropic" or "off".`);
}

/** A stand-in for tests and demos: answers from a function instead of a model. */
export function fakeProvider(answer: (req: ModelRequest<unknown>) => unknown): ModelProvider {
  return { name: "fake", async json<T>(req: ModelRequest<T>) { return req.schema.parse(answer(req as ModelRequest<unknown>)); } };
}

/** Lower-cased, punctuation-free form used to test whether a quotation really appears in a source. */
export const squash = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^a-z0-9]+/g, " ").trim();

/** True when `quote` appears in `source`, ignoring case, punctuation, line breaks and bracketed alterations. */
export function quoteAppears(quote: string, source: string): boolean {
  const src = squash(source);
  // Split on ellipses and bracketed alterations; each remaining piece must appear, in order.
  const parts = quote.split(/\.\s?\.\s?\.\s?\.?|…|\[[^\]]*\]/).map(squash).filter((p) => p.length > 0);
  if (!parts.length) return false;
  let from = 0;
  for (const p of parts) {
    const at = src.indexOf(p, from);
    if (at < 0) return false;
    from = at + p.length;
  }
  return true;
}
