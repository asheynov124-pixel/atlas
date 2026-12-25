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
  dim: number; // 1 = original dimension
  rootId: string; // all dimensions of one conversation share a root
  forkedFrom?: string; // title of the dimension this came from
  skillId?: string; // a skill switched on for this conversation
  autoPick?: boolean; // Auto picks the crew member on the next message
  think?: ThinkKey; // thinking depth or mode for this conversation
  createdAt: number;
  updatedAt: number;
  messages: Msg[];
};

const CHATS_KEY = "wf_chats_v1";
const FLUID_KEY = "wf_fluid_v1";

export const TANK_USD = Number(process.env.NEXT_PUBLIC_WAYFOLD_TANK_USD || "5");

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export function loadChats(): Chat[] {
  try {
    const raw = localStorage.getItem(CHATS_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as Chat[];
    // A reload mid-stream leaves half-written messages: mark them finished.
    return list.map((c) => ({
      ...c,
      messages: c.messages.map((m) =>
        m.streaming ? { ...m, streaming: false, council: m.council?.map((p) => ({ ...p, done: true })) } : m,
      ),
    }));
  } catch {
    return [];
  }
}

export function saveChats(chats: Chat[]) {
  try {
    localStorage.setItem(CHATS_KEY, JSON.stringify(chats));
  } catch {
    // storage full: keep running in memory
  }
}

/** When a conversation began. A fork has its own date, so look across its whole family. */
export function startedAt(chat: Chat, chats: Chat[]): number {
  return Math.min(chat.createdAt, ...chats.filter((c) => c.rootId === chat.rootId).map((c) => c.createdAt));
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function loadSpent(): number {
  try {
    const raw = localStorage.getItem(FLUID_KEY);
    if (!raw) return 0;
    const v = JSON.parse(raw) as { day: string; spent: number };
    return v.day === today() ? v.spent : 0;
  } catch {
    return 0;
  }
}

export function addSpent(usd: number): number {
  const next = loadSpent() + usd;
  try {
    localStorage.setItem(FLUID_KEY, JSON.stringify({ day: today(), spent: next }));
  } catch {
    // ignore
  }
  return next;
}

export function hoursToMidnight(): string {
  const now = new Date();
  const mid = new Date(now);
  mid.setHours(24, 0, 0, 0);
  const mins = Math.max(1, Math.round((mid.getTime() - now.getTime()) / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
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
