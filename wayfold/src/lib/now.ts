"use client";

import { useSyncExternalStore } from "react";
import type { Now } from "./work";

// What every reply is doing this moment. Kept apart from the chats: it changes many times a second and is never saved.

type Entry = { chatId: string; msgId: string; now: Now; since: number }; // since: when the reply began

let all: ReadonlyMap<string, Entry> = new Map(); // by chat: one reply at a time in each
const heard = new Set<() => void>();
let due = 0;
const tell = () => {
  if (due) return;
  // Once a frame is as often as anyone can see. A hidden page has no frames, so it waits a moment instead.
  const go = () => {
    due = 0;
    for (const f of heard) f();
  };
  due = document.visibilityState === "visible" ? requestAnimationFrame(go) : window.setTimeout(go, 250);
};

export function setNow(chatId: string, msgId: string, now: Now | null, since = Date.now()) {
  const next = new Map(all);
  const was = next.get(chatId);
  if (now) next.set(chatId, { chatId, msgId, now, since: was?.msgId === msgId ? was.since : since });
  else if (was?.msgId === msgId) next.delete(chatId);
  else return;
  all = next;
  tell();
}

const subscribe = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};
export const nowOf = (chatId?: string) => (chatId ? all.get(chatId) : undefined);
export const useNow = (chatId?: string) => useSyncExternalStore(subscribe, () => nowOf(chatId), () => undefined);
/** A few words about it, so a list only redraws when the words change. */
export const useNowSay = (chatId: string, say: (n: Now) => string) => useSyncExternalStore(subscribe, () => ((e) => (e ? say(e.now) : ""))(nowOf(chatId)), () => "");
