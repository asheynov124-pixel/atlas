"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_CAP, checking, type Goal, type Order, type Way } from "@/lib/goals";
import { uid } from "@/lib/store";

// The goals the server is working on, as this window last heard, and the one you're about to hand over.

const SOON = 4_000; // while a check runs
const LATER = 5 * 60_000;

/** What you're handing over: its plan, once there is one. */
export type Draft = { id: string; goal: string; way?: Way; error?: string; cap: number; said: string };
export type Goals = {
  list: Goal[];
  ready: boolean; // heard from the server at least once
  trouble?: string;
  draft: Draft | null;
  plan: (goal: string, notes: string) => void;
  adjust: (change: Partial<Draft>) => void;
  drop: () => void; // the plan, before it starts. Your words go back in the box.
  start: () => Promise<void>;
  tell: (id: string, order: Order | { do: "remove" }) => Promise<string | undefined>; // what went wrong
  words: Record<string, string>; // typed and not sent yet, by goal; "" is a new one
  type: (where: string, text: string) => void;
};

const CLOSED = "Wayfold can’t be reached right now. Your goals carry on without it.";

export function useGoals(charge: (usd: number) => void): Goals {
  const [list, setList] = useState<Goal[]>([]);
  const [ready, setReady] = useState(false);
  const [trouble, setTrouble] = useState<string>();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [words, setWords] = useState<Record<string, string>>({});
  const planning = useRef<AbortController>(null);
  const turn = useRef(0); // answers can come back out of order
  const heard = useRef(0);

  const ask = useCallback(async (body?: object): Promise<string | undefined> => {
    const mine = ++turn.current;
    try {
      const res = await fetch("/api/goals", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
      if (res.status === 401) window.location.href = "/login";
      const r = (await res.json()) as { goals?: Goal[]; error?: string };
      if (r.goals && mine > heard.current) {
        heard.current = mine;
        setList(r.goals);
        setReady(true);
      }
      return r.error;
    } catch {
      return CLOSED;
    }
  }, []);

  const busy = list.some((g) => checking(g));
  useEffect(() => {
    let last = 0;
    const look = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 1_500) return;
      last = Date.now();
      void ask().then(setTrouble);
    };
    look();
    const timer = setInterval(look, busy ? SOON : LATER);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, [ask, busy]);

  function plan(goal: string, notes: string) {
    planning.current?.abort();
    const ctl = (planning.current = new AbortController());
    const id = uid();
    setDraft({ id, goal, cap: DEFAULT_CAP, said: "" });
    void (async () => {
      let r: { way?: Way; error?: string; cost?: number };
      try {
        const res = await fetch("/api/goals/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ goal, notes }), signal: ctl.signal });
        if (res.status === 401) window.location.href = "/login";
        r = (await res.json()) as typeof r;
      } catch {
        r = { error: "Couldn’t reach Wayfold. Check your connection." };
      }
      if (r.cost) charge(r.cost);
      if (ctl.signal.aborted) return;
      setDraft((d) => (d?.id === id ? { ...d, way: r.way, error: r.way ? undefined : (r.error ?? "The plan didn’t come through. Try again.") } : d));
    })();
  }

  const type = (where: string, text: string) => setWords((w) => ({ ...w, [where]: text }));

  async function start() {
    if (!draft?.way) return;
    const { id, goal, way, cap } = draft;
    const said = way.ask && draft.said.trim() ? `${way.ask} ${draft.said.trim()}` : "";
    const error = await ask({ do: "start", id, goal, way, cap, said, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
    setDraft((d) => (d?.id !== id ? d : error ? { ...d, error } : null));
  }

  function drop() {
    planning.current?.abort();
    if (draft && !words[""]?.trim()) type("", draft.goal);
    setDraft(null);
  }

  return { list, ready, trouble, draft, plan, adjust: (change) => setDraft((d) => d && { ...d, ...change }), start, drop, tell: (id, order) => ask({ ...order, id }), words, type };
}
