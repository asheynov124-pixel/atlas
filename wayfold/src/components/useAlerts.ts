"use client";

import { useEffect, useState } from "react";

// Alerts on this device. An iPhone or iPad allows them only for an app added to the Home Screen.

/** "home": add it to the Home Screen first. "blocked": turned off in the device's settings. "none": this browser can't. */
export type AlertState = "none" | "home" | "off" | "blocked" | "on";
export type Alerts = { state: AlertState; busy: boolean; on: () => Promise<string | undefined>; off: () => Promise<string | undefined> };

const SAVED = "wf_alerts"; // the address the server has for this device
const TRY = "Alerts couldn’t be turned on. Try again.";

async function tell(what: "on" | "off", sub: PushSubscription, hush?: boolean): Promise<string | undefined> {
  const res = await fetch("/api/alerts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ do: what, to: sub.toJSON(), hush }) });
  if (res.status === 401) window.location.href = "/login";
  return ((await res.json()) as { error?: string }).error;
}

async function signUp(): Promise<PushSubscription> {
  const [reg, res] = await Promise.all([navigator.serviceWorker.ready, fetch("/api/alerts", { cache: "no-store" })]);
  const { key, error } = (await res.json()) as { key?: string; error?: string };
  if (!key) throw new Error(error ?? TRY);
  return (await reg.pushManager.getSubscription()) ?? reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

export function useAlerts(): Alerts {
  const [state, setState] = useState<AlertState>("none");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (!("serviceWorker" in navigator)) return;
    if (!["PushManager", "Notification"].every((x) => x in window)) return void (ios && !window.matchMedia("(display-mode: standalone)").matches && setState("home"));
    const go = (e: MessageEvent) => typeof e.data?.go === "string" && e.data.go.startsWith("#/") && (window.location.hash = e.data.go);
    navigator.serviceWorker.addEventListener("message", go);
    void (async () => {
      try {
        const reg = await navigator.serviceWorker.register("/sw.js");
        if (Notification.permission === "denied") return setState("blocked");
        const saved = localStorage.getItem(SAVED);
        let sub = await reg.pushManager.getSubscription();
        // Phones change or lose the address now and then. If you had alerts on, put that right.
        if (saved && Notification.permission === "granted" && sub?.endpoint !== saved) {
          sub = await signUp();
          if (!(await tell("on", sub, true))) localStorage.setItem(SAVED, sub.endpoint);
        }
        setState(sub && saved ? "on" : "off");
      } catch {
        setState("off");
      }
    })();
    return () => navigator.serviceWorker.removeEventListener("message", go);
  }, []);

  async function run(fn: () => Promise<string | undefined>) {
    setBusy(true);
    try {
      return await fn();
    } catch (e) {
      return e instanceof Error && /^[A-Z][^:]+[.]$/.test(e.message) ? e.message : TRY;
    } finally {
      setBusy(false);
    }
  }

  return {
    state,
    busy,
    on: () =>
      run(async () => {
        // First of all, or an iPhone no longer counts this as your tap.
        const may = await Notification.requestPermission();
        if (may !== "granted") return setState(may === "denied" ? "blocked" : "off"), undefined;
        const sub = await signUp();
        const wrong = await tell("on", sub);
        if (wrong && !wrong.startsWith("Alerts are set up")) return wrong;
        localStorage.setItem(SAVED, sub.endpoint);
        setState("on");
        return wrong;
      }),
    off: () =>
      run(async () => {
        const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
        localStorage.removeItem(SAVED);
        if (sub) {
          await tell("off", sub).catch(() => {}); // the push service says so too, the next time
          await sub.unsubscribe();
        }
        setState("off");
        return undefined;
      }),
  };
}
