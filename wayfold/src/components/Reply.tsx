"use client";

import { memo, useState } from "react";
import { AGENTS, MODELS, THINKING } from "@/lib/crew";
import type { Msg } from "@/lib/store";
import { Figure, I, Icon } from "./Figures";
import { Markdown, Sources } from "./Markdown";

export type ReplyAct = "copy" | "keep" | "portal" | "retry" | "remember" | "forget";

function lastLine(t: string): string {
  const lines = t.trim().split(/\n+/).filter((l) => l.trim());
  const l = (lines[lines.length - 1] ?? "").replace(/[*_#`>]/g, "").trim();
  return l.length > 140 ? "…" + l.slice(-140) : l;
}

type Props = { m: Msg; last: boolean; past?: boolean; busy: boolean; kept: boolean; copied: boolean; skillName?: string; act: (what: ReplyAct, id: string) => void };

/** One answer, or three takes, with what you can do next. */
export const Reply = memo(function Reply({ m, last, past, busy, kept, copied, skillName, act }: Props) {
  const [open, setOpen] = useState(false);
  const again = last && (
    <button className="btn" onClick={() => act("retry", m.id)} disabled={busy}>
      <Icon d={I.retry} size={17} />
      Retry
    </button>
  );
  const acts = past ? null : m.error ? (
    <div className="acts">{again}</div>
  ) : !m.streaming && (
    <div className={`acts${last ? "" : " past"}`}>
      {m.sources && m.sources.length > 0 && m.content && (
        <button className="btn" onClick={() => act("keep", m.id)}>
          <Icon d={I.kept} size={17} />
          {kept ? "Kept" : "Keep"}
        </button>
      )}
      <button className="btn" onClick={() => act("copy", m.id)}>
        <Icon d={copied ? I.check : I.copy} size={17} />
        {copied ? "Copied" : "Copy"}
      </button>
      {again}
      <button className={`btn${last ? " go" : ""}`} onClick={() => act("portal", m.id)} disabled={busy}>
        <Icon d={I.road} size={17} />
        Portal
      </button>
    </div>
  );

  if (m.council) {
    return (
      <article className="reply">
        <div className="who">
          <span className="trio">
            {m.council.map((p) => (
              <Figure key={p.agentId} who={p.agentId} size={34} thinking={!p.done} />
            ))}
          </span>
          <b>Three takes</b>
        </div>
        <div className="council">
          {m.council.map((p) => (
            <section key={p.agentId} className="card take">
              <div className="who">
                <Figure who={p.agentId} size={34} thinking={!p.done} />
                <b>{AGENTS[p.agentId].name}</b>
                <span>{AGENTS[p.agentId].role}</span>
              </div>
              {p.error ? (
                <div className="err">{p.error}</div>
              ) : (
                <div className="prose">
                  <Markdown text={p.content} />
                  {!p.done && <span className="caret" />}
                </div>
              )}
              {p.note && <div className="note">{p.note}</div>}
              {/* A finished answer always has a cost, even if it is 0. */}
              {!m.streaming && p.cost === undefined && <div className="note">Unfinished.</div>}
            </section>
          ))}
        </div>
        {acts}
      </article>
    );
  }

  const a = m.agentId ? AGENTS[m.agentId] : null;
  const extra = [m.picked && "Auto picked", a && m.model && m.model !== a.model && MODELS[m.model].label, skillName].filter(Boolean).join(", ");
  const showThinking = m.thinking && (!m.streaming || m.content);
  return (
    <article className="reply">
      <div className="who">
        <Figure who={m.agentId ?? "auto"} size={40} thinking={m.streaming} />
        <span>
          <b>{a?.name ?? "Auto"}</b> <span>{a?.role}</span>
          {extra && <small>{extra}</small>}
        </span>
      </div>
      {showThinking && (
        <button className="thought-tog" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <Icon d={I.brain} size={16} />
          {open ? "Hide thinking" : "Show thinking"}
          {m.think && m.think !== "auto" && <span>{THINKING[m.think].label}</span>}
        </button>
      )}
      {showThinking && open && (
        <div className="thought">
          <Markdown text={m.thinking!} />
        </div>
      )}
      {m.streaming && !m.content && (
        <div className="live" role="status">
          <b>
            {(m.status === "Searching the web" || m.status === "Reading sources") && <Icon d={I.globe} size={16} />}
            {m.status || "Thinking"}…
          </b>
          {m.thinking && <span>{lastLine(m.thinking)}</span>}
        </div>
      )}
      {m.error ? (
        <div className="err">{m.error}</div>
      ) : (
        (m.content || !m.streaming) && (
          <div className="prose">
            <Markdown text={m.content} />
            {m.streaming && <span className="caret" />}
          </div>
        )
      )}
      {m.streaming && m.content && m.status && <div className="live-inline">{m.status}…</div>}
      {m.sources && <Sources list={m.sources} />}
      {m.remember && !past && (
        <div className="card memo">
          <span>
            <small>Add this to your notes?</small>
            {m.remember}
          </span>
          <button className="btn go" onClick={() => act("remember", m.id)}>
            Add
          </button>
          <button className="btn" onClick={() => act("forget", m.id)}>
            No
          </button>
        </div>
      )}
      {m.note && <div className="note">{m.note}</div>}
      {m.partial && <div className="note">Unfinished. Either the app closed before this reply was done, or it&apos;s still being written in another window.</div>}
      {acts}
    </article>
  );
});
