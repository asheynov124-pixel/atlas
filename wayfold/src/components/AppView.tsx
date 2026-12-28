"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { frozeLast, isWeb, ownPage, readSaved, starting } from "@/lib/apps";
import { loadData, saveData } from "@/lib/files";
import type { AppFile } from "@/lib/work";

const MOST_SAVED = 1_000_000; // characters
export const TOO_MUCH = "It tried to save more than Wayfold keeps for one app";
const WIDTH = 390; // a phone, for the small one on the front page

/** The same files in the same chat give the same name, so a running app is known again wherever it shows. */
function nameOf(store: string, files: AppFile[]): string {
  let h = 5381;
  for (const { path, text } of files) for (const s of [path, text]) for (let i = 0; i < s.length; i++) h = (h * 33) ^ s.charCodeAt(i);
  return `${store}:${(h >>> 0).toString(36)}`;
}

/* ---------- carrying a running app across ---------- */

type Running = { frame: HTMLIFrameElement; clear: () => void; problem?: string }; // clear: takes back the note that it is starting

// Taking a frame out of the page ends the app in it. Where the browser can move one whole, an app that goes from under an
// answer to beside the chat waits here for the moment between the two. Elsewhere it starts again, with what it had saved.
const waiting = new Map<string, Running>();
const canMove = () => "moveBefore" in Element.prototype;

function end(r: Running) {
  r.clear();
  r.frame.remove();
}
function park(name: string, r: Running) {
  if (!canMove() || !r.frame.isConnected) return end(r);
  let lot = document.getElementById("wf-lot");
  if (!lot) {
    lot = document.createElement("div");
    lot.id = "wf-lot";
    lot.style.cssText = "position: fixed; width: 0; height: 0; overflow: hidden; visibility: hidden";
    document.body.append(lot);
  }
  lot.moveBefore(r.frame, null);
  waiting.set(name, r);
  setTimeout(() => waiting.get(name) === r && waiting.delete(name) && end(r), 100);
}
function take(name: string, into: HTMLElement): Running | undefined {
  const r = waiting.get(name);
  if (r) into.moveBefore(r.frame, null);
  waiting.delete(name);
  return r;
}

/**
 * An app running in its locked frame. It keeps running while it's hidden, resized or drawn again; only other files or
 * another `round` start it over. `compact` lays it out as a phone would and shrinks it to the width there is.
 */
export function AppView({ files, store, title, compact, hidden, round = 0, onProblem, onFix }: { files: AppFile[]; store: string; title: string; compact?: boolean; hidden?: boolean; round?: number; onProblem?: (problem: string) => void; onFix?: (problem: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const name = useMemo(() => nameOf(store, files), [store, files]);
  const web = isWeb(files);
  const froze = useMemo(() => web && frozeLast(name), [web, name]);
  const [anyway, setAnyway] = useState(""); // the one you said to run all the same
  const run = web && (!froze || anyway === name || round > 0);
  const now = useRef({ name, round, onProblem });
  now.current = { name, round, onProblem };

  useLayoutEffect(() => {
    const el = box.current;
    if (!run || !el) return;
    let here = true;
    let app = take(name, el);
    if (app?.problem) now.current.onProblem?.(app.problem);
    if (!app)
      void loadData(store)
        .catch(() => null)
        .then((d) => ownPage(files, readSaved(d)))
        .then((page) => {
          if (!here) return;
          const frame = document.createElement("iframe");
          frame.setAttribute("sandbox", "allow-scripts allow-modals allow-forms");
          frame.title = title;
          frame.srcdoc = page;
          app = { frame, clear: starting(name) };
          el.append(frame);
          if (anyway === name && document.activeElement === document.body) frame.focus(); // the button you pressed is gone
        });
    const tell = (problem: string) => {
      app!.problem = problem;
      now.current.onProblem?.(problem);
    };
    const hear = (e: MessageEvent<{ wayfold?: string; saved?: unknown; problem?: unknown }>) => {
      if (!app || e.source !== app.frame.contentWindow || e.data?.wayfold !== "app") return;
      if (typeof e.data.problem === "string") tell(e.data.problem);
      if (e.data.saved) {
        const text = JSON.stringify(e.data.saved);
        if (text.length > MOST_SAVED) tell(TOO_MUCH);
        else void saveData(store, text);
      }
    };
    window.addEventListener("message", hear);
    return () => {
      here = false;
      window.removeEventListener("message", hear);
      if (!app) return;
      // Still the same app: it's this place that is going, and there may be another for it.
      if (now.current.name === name && now.current.round === round) park(name, app);
      else end(app);
    };
  }, [run, name, round, store]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = box.current;
    if (!compact || !el) return;
    const fit = new ResizeObserver(() => el.style.setProperty("--z", String(Math.min(1, el.clientWidth / WIDTH) || 1)));
    fit.observe(el);
    return () => fit.disconnect();
  }, [compact]);

  return (
    <div className={`app-view${compact ? " small" : ""}${hidden ? " away" : ""}`}>
      <div className="app-frame" ref={box} />
      {!run && (
        <div className="app-say">
          {web ? (
            <>
              <p>This one stopped responding last time.</p>
              <div>
                <button className="btn go" onClick={() => setAnyway(name)}>
                  Run anyway
                </button>
                {onFix && (
                  <button className="btn" onClick={() => onFix("The app stopped responding as it started.")}>
                    Ask Chassis to fix it
                  </button>
                )}
              </div>
            </>
          ) : (
            <p>This isn’t something that runs here.{!compact && " Its files are under Code."}</p>
          )}
        </div>
      )}
    </div>
  );
}
