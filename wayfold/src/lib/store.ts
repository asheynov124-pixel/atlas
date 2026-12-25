"use client";

import type { AgentId, ModelKey, ThinkKey } from "./crew";

export type CouncilPart = { agentId: AgentId; content: string; done: boolean; error?: string; note?: string; cost?: number };

export type Msg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  agentId?: AgentId;
  model?: ModelKey;
  cost?: number;
  note?: string;
  error?: string;
  streaming?: boolean;
  partial?: boolean; // the app closed before this reply finished
  council?: CouncilPart[];
  skillId?: string;
  thinking?: string; // summary of Claude's reasoning
  think?: ThinkKey; // depth or mode used
  status?: string; // live: Thinking, Searching the web…
  sources?: { url: string; title: string }[];
  picked?: boolean; // Auto chose this crew member
  at?: number; // when the reply finished
};

export type Chat = {
  id: string;
  title: string;
  agentId: AgentId;
  model: ModelKey;
  dim: number; // which road this is: 1 is the original
  rootId: string; // all roads of one conversation share a root
  forkedFrom?: string; // title of the road this split from
  skillId?: string; // a skill switched on for this conversation
  autoPick?: boolean; // Auto picks the crew member on the next message
  think?: ThinkKey; // thinking depth or mode for this conversation
  pinned?: boolean;
  createdAt: number;
  updatedAt: number;
  messages: Msg[];
};


export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

/** When a conversation began. A fork has its own date, so look across its whole family. */
export function startedAt(chat: Chat, chats: Chat[]): number {
  return Math.min(chat.createdAt, ...chats.filter((c) => c.rootId === chat.rootId).map((c) => c.createdAt));
}

/** Turn a chat into the alternating user/assistant list the API expects. */
export function toApiMessages(messages: Msg[], names: Record<string, string>): { role: "user" | "assistant"; content: string }[] {
  const out: { role: "user" | "assistant"; content: string }[] = [];
  for (const m of messages) {
    let content = m.content;
    if (m.council) {
      content = m.council
        .filter((p) => p.content.trim())
        .map((p) => `**${names[p.agentId] ?? p.agentId}:** ${p.content}`)
        .join("\n\n");
    }
    if (!content.trim() || m.error) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content += "\n\n" + content;
    else out.push({ role: m.role, content });
  }
  return out;
}
