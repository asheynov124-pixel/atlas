"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { frozeLast, isWeb, ownPage, readSaved, starting, toStore } from "@/lib/apps";
import { loadData, onSaved, saveData, unsaved } from "@/lib/files";
import type { AppFile } from "@/lib/work";

const MOST_SAVED = 1_000_000; // characters
export const TOO_MUCH = "It tried to save more than Wayfold keeps for one app";
export const NO_ROOM = "There’s no room left on this device, so what you add here isn’t being saved.";
const WIDTH = 390; // a phone, for the small one on the front page

/** The same files in the same chat give the same name, so a running app is known again wherever it shows. */
function nameOf(store: string, files: AppFile[]): string {
  let h = 5381;
  for (const { path, text } of files) for (const s of [path, text]) for (let i = 0; i < s.length; i++) h = (h * 33) ^ s.charCodeAt(i);
  return `${store}:${(h >>> 0).toString(36)}`;
}

/* ---------- carrying a running app across ---------- */

// had: what it was started with, or what was last stored of it. clear: takes back the note that it is starting
// say: tells the place it is in now how it's going
type Running = { frame: HTMLIFrameElement; store: string; had: string; clear: () => void; say: () => void; problem?: string; full?: boolean; old?: boolean };

// Taking a frame out of the page ends the app in it. Where the browser can move one whole, an app that goes from under an
// answer to beside the chat waits here for the moment between the two. Elsewhere it starts again, with what it had saved.
const waiting = new Map<string, Running>();
const canMove = () => "moveBefore" in Element.prototype;

/** What is in `store` has changed. True when this app is still running with what was there before. */
export const outdated = (r: Pick<Running, "store" | "had" | "old">, store: string, data: string, by?: object) => r.store === store && r !== by && (r.old ||= r.had !== JSON.stringify(readSaved(data)));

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
    onSaved((...what) => waiting.forEach((r, name) => outdated(r, ...what) && waiting.delete(name) && end(r)));
  }
  const other = waiting.get(name); // the same app, from another place that went at the same moment
  if (other) end(other);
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
 * An app running in its locked frame. It keeps running while it's hidden, resized or drawn again; only other files,
 * another `round`, or newer data from another window or device start it over. `compact` lays it out as a phone would
 * and shrinks it to the width there is.
 */
export function AppView({ files, store, title, compact, hidden, round = 0, onProblem, onFix }: { files: AppFile[]; store: string; title: string; compact?: boolean; hidden?: boolean; round?: number; onProblem?: (problem: string) => void; onFix?: (problem: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const name = useMemo(() => nameOf(store, files), [store, files]);
  const web = isWeb(files);
  const froze = useMemo(() => web && frozeLast(name), [web, name]);
  const [anyway, setAnyway] = useState(""); // the one you said to run all the same
  const run = web && (!froze || anyway === name || round > 0);
  const [fresh, setFresh] = useState(0); // how often newer data started it over
  const [full, setFull] = useState(false);
  const now = useRef({ name, round, onProblem });
  now.current = { name, round, onProblem };

  useLayoutEffect(() => {
    const el = box.current;
    if (!run || !el) return;
    let here = true;
    let app = take(name, el);
    const say = () => {
      if (!here) return;
      setFull(!!app!.full);
      now.current.onProblem?.(app!.full ? NO_ROOM : (app!.problem ?? ""));
    };
    if (app) {
      app.say = say;
      say();
    } else
      void loadData(store)
        .catch(() => null)
        .then(async (d) => {
          const saved = readSaved(d);
          const page = await ownPage(files, saved);
          if (!here) return;
          const frame = document.createElement("iframe");
          frame.setAttribute("sandbox", "allow-scripts allow-modals allow-forms");
          frame.title = title;
          frame.srcdoc = page;
          const full = unsaved(store); // it starts with what there was no room for, so its next save is tried whatever it holds
          app = { frame, store, had: full ? "" : JSON.stringify(saved), clear: starting(name), say, full };
          el.append(frame);
          say();
          if (anyway === name && document.activeElement === document.body) frame.focus(); // the button you pressed is gone
        });
    const tell = (problem: string) => {
      app!.problem = problem;
      say();
    };
    const keep = async (r: Running, text: string) => {
      r.had = text;
      const ok = await saveData(store, text, undefined, r);
      if (!ok && r.had === text) r.had = ""; // the next one is tried whatever it holds
      const was = r.full;
      r.full = !ok;
      if (was || !ok) r.say(); // it may have moved since
    };
    const hear = (e: MessageEvent<{ wayfold?: string; saved?: unknown; touched?: unknown; problem?: unknown }>) => {
      if (!app || app.old || e.source !== app.frame.contentWindow || e.data?.wayfold !== "app") return;
      if (typeof e.data.problem === "string") tell(e.data.problem);
      const text = e.data.saved ? toStore(e.data, app.had) : undefined;
      if (text === undefined) return;
      if (text.length > MOST_SAVED) tell(TOO_MUCH);
      else void keep(app, text);
    };
    window.addEventListener("message", hear);
    let soon = 0;
    const again = () => setFresh((n) => n + 1);
    const quit = onSaved((...what) => {
      if (!app) return void (what[0] === store && again());
      if (!outdated(app, ...what)) return;
      clearTimeout(soon);
      soon = window.setTimeout(again, 300); // once, when someone is typing in the other window
    });
    return () => {
      here = false;
      window.removeEventListener("message", hear);
      quit();
      clearTimeout(soon);
      if (!app) return;
      // Still the same app: it's this place that is going, and there may be another for it.
      if (!app.old && now.current.name === name && now.current.round === round) park(name, app);
      else end(app);
    };
  }, [run, name, round, store, fresh]); // eslint-disable-line react-hooks/exhaustive-deps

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
      {full && !onProblem && (
        <p className="app-full" role="status">
          No room left on this device, so this isn’t being saved.
        </p>
      )}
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
