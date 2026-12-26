"use client";

import type { AgentId, ModelKey, Pick, ThinkKey } from "./crew";
import type { Outgoing } from "./files";
import type { Source } from "./kept";
import { splitRemember, type You } from "./you";

// Sends a message to the crew and reads the reply as it is written.

export type StreamResult = { text: string; cost: number; note?: string; error?: string; thinking?: string; sources?: Source[]; remember?: string };
export type Live = { text: string; thinking: string; status: string; agent?: AgentId; model?: ModelKey };

export async function streamReply(...[args, onUpdate, signal]: Parameters<typeof stream>): Promise<StreamResult> {
  const r = await stream(args, (live) => onUpdate({ ...live, text: splitRemember(live.text).text }), signal);
  return { ...r, ...splitRemember(r.text) };
}

async function stream(
  args: { agentId: Pick; model: ModelKey; messages: Outgoing[]; mode?: string; skillId?: string; thinking?: ThinkKey; you?: You },
  onUpdate: (live: Live) => void,
  signal: AbortSignal,
): Promise<StreamResult> {
  let text = "";
  let thinking = "";
  let status = "";
  let spent = 0; // what it has cost so far
  // Keep what did arrive. The reason goes under it, or in its place when there is nothing to show.
  const cutShort = (why: string): StreamResult => ({ text, cost: spent, thinking: thinking || undefined, ...(text ? { note: why } : { error: why }) });
  let res: Response;
  try {
    res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
      signal,
    });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") return { text, cost: 0, note: "Stopped." };
    return { text, cost: 0, error: "Couldn't reach Wayfold. Check your connection." };
  }
  if (res.status === 401) {
    window.location.href = "/login";
    return { text, cost: 0, error: "Locked." };
  }
  if (!res.ok || !res.body) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return { text, cost: 0, error: data.error ?? `Request failed (${res.status}).` };
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let out: StreamResult | null = null;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const ev = JSON.parse(line) as { t?: string; th?: string; st?: string; agent?: AgentId; model?: ModelKey; done?: boolean; cost?: number; spent?: number; note?: string; error?: string; sources?: Source[] };
        spent = ev.cost ?? ev.spent ?? spent;
        if (ev.agent) {
          onUpdate({ text, thinking, status, agent: ev.agent, model: ev.model });
        } else if (ev.t) {
          text += ev.t;
          status = "";
          onUpdate({ text, thinking, status });
        } else if (ev.th) {
          thinking += ev.th;
          onUpdate({ text, thinking, status: status || "Thinking" });
        } else if (typeof ev.st === "string") {
          status = ev.st;
          onUpdate({ text, thinking, status });
        } else if (ev.done) {
          out = { text, cost: spent, note: ev.note, sources: ev.sources?.length ? ev.sources : undefined };
        } else if (ev.error) {
          out = cutShort(ev.error);
        }
      }
    }
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") return { ...cutShort(""), error: undefined, note: "Stopped." };
    return cutShort("The connection dropped.");
  }
  return out ? { ...out, thinking: thinking || undefined } : cutShort("This reply was cut off before it finished.");
}

