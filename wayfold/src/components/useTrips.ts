"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Chat, Msg } from "@/lib/store";
import { away, follow, launchOf, resultOf, spentOf, tokenOf, type Launch, type Order, type Trip, type TripEvent } from "@/lib/trips";
import * as vault from "@/lib/vault";

// Keeps an eye on trips while the app is open: reads what has happened, saves each finished stop
// into its chat, and tells the server when it can let go of the work.

const LOOK_MS = 2_500;
const SLOW_EVERY = 8; // a paused trip only moves when you act, here or on another device
const PAID_KEY = "wf_trips_v1";

type Bill = Record<string, { from: number; charged: number }>;
let bills: Bill | null = null;
function readBills(): Bill {
  try {
    return (JSON.parse(localStorage.getItem(PAID_KEY) ?? "null") as Bill | null) ?? bills ?? {};
  } catch {
    return bills ?? {};
  }
}
function writeBills(b: Bill) {
  bills = b;
  try {
    localStorage.setItem(PAID_KEY, JSON.stringify(b));
  } catch {
    // it lasts until the app closes
  }
}

const setChats = vault.chats.set;
function patchTrip(chatId: string, msgId: string, fn: (m: Msg) => Msg) {
  setChats((list) => list.map((c) => (c.id === chatId ? { ...c, updatedAt: Date.now(), messages: c.messages.map((m) => (m.id === msgId ? fn(m) : m)) } : c)));
}
const find = (msgId: string) => {
  for (const chat of vault.chats.getList()) {
    const m = chat.messages.find((x) => x.id === msgId);
    if (m?.trip) return { chat, m, trip: m.trip };
  }
  return null;
};
const same = (a: Trip | undefined, b: Trip) => a?.id === b.id && a.leg === b.leg;

async function ask<T>(path: string, body?: unknown): Promise<T & { error?: string; gone?: boolean }> {
  const res = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  if (res.status === 401) window.location.href = "/login";
  return (await res.json()) as T & { error?: string; gone?: boolean };
}

export type Trips = {
  live: Record<string, Trip>; // further along than what's saved
  trouble: Record<string, string>;
  start: (msgId: string, anew?: boolean) => void;
  tell: (msgId: string, order: Order) => void;
  end: (chat: Chat) => void; // its chat was deleted
};

const lost = (t?: Trip) => `Wayfold can’t be reached right now. ${t?.state === "paused" ? "What they’ve done is safe." : "The trip carries on without it."}`;
export const GONE = "gone";

export function useTrips({ chats, ready, you, charge, onBack }: { chats: Chat[]; ready: boolean; you: Launch["you"]; charge: (usd: number) => void; onBack: (name: string, chatId: string) => void }): Trips {
  const [live, setLive] = useState<Record<string, Trip>>({});
  const [trouble, setTrouble] = useState<Record<string, string>>({});
  const now = useRef({ live, you, charge, onBack });
  now.current = { live: now.current.live, you, charge, onBack };
  const looking = useRef(new Set<string>());

  const showLive = useCallback((msgId: string, t: Trip | null) => {
    const { [msgId]: _old, ...rest } = now.current.live;
    now.current.live = t ? { ...rest, [msgId]: t } : rest;
    setLive(now.current.live);
  }, []);
  const say = useCallback((msgId: string, text?: string) => setTrouble((was) => (was[msgId] === text ? was : Object.fromEntries(Object.entries({ ...was, [msgId]: text ?? "" }).filter((e) => e[1])))), []);

  /** What this trip has cost since it last set off counts toward today, on the device that sent it. */
  const settleUp = useCallback((t: Trip) => {
    const all = readBills();
    const key = tokenOf(t.id, t.leg);
    const b = all[key];
    if (!b) return;
    const due = spentOf(t) - b.from - b.charged;
    if (due > 0) now.current.charge(due);
    if (t.state === "done" || t.state === "stopped") delete all[key];
    else all[key] = { ...b, charged: b.charged + Math.max(0, due) };
    writeBills(all);
  }, []);

  const look = useCallback(
    async (msgId: string) => {
      const at = find(msgId);
      if (!at || looking.current.has(msgId)) return;
      looking.current.add(msgId);
      const { chat, trip } = at;
      const save = (t: Trip, more: Partial<Msg> = {}) => patchTrip(chat.id, msgId, (m) => (same(m.trip, t) ? { ...m, ...more, trip: t } : m));
      try {
        if (trip.held) {
          // Saved here for certain first, and only then let go of there.
          await vault.flush();
          if (vault.getStatus() === "off" || vault.getStatus() === "full") return;
          const r = await ask(`/api/trips/${trip.run ?? "none"}`, { id: trip.id, leg: trip.leg, do: "got" });
          if (!r.error) save({ ...trip, held: undefined });
          return;
        }
        if (!trip.run) {
          const r = await ask<{ run?: string }>("/api/trips", launchOf(trip, now.current.you));
          if (r.run) save({ ...trip, run: r.run });
          else save({ ...trip, state: trip.stops.some((s) => s.state) ? "stopped" : "plan", said: r.error ?? "The trip couldn’t set off. Try again in a moment." });
          say(msgId);
          return;
        }
        const seen = now.current.live[msgId];
        const from = same(seen, trip) && seen.read >= trip.read ? seen : trip;
        const r = await ask<{ events?: TripEvent[] }>(`/api/trips/${trip.run}?from=${from.read}`);
        if (r.gone) return say(msgId, GONE);
        if (!r.events) return say(msgId, r.error ?? lost(trip));
        say(msgId);
        if (!r.events.length) return;
        const got = follow(from, r.events);
        settleUp(got.live);
        const over = got.live.state === "done" || got.live.state === "stopped";
        if (got.saved) {
          const { text, sources } = got.live.state === "done" ? resultOf(got.live) : { text: "", sources: undefined };
          save(got.saved, over ? { content: text, sources, cost: spentOf(got.live), at: Date.now() } : {});
        }
        showLive(msgId, over ? null : got.live);
        if (got.live.state === "done") now.current.onBack(got.live.name, chat.id);
      } catch {
        say(msgId, lost(trip));
      } finally {
        looking.current.delete(msgId);
      }
    },
    [say, settleUp, showLive],
  );

  const out = chats.flatMap((c) => c.messages.filter((m) => m.trip && (m.trip.held || (away(m.trip) && !m.old))).map((m) => m.id)).join(" ");
  useEffect(() => {
    if (!ready || !out) return;
    let n = 0;
    const round = () => {
      if (document.visibilityState !== "visible") return;
      const slow = n++ % SLOW_EVERY !== 0;
      for (const id of out.split(" ")) {
        const t = now.current.live[id] ?? find(id)?.trip;
        if (!(slow && t?.state === "paused")) void look(id);
      }
    };
    const back = () => {
      n = 0;
      round();
    };
    round();
    const timer = setInterval(round, LOOK_MS);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("pageshow", back);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("pageshow", back);
    };
  }, [out, ready, look]);

  const start = useCallback(
    (msgId: string, anew?: boolean) => {
      const at = find(msgId);
      if (!at) return;
      const t = at.trip;
      const next: Trip = {
        ...t,
        state: "going",
        leg: anew ? t.leg + 1 : t.leg,
        run: undefined,
        held: undefined,
        why: undefined,
        said: undefined,
        read: 0,
        from: spentOf(t),
        paid: spentOf(t),
        now: 0,
        at: Date.now(),
        stops: t.stops.map((s) => (s.state === "done" ? s : { ...s, state: undefined, status: undefined, text: undefined, sources: undefined })),
      };
      writeBills({ ...readBills(), [tokenOf(next.id, next.leg)]: { from: next.paid, charged: 0 } });
      showLive(msgId, null);
      say(msgId);
      patchTrip(at.chat.id, msgId, (m) => ({ ...m, trip: next }));
      void look(msgId);
    },
    [look, say, showLive],
  );

  const tell = useCallback(
    (msgId: string, order: Order) => {
      const at = find(msgId);
      if (!at) return;
      ask(`/api/trips/${at.trip.run ?? "none"}`, { id: at.trip.id, leg: at.trip.leg, ...order })
        .then((r) => {
          if (r.gone) say(msgId, GONE);
          else if (r.error) say(msgId, r.error);
          else for (const ms of [600, 3_000]) setTimeout(() => void look(msgId), ms); // it can take the server a moment to act on it
        })
        .catch(() => say(msgId, "That didn’t get through. Check your connection and try again."));
    },
    [look, say],
  );

  const end = useCallback((chat: Chat) => {
    for (const { trip } of chat.messages) if (trip && (away(trip) || trip.held)) ask(`/api/trips/${trip.run ?? "none"}`, { id: trip.id, leg: trip.leg, do: "drop" }).catch(() => {});
  }, []);

  return { live, trouble, start, tell, end };
}
