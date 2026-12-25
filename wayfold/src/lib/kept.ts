"use client";

import type { Verdict } from "./verdict";
import { uid } from "./store";

// Kept questions: a Research answer saved on this device, plus what later checks found.

export type Source = { url: string; title: string };
export type KeptUpdate = { id: string; at: number; verdict: "changed" | "minor"; body: string; sources: Source[]; cited: boolean };
export type Kept = {
  id: string;
  msgId: string; // the answer it was kept from
  chatId: string;
  question: string;
  earlier?: string[]; // what was asked before it in the same chat, so a follow-up still makes sense
  answer: string;
  sources: Source[];
  answeredAt: number; // checks look for news after this date until the first check
  keptAt: number;
  checkedAt?: number;
  updates: KeptUpdate[]; // newest first
};

export type CheckResult =
  | { ok: true; verdict: Verdict; body: string; sources: Source[]; cited: boolean; cost: number }
  | { ok: false; error?: string; cost: number };

const KEPT_KEY = "wf_kept_v1";

export function loadKept(): Kept[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEPT_KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? (list as Kept[]) : [];
  } catch {
    return [];
  }
}

/** False when the device's storage is full, so the app can say so instead of losing it quietly. */
export function saveKept(list: Kept[]): boolean {
  try {
    localStorage.setItem(KEPT_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** Newest finding first, then the most recently kept. */
export function sortKept(list: Kept[]): Kept[] {
  const at = (k: Kept) => k.updates.find((u) => u.verdict === "changed")?.at ?? k.keptAt;
  return [...list].sort((a, b) => at(b) - at(a));
}

/** Record what a check found. The check date moves on only when the check worked. */
export function applyCheck(k: Kept, r: Extract<CheckResult, { ok: true }>, startedAt: number): Kept {
  if (r.verdict === "none") return { ...k, checkedAt: startedAt };
  const update: KeptUpdate = { id: uid(), at: startedAt, verdict: r.verdict, body: r.body, sources: r.sources, cited: r.cited };
  return { ...k, checkedAt: startedAt, updates: [update, ...k.updates] };
}

export async function runCheck(k: Kept, onStatus: (s: string) => void, signal: AbortSignal): Promise<CheckResult> {
  let spent = 0; // what it has cost so far
  const dropped = (): CheckResult => ({ ok: false, error: "The connection dropped before the check finished. Try again.", cost: spent });
  try {
    const res = await fetch("/api/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: k.question,
        earlier: k.earlier ?? [],
        answer: k.answer,
        updates: [...k.updates].reverse().map((u) => `${new Date(u.at).toDateString()}: ${u.body}`),
        since: k.checkedAt ?? k.answeredAt,
      }),
      signal,
    });
    if (res.status === 401) {
      window.location.href = "/login";
      return { ok: false, error: "Locked.", cost: 0 };
    }
    if (!res.ok || !res.body) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      return { ok: false, error: data.error ?? `Request failed (${res.status}).`, cost: 0 };
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let out: CheckResult | null = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const ev = JSON.parse(line) as { st?: string; done?: boolean; verdict?: Verdict; body?: string; sources?: Source[]; cited?: boolean; error?: string; cost?: number; spent?: number };
        spent = ev.cost ?? ev.spent ?? spent;
        if (ev.st) onStatus(ev.st);
        else if (ev.error) out = { ok: false, error: ev.error, cost: spent };
        else if (ev.done && ev.verdict) out = { ok: true, verdict: ev.verdict, body: ev.body ?? "", sources: ev.sources ?? [], cited: !!ev.cited, cost: spent };
      }
    }
    return out ?? dropped();
  } catch {
    return signal.aborted ? { ok: false, cost: spent } : dropped();
  }
}
