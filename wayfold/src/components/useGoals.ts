"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { checking, type Goal, type Order, type Way } from "@/lib/goals";
import { uid } from "@/lib/store";

// The goals the server is working on, as this window last heard, and the one you're about to hand over.

const SOON = 4_000; // while a check runs
const LATER = 5 * 60_000;

/** What you're handing over: its plan, once there is one. */
export type Draft = { id: string; goal: string; way?: Way; error?: string };
export type Goals = {
  list: Goal[];
  ready: boolean; // heard from the server at least once
  trouble?: string;
  draft: Draft | null;
  plan: (goal: string, notes: string) => void;
  drop: () => void; // the plan, before it starts
  start: (cap: number, way: Way, said: string) => Promise<boolean>;
  tell: (id: string, order: Order | { do: "remove" }) => Promise<boolean>;
};

const CLOSED = "Wayfold can’t be reached right now. Your goals carry on without it.";

export function useGoals(charge: (usd: number) => void): Goals {
  const [list, setList] = useState<Goal[]>([]);
  const [ready, setReady] = useState(false);
  const [trouble, setTrouble] = useState<string>();
  const [draft, setDraft] = useState<Draft | null>(null);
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
    setDraft({ id, goal });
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

  async function start(cap: number, way: Way, said: string) {
    if (!draft) return false;
    const error = await ask({ do: "start", id: draft.id, goal: draft.goal, way, cap, said, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
    if (error) setDraft((d) => d && { ...d, error });
    else setDraft(null);
    return !error;
  }

  async function tell(id: string, order: Order | { do: "remove" }) {
    const error = await ask({ ...order, id });
    setTrouble(error);
    return !error;
  }

  return { list, ready, trouble, draft, plan, start, tell, drop: () => (planning.current?.abort(), setDraft(null)) };
}
