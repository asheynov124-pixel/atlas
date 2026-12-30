import { envKey } from "./probe";
import type { AgentId, DirectorId } from "./types";

const TIMEOUT_MS = 90_000;

export async function completeAgent(agentId: AgentId, system: string, prompt: string, signal: AbortSignal): Promise<string> {
  switch (agentId) {
    case "claude-code":
      return anthropic(system, prompt, signal);
    case "codex":
      return openai(system, prompt, signal, envKey("CODEX_API_KEY", "OPENAI_API_KEY"), "gpt-6.2-sol");
    case "antigravity":
      return gemini(system, prompt, signal);
    case "grok-build":
      return xai(system, prompt, signal);
    default: {
      const exhaustive: never = agentId;
      return exhaustive;
    }
  }
}

export async function completeDirector(directorId: DirectorId, system: string, prompt: string, signal: AbortSignal): Promise<string> {
  switch (directorId) {
    case "hermes":
      if (envKey("OPENROUTER_API_KEY", "HERMES_API_KEY")) {
        return openaiCompatible({
          url: "https://openrouter.ai/api/v1/chat/completions",
          key: envKey("OPENROUTER_API_KEY", "HERMES_API_KEY"),
          model: "nousresearch/hermes-4-70b",
          system,
          prompt,
          signal,
        });
      }
      return ollama(system, prompt, signal);
    case "claude":
      return anthropic(system, prompt, signal);
    case "gpt":
      return openai(system, prompt, signal, envKey("OPENAI_API_KEY", "CODEX_API_KEY"), "gpt-6.2-sol");
    case "grok":
      return xai(system, prompt, signal);
    case "gemini":
      return gemini(system, prompt, signal);
    default: {
      const exhaustive: never = directorId;
      return exhaustive;
    }
  }
}

async function anthropic(system: string, prompt: string, signal: AbortSignal): Promise<string> {
  const key = envKey("ANTHROPIC_API_KEY");
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set");
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-opus-5-5",
      max_tokens: 4096,
      system,
      messages: [{ role: "user", content: prompt }],
    }),
    signal: withTimeout(signal),
  });
  const data = (await readJson(response)) as { content?: Array<{ text?: string }>; error?: { message?: string } };
  if (!response.ok) throw new Error(data.error?.message || `Anthropic ${response.status}`);
  return (data.content ?? []).map((part) => part.text ?? "").join("").trim();
}

async function openai(system: string, prompt: string, signal: AbortSignal, key: string, model: string): Promise<string> {
  if (!key) throw new Error("OPENAI_API_KEY is not set");
  return openaiCompatible({
    url: "https://api.openai.com/v1/chat/completions",
    key,
    model,
    system,
    prompt,
    signal,
  });
}

async function xai(system: string, prompt: string, signal: AbortSignal): Promise<string> {
  const key = envKey("XAI_API_KEY");
  if (!key) throw new Error("XAI_API_KEY is not set");
  return openaiCompatible({
    url: "https://api.x.ai/v1/chat/completions",
    key,
    model: "grok-4.7",
    system,
    prompt,
    signal,
  });
}

async function gemini(system: string, prompt: string, signal: AbortSignal): Promise<string> {
  const key = envKey("GEMINI_API_KEY", "GOOGLE_API_KEY");
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent?key=${encodeURIComponent(key)}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
    }),
    signal: withTimeout(signal),
  });
  const data = (await readJson(response)) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    error?: { message?: string };
  };
  if (!response.ok) throw new Error(data.error?.message || `Gemini ${response.status}`);
  return (data.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? "").join("").trim();
}

async function ollama(system: string, prompt: string, signal: AbortSignal): Promise<string> {
  const host = envKey("OLLAMA_HOST") || "http://127.0.0.1:11434";
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host) && !envKey("OLLAMA_HOST")) {
    throw new Error("Ollama host is not local");
  }
  const allowed = envKey("OLLAMA_HOST") ? host.replace(/\/$/, "") : "http://127.0.0.1:11434";
  if (envKey("OLLAMA_HOST") && !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(allowed)) {
    throw new Error("Ollama host must be local");
  }
  const response = await fetch(`${allowed}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: envKey("HERMES_OLLAMA_MODEL") || "hermes3",
      stream: false,
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
    }),
    signal: withTimeout(signal),
  });
  const data = (await readJson(response)) as { message?: { content?: string }; error?: string };
  if (!response.ok) throw new Error(data.error || `Ollama ${response.status}`);
  return (data.message?.content ?? "").trim();
}

async function openaiCompatible(input: {
  url: string;
  key: string;
  model: string;
  system: string;
  prompt: string;
  signal: AbortSignal;
}): Promise<string> {
  const response = await fetch(input.url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${input.key}`,
    },
    body: JSON.stringify({
      model: input.model,
      messages: [
        { role: "system", content: input.system },
        { role: "user", content: input.prompt },
      ],
    }),
    signal: withTimeout(input.signal),
  });
  const data = (await readJson(response)) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  if (!response.ok) throw new Error(data.error?.message || `Model ${response.status}`);
  return (data.choices?.[0]?.message?.content ?? "").trim();
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { error: { message: text.slice(0, 400) } };
  }
}

function withTimeout(signal: AbortSignal): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]);
}
