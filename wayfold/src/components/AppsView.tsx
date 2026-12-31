"use client";

import { useState } from "react";
import { colorOf, fileOf, plainly, savedKey, type Made } from "@/lib/apps";
import { ago } from "@/lib/front";
import { AppView, NO_ROOM, TOO_MUCH } from "./AppView";
import { I, Icon } from "./Figures";

const first = (title: string) => /[\p{L}\p{N}]/u.exec(title)?.[0].toUpperCase() ?? "A";

/** Every app you've built, each a press away. */
export function AppsView({ apps, onOpen, onBuild }: { apps: Made[]; onOpen: (chatId: string) => void; onBuild: () => void }) {
  if (!apps.length)
    return (
      <div className="kept-none">
        <Icon d={I.apps} size={26} />
        <h2>No apps yet</h2>
        <p>Describe an app and Wayfold builds it, tries it and fixes it. Each one you make is kept here, ready to open.</p>
        <button className="btn go" onClick={onBuild}>
          Build one
        </button>
      </div>
    );
  return (
    <div className="shelf">
      {apps.map((a) => (
        <button key={a.chatId} className="shelf-app" onClick={() => onOpen(a.chatId)}>
          <span className="shelf-icon c-chassis" style={{ background: colorOf(a.files) }} aria-hidden="true">
            {first(a.title)}
          </span>
          <span className="row-text">
            <b>{a.title}</b>
            <small>
              {a.rough && "Unfinished. "}Changed {ago(a.at)}
            </small>
          </span>
        </button>
      ))}
    </div>
  );
}

/** One of them, by itself, with the whole screen it is on. */
export function OneApp({ app, onBack, onChange, onSave, children }: { app: Made; onBack: () => void; onChange: () => void; onSave: (file: File) => void; children?: React.ReactNode }) {
  const [round, setRound] = useState(0);
  const [problem, setProblem] = useState("");
  return (
    <>
      <header className="bar">
        <button className="ib" aria-label="Back to your apps" onClick={onBack}>
          <Icon d={I.back} />
        </button>
        <h1>{app.title}</h1>
        <button className="btn bare" aria-label="Restart" title="Restart" onClick={() => (setProblem(""), setRound(round + 1))}>
          <Icon d={I.retry} size={18} />
          <span className="roomy">Restart</span>
        </button>
        <button className="btn bare" aria-label="Save" title="Save it as one file that opens in any browser" onClick={() => onSave(fileOf(app.title, app.files))}>
          <Icon d={I.save} size={18} />
          <span className="roomy">Save</span>
        </button>
        <button className="btn" onClick={onChange}>
          Change it
        </button>
        {children}
      </header>
      <AppView files={app.files} store={savedKey(app.rootId)} title={app.title} round={round} onProblem={setProblem} />
      {problem && (
        <div className="bench-problem" role="status">
          <Icon d={I.warn} />
          <p>{problem === NO_ROOM ? NO_ROOM : <><b>Something went wrong.</b> {problem === TOO_MUCH ? TOO_MUCH : plainly(problem)}. Press Change it to have it fixed.</>}</p>
        </div>
      )}
    </>
  );
}
