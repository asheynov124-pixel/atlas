"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { framePage, readSaved, type AppCode } from "@/lib/apps";
import { loadData, saveData } from "@/lib/files";
import { I, Icon } from "./Figures";

const MOST_SAVED = 1_000_000; // characters

type Place = "chat" | "side" | "full";
export type AppAct = "copy-app" | "save-app" | "fix-app";

/** An app that runs in the chat. The newest version starts by itself; older ones wait to be opened. */
export const AppCard = memo(function AppCard({ app, n, newest, store, busy, copied, act }: { app: AppCode; n: number; newest: boolean; store: string; busy: boolean; copied: boolean; act: (what: AppAct, extra?: string) => void }) {
  const [running, setRunning] = useState<boolean | null>(null); // null: nobody has said, so the newest runs
  const [place, setPlace] = useState<Place>("side"); // beside the chat where there's room, otherwise in it
  const [code, setCode] = useState(false);
  const [saved, setSaved] = useState<Record<string, string> | null>(null);
  const [problem, setProblem] = useState("");
  const [round, setRound] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const on = running ?? newest;

  useEffect(() => {
    if (!on) return;
    let here = true;
    setProblem("");
    void loadData(store).then((d) => here && setSaved(readSaved(d)));
    const hear = (e: MessageEvent<{ wayfold?: string; saved?: unknown; problem?: unknown }>) => {
      if (!frame.current || e.source !== frame.current.contentWindow || e.data?.wayfold !== "app") return;
      if (typeof e.data.problem === "string") setProblem(e.data.problem);
      if (e.data.saved) {
        const text = JSON.stringify(e.data.saved);
        if (text.length > MOST_SAVED) setProblem("The app tried to save more than Wayfold keeps for it.");
        else void saveData(store, text);
      }
    };
    window.addEventListener("message", hear);
    return () => {
      here = false;
      setSaved(null);
      window.removeEventListener("message", hear);
    };
  }, [on, store, round]);

  const page = useMemo(() => saved && framePage(app.code, saved), [app.code, saved]);

  // Full screen is a window of its own: Escape leaves it, and nothing behind it can be reached. The card can't
  // be moved into a real one, as moving a frame starts the app over.
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (place !== "full" || !card.current) return;
    const shut: Element[] = [];
    for (let el: Element = card.current; el.parentElement && el !== document.body; el = el.parentElement) {
      for (const x of el.parentElement.children) if (x !== el && !x.hasAttribute("inert") && !/^(SCRIPT|STYLE|LINK)$/.test(x.tagName)) shut.push(x);
    }
    shut.forEach((x) => x.setAttribute("inert", ""));
    const leave = (e: KeyboardEvent) => e.key === "Escape" && setPlace("side");
    window.addEventListener("keydown", leave);
    return () => {
      shut.forEach((x) => x.removeAttribute("inert"));
      window.removeEventListener("keydown", leave);
    };
  }, [place]);

  if (!on) {
    return (
      <div className="card app-past">
        <span className="row-text">
          <b>{app.title}</b>
          <small>Version {n}</small>
        </span>
        <button className="btn" onClick={() => setRunning(true)}>
          Run
        </button>
      </div>
    );
  }
  return (
    <div ref={card} className={`app-card at-${place}`} role={place === "full" ? "dialog" : undefined} aria-label={place === "full" ? app.title : undefined}>
      <header>
        <span className="row-text">
          <b>{app.title}</b>
          <small>Version {n}</small>
        </span>
        <button className="btn" onClick={() => setCode((v) => !v)} aria-pressed={code}>
          {code ? "App" : "Code"}
        </button>
        {place === "full" ? (
          <button className="btn go" onClick={() => setPlace("side")}>
            Done
          </button>
        ) : (
          <button className="ib" onClick={() => setPlace("full")} aria-label="Full screen">
            <Icon d={I.grow} />
          </button>
        )}
      </header>
      {/* The frame stays put while you look at the code, so the app doesn't start over. */}
      <div className="app-stage">
        {page && <iframe key={round} ref={frame} title={app.title} sandbox="allow-scripts allow-modals allow-forms" srcDoc={page} hidden={code} />}
        {code && (
          <pre tabIndex={0} aria-label="Code">
            <code>{app.code}</code>
          </pre>
        )}
      </div>
      {problem && (
        <div className="app-problem" role="status">
          <span>This app hit a problem: {problem}</span>
          <button className="btn" disabled={busy} onClick={() => act("fix-app", problem)}>
            Ask Chassis to fix it
          </button>
        </div>
      )}
      <footer>
        <button className="btn" onClick={() => act("copy-app")}>
          <Icon d={copied ? I.check : I.copy} size={16} />
          {copied ? "Copied" : "Copy code"}
        </button>
        <button className="btn" onClick={() => act("save-app")}>
          <Icon d={I.save} size={16} />
          Save
        </button>
        <button className="btn" onClick={() => setRound((r) => r + 1)}>
          <Icon d={I.retry} size={16} />
          Restart
        </button>
      </footer>
    </div>
  );
});

/** While the code is still arriving. */
export function AppComing({ app }: { app: AppCode }) {
  const lines = app.code.split("\n").length;
  return (
    <div className="card app-past">
      <span className="row-text">
        <b>{app.title === "Your app" ? "Writing your app" : app.title}</b>
        <small>{lines} lines so far. It starts when it&apos;s finished.</small>
      </span>
      <span className="caret" />
    </div>
  );
}
