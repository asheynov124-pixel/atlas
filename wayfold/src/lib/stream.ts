"use client";

import type { AgentId, ModelKey, Pick, ThinkKey } from "./crew";
import type { Outgoing } from "./files";
import type { Source } from "./kept";
import { numberedPages } from "./pages";
import type { Did, Now } from "./work";
import { splitRemember, type You } from "./you";

// Sends a message to the crew and reads the reply as it is written.

export type StreamResult = { text: string; cost: number; note?: string; error?: string; thinking?: string; sources?: Source[]; remember?: string; did?: Did[]; took?: number; broke?: boolean }; // broke: it was stopped or cut off
export type Live = { text: string; thinking: string; status: string; agent?: AgentId; model?: ModelKey };
export type Ask = { agentId: Pick; model: ModelKey; messages: Outgoing[]; mode?: string; skillId?: string; thinking?: ThinkKey; you?: You };

/** A piece of what Claude wrote, kept exactly as it came. */
export type Block = { type: string; id?: string; name?: string; input?: unknown; text?: string };
type Untimed<T> = T extends unknown ? Omit<T, "at"> : never;
/** One line of a reply. The last one says how it ended. */
export type Line = {
  t?: string; // more of the answer
  th?: string; // more of the thinking
  st?: string; // what Claude has started on
  q?: string; // what it is searching for
  did?: Untimed<Did>; // something the server did
  agent?: AgentId; // who Auto picked
  model?: ModelKey;
  tool?: string; // Claude has started using a tool
  in?: string; // more of what it gives that tool
  redo?: boolean; // forget this turn so far: it is being asked for again
  turn?: { content: Block[]; lost?: boolean };
  long?: boolean;
  done?: boolean;
  error?: string;
  note?: string;
  sources?: Source[];
  cost?: number;
  spent?: number;
};

/** How one request ended, and what the message has cost by then. */
export type End = { cost: number } & (
  | { end: "done"; note?: string; sources?: Source[] }
  | { end: "turn"; content: Block[]; lost?: boolean } // Claude waits for its tools: see builder.ts
  | { end: "long" } // cut off in the middle of a tool, so nothing in it counts
  | { end: "stopped" }
  | { end: "failed"; why: string; dropped?: boolean } // dropped: the connection's doing, so it can be asked again
);

/** Sends one request and hands on each line as it comes. */
export async function post(body: object, hear: (line: Line) => void, signal: AbortSignal): Promise<End> {
  let cost = 0;
  let out: End | undefined;
  const failed = (why: string, dropped = false): End => (signal.aborted ? { end: "stopped", cost } : { end: "failed", why, dropped, cost });
  let res: Response;
  try {
    res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  } catch {
    return failed("Couldn’t reach Wayfold. Check your connection.", true);
  }
  if (res.status === 401) {
    window.location.href = "/login";
    return failed("Locked.");
  }
  if (!res.ok || !res.body) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return failed(data.error ?? `Request failed (${res.status}).`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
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
        const l = JSON.parse(line) as Line;
        cost = l.cost ?? l.spent ?? cost;
        if (l.turn) out = { end: "turn", ...l.turn, cost };
        else if (l.long) out = { end: "long", cost };
        else if (l.done) out = { end: "done", note: l.note, sources: l.sources, cost };
        else if (l.error) out = failed(l.error);
        else hear(l);
      }
    }
  } catch {
    return out ?? failed("The connection dropped.", true);
  }
  return out ?? failed("This reply was cut off before it finished.", true);
}

/** Follows a reply as its lines come in: its words, what was done for it, and what is happening now. */
export class Log {
  text = "";
  thinking = "";
  status = "";
  did: Did[] = [];
  private began = Date.now();
  private thinkingFrom = 0; // 0 when it isn't thinking
  private now: Now;
  private q = ""; // the last search
  private remember?: string; // asked for in words that are now a step

  constructor(auto: boolean, private onNow: (now: Now) => void = () => {}) {
    this.now = { k: auto ? "picking" : "thinking" };
    onNow(this.now);
  }

  hear(l: Line) {
    if (l.agent) this.show({ k: "thinking" });
    else if (l.t) {
      this.text += l.t;
      this.status = "";
      this.show({ k: "answering" });
    } else if (l.th) {
      this.think();
      this.thinking += l.th;
      this.status ||= "Thinking";
    } else if (l.q) {
      this.setOut();
      this.show({ k: "searching", q: (this.q = l.q) });
    } else if (l.did) {
      this.add(l.did);
      this.show({ k: "reading", q: this.q });
    } else if (l.st !== undefined) {
      this.status = l.st;
      if (l.st === "Thinking") {
        if (this.thinking) this.thinking = `${this.thinking.trimEnd()}\n\n`; // a new thought
        this.think();
      } else if (l.st === "Searching the web") {
        this.setOut();
        this.show({ k: "searching" });
      } else if (l.st === "Reading sources") this.show({ k: "reading", q: this.q });
      else if (!l.st) this.show({ k: "answering" });
    }
  }

  /** Puts something in the list of what was done, with how far in it finished. */
  add(step: Untimed<Did>) {
    this.did = [...this.did, { ...step, at: Date.now() - this.began } as Did];
  }

  /** Says what is happening now. Thinking that gives way to it goes in the list, if there was enough of it to mention. */
  show(now: Now) {
    if (now.k !== "thinking") this.rested();
    if (now.k === this.now.k && (now.k === "thinking" || now.k === "answering")) return;
    this.now = now;
    this.onNow(now);
  }

  /** The words so far were said between pieces of work, so they are a step and not the answer. */
  said() {
    this.rested();
    const { text, remember } = splitRemember(this.text);
    if (text.trim()) this.add({ k: "said", text: text.trim() });
    this.text = "";
    this.remember = remember ?? this.remember;
  }

  /** Off to search. A line written before the first search says what it is about to do. Anything later belongs to the answer. */
  private setOut() {
    const words = this.text.trim();
    if (!words) return;
    if (words.length <= 300 && !words.includes("\n") && !this.did.some((d) => d.k === "search")) this.said();
    else this.text = `${this.text.trimEnd()}\n\n`;
  }

  /** Remembers this moment, and gives back the way to return to it. */
  mark(): () => void {
    const { text, thinking, did, remember } = this;
    return () => {
      this.thinkingFrom = 0;
      Object.assign(this, { text, thinking, did, remember });
      this.show({ k: "thinking" });
    };
  }

  /**
   * The reply, once its last request has ended like this. What did arrive is kept: the reason it stopped goes under it, or
   * in its place when there is nothing to show. `made`: there is something to show besides words.
   */
  result(end: End, made = false): StreamResult & { did: Did[]; took: number } {
    this.rested();
    const { text, remember = this.remember } = splitRemember(this.text);
    const reply = { text, remember, cost: end.cost, thinking: this.thinking.trim() || undefined, did: this.did, took: Date.now() - this.began };
    if (end.end === "done") return { ...reply, note: end.note, sources: end.sources?.length ? end.sources : undefined };
    const pages = numberedPages(text, this.did);
    const cut = { ...reply, broke: true, ...(pages.length ? { sources: pages } : {}) };
    if (end.end === "stopped") return { ...cut, note: "Stopped." };
    const why = end.end === "failed" ? end.why : "That was too much to write in one go. Ask for a smaller first version.";
    return { ...cut, ...(this.text || made ? { note: why } : { error: why }) };
  }

  private think() {
    this.thinkingFrom ||= Date.now();
    this.show({ k: "thinking" });
  }

  private rested() {
    const ms = this.thinkingFrom && Date.now() - this.thinkingFrom;
    this.thinkingFrom = 0;
    if (ms >= 1000) this.add({ k: "thought", ms });
  }
}

export async function streamReply(args: Ask, onUpdate: (live: Live) => void, signal: AbortSignal, onNow?: (now: Now) => void): Promise<StreamResult> {
  const log = new Log(args.agentId === "auto", onNow);
  const end = await post(
    args,
    (l) => {
      log.hear(l);
      onUpdate({ text: splitRemember(log.text).text, thinking: log.thinking, status: log.status, ...(l.agent ? { agent: l.agent, model: l.model } : {}) });
    },
    signal,
  );
  return log.result(end);
}
