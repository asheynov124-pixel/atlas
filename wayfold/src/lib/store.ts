"use client";

import type { AgentId, ModelKey, ThinkKey } from "./crew";
import type { FileRef } from "./files";
import type { Trip } from "./trips";
import { noMarks, type Build, type Did } from "./work";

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
  verdict?: Omit<CouncilPart, "agentId">; // one call, made from the three takes
  skillId?: string;
  thinking?: string; // summary of Claude's reasoning
  think?: ThinkKey; // depth or mode used
  status?: string; // live: Thinking, Searching the web…
  sources?: { url: string; title: string; quote?: string }[]; // quote: the words on the page an answer rests on
  did?: Did[]; // what was done for it, in order
  took?: number; // how long it took, in milliseconds
  build?: Build; // the app or files it made
  view?: { n: number; newest?: string }; // the older version it was asked to change: Retry starts from the same one
  picked?: boolean; // Auto chose this crew member
  at?: number; // when the reply finished
  files?: FileRef[]; // what you attached
  marks?: [number, number][]; // the words that decided who answered, as places in the text
  trip?: Trip; // a bigger job the crew does in stops. No stops yet: still being planned.
  remember?: string; // something the crew offers to add to your notes
  old?: boolean; // replaced by an edit or a retry. Kept, so you can go back to it.
  oldAt?: number; // when that last changed. Messages replaced together share it.
  oldAfter?: string; // the message they followed, or "" at the start of the chat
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
  setAt?: number; // when the title or a setting last changed: the latest change wins between devices
  messages: Msg[];
};


export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

/** When a conversation began. A fork has its own date, so look across its whole family. */
export function startedAt(chat: Chat, chats: Chat[]): number {
  return Math.min(chat.createdAt, ...chats.filter((c) => c.rootId === chat.rootId).map((c) => c.createdAt));
}

type ApiMsg = { role: "user" | "assistant"; content: string; files?: FileRef[] };

/** The messages in use now, without the versions they replaced. */
export const current = (messages: Msg[]) => messages.filter((m) => !m.old);

/** Set aside the messages in use after message `after` ("" means all). They stay in the chat as an earlier version. */
function setAside(messages: Msg[], after: string, now: number): Msg[] {
  const from = after ? messages.findIndex((m) => m.id === after) + 1 : 0;
  return messages.map((m, i) => (i < from || m.old ? m : { ...m, old: true, oldAt: now, oldAfter: after }));
}

/** Set aside message `id` and everything after it. */
export function replaceFrom(messages: Msg[], id: string, now = Date.now()): Msg[] {
  const live = current(messages);
  const at = live.findIndex((m) => m.id === id);
  return at < 0 ? messages : setAside(messages, live[at - 1]?.id ?? "", now);
}

/** Go back to the version set aside at `oldAt`, and set aside the one that took its place. */
export function bringBack(messages: Msg[], oldAt: number, now = Date.now()): Msg[] {
  const back = messages.filter((m) => m.old && m.oldAt === oldAt);
  if (!back.length) return messages;
  const ids = new Set(back.map((m) => m.id));
  return setAside(messages, back[0].oldAfter ?? "", now).map((m) => (ids.has(m.id) ? { ...m, old: false, oldAt: now } : m));
}

/** The earlier versions that split off right after a message, oldest first. */
export function versionsAfter(messages: Msg[], after: string): Msg[][] {
  const by = new Map<number, Msg[]>();
  for (const m of messages) if (m.old && (m.oldAfter ?? "") === after) by.set(m.oldAt ?? 0, [...(by.get(m.oldAt ?? 0) ?? []), m]);
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([, list]) => list);
}

/** Turn a chat into the alternating user/assistant list the API expects. */
export function toApiMessages(messages: Msg[], names: Record<string, string>): ApiMsg[] {
  const out: ApiMsg[] = [];
  for (const m of current(messages)) {
    let content = m.content;
    if (m.council) {
      content = m.council
        .filter((p) => p.content.trim())
        .map((p) => `**${names[p.agentId] ?? p.agentId}:** ${p.content}`)
        .concat(m.verdict?.content ? `**Verdict:** ${m.verdict.content}` : [])
        .join("\n\n");
    }
    const steps = m.trip?.state === "plan" && !content.trim() ? m.trip.stops : [];
    if (steps.length) content = `The plan, not started yet:\n${steps.map((s, i) => `${i + 1}. ${names[s.who] ?? s.who}: ${s.task}`).join("\n")}`;
    if (m.role === "assistant") content = noMarks(content); // or Claude starts writing them itself
    if ((!content.trim() && !m.files?.length) || m.error) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) {
      last.content = [last.content, content].filter(Boolean).join("\n\n");
      if (m.files) last.files = [...(last.files ?? []), ...m.files];
    } else out.push({ role: m.role, content, ...(m.files ? { files: m.files } : {}) });
  }
  return out;
}
