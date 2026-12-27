"use client";

import { memo, useMemo, useState, type ReactNode } from "react";
import { AGENTS, MODELS, THINKING } from "@/lib/crew";
import type { Msg } from "@/lib/store";
import type { Trip } from "@/lib/trips";
import { findApp } from "@/lib/apps";
import { plain } from "@/lib/lists";
import { AppCard, AppComing, type AppAct } from "./AppCard";
import { Figure, Glyph, I, Icon } from "./Figures";
import { Markdown, Sources } from "./Markdown";
import { TripCard, type TripActs } from "./TripCard";

export type ReplyAct = "copy" | "keep" | "portal" | "retry" | "remember" | "forget" | AppAct;

function lastLine(t: string): string {
  const lines = t.trim().split(/\n+/).filter((l) => l.trim());
  const l = (lines[lines.length - 1] ?? "").replace(/[*_#`>]/g, "").trim();
  return l.length > 140 ? "…" + l.slice(-140) : l;
}

type Props = { m: Msg; app?: { n: number; newest: boolean; store: string }; last: boolean; past?: boolean; busy: boolean; kept: boolean; copied: boolean; skillName?: string; act: (what: ReplyAct, id: string, extra?: string) => void; trips?: TripActs; live?: Trip; trouble?: string; since?: ReactNode; bar?: boolean };

/** The words of an answer, with any app in it running. */
function Body({ m, app, busy, copied, act }: Pick<Props, "m" | "app" | "busy" | "copied" | "act">) {
  const found = useMemo(() => findApp(m.content), [m.content]);
  const text = (t: string, more = false) =>
    (t || more) && (
      <div className="prose">
        <Markdown text={t} />
        {more && <span className="caret" />}
      </div>
    );
  if (!found || (!found.done && !m.streaming) || (found.done && !m.streaming && !app)) return text(m.content, m.streaming);
  return (
    <>
      {text(found.before)}
      {m.streaming || !app ? <AppComing app={found} /> : <AppCard app={found} {...app} busy={busy} copied={copied} act={(what, extra) => act(what, m.id, extra)} />}
      {text(found.after)}
    </>
  );
}

const TRIP_SAYS: Record<Trip["state"], string> = { plan: "Here's the route", going: "The crew is on its way", paused: "The crew is waiting for you", done: "The crew is back", stopped: "The crew turned back" };

/** One answer, or three takes, with what you can do next. */
export const Reply = memo(function Reply({ m, app, last, past, busy, kept, copied, skillName, act, trips, live, trouble, since, bar }: Props) {
  const [open, setOpen] = useState(false);
  const again = last && !m.trip?.stops.length && (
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
      {last ? (
        <button className="corner" onClick={() => act("portal", m.id)} disabled={busy}>
          <b>Portal</b>
          <span>Ask someone else, get three takes, or copy this chat</span>
        </button>
      ) : (
        <button className="btn" onClick={() => act("portal", m.id)} disabled={busy}>
          <Icon d={I.road} size={17} />
          Portal
        </button>
      )}
    </div>
  );

  if (m.trip?.stops.length) {
    const t = live && live.id === m.trip.id && live.leg === m.trip.leg && live.read > m.trip.read ? live : m.trip;
    return (
      <article className="reply tripping" aria-label={TRIP_SAYS[t.state]}>
        <div className="who">
          <span className="trio">
            {[...new Set(t.stops.map((s) => s.who))].slice(0, 4).map((who) => (
              <Figure key={who} who={who} size={34} />
            ))}
          </span>
          <span className="who-name">
            <h3>{TRIP_SAYS[t.state]}</h3>
          </span>
        </div>
        {t.state === "done" &&
          (m.content ? (
            <>
              <Body m={m} app={app} busy={busy} copied={copied} act={act} />
              {m.sources && <Sources list={m.sources} />}
              {acts}
              <h3 className="cap">How they got there</h3>
            </>
          ) : (
            <div className="note">Every stop was skipped, so there&apos;s nothing to show.</div>
          ))}
        <TripCard msgId={m.id} trip={t} trouble={trouble} past={past || !trips} bar={bar} acts={trips!} />
      </article>
    );
  }

  if (m.council) {
    const [call, ...more] = (m.verdict?.content ?? "").split("\n");
    const why = more.join("\n").trim();
    return (
      <article className="reply" aria-label="Three takes">
        <div className="who">
          <span className="trio">
            {m.council.map((p) => (
              <Figure key={p.agentId} who={p.agentId} size={34} thinking={!p.done} />
            ))}
          </span>
          <span className="who-name">
            <h3>Three takes</h3>
          </span>
        </div>
        {m.verdict && (
          <section className="verdict">
            {m.verdict.content ? (
              <>
                <h4>{plain(call)}</h4>
                {why && (
                  <div className="prose">
                    <Markdown text={why} />
                  </div>
                )}
              </>
            ) : m.verdict.error ? (
              <p>The verdict didn&apos;t come through: {m.verdict.error}</p>
            ) : (
              <p>Weighing the three…</p>
            )}
          </section>
        )}
        <div className="council">
          {m.council.map((p) => (
            <details key={p.agentId} className="card take" open={!m.verdict?.content}>
              <summary className="who">
                <Figure who={p.agentId} size={34} thinking={!p.done} />
                <b>{AGENTS[p.agentId].name}</b>
                <span>{AGENTS[p.agentId].role}</span>
              </summary>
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
            </details>
          ))}
        </div>
        {acts}
      </article>
    );
  }

  const a = m.agentId ? AGENTS[m.agentId] : null;
  const extra = [m.picked && "Wayfold picked", a && m.model && m.model !== a.model && MODELS[m.model].label, skillName].filter(Boolean).join(", ");
  const showThinking = m.thinking && (!m.streaming || m.content);
  const name = a?.name ?? (m.trip ? "The crew" : "Wayfold");
  return (
    <article className="reply" aria-label={name}>
      <div className="who">
        {a ? <Glyph who={a.id} className={m.streaming ? "thinking" : ""} /> : <Figure who={m.trip ? "trip" : "auto"} size={44} thinking={m.streaming} />}
        <span className="who-name">
          <h3>{name}</h3>
          <small>{[a?.role, extra].filter(Boolean).join(". ") || (m.trip ? "Trip" : m.streaming ? "Choosing who answers" : "")}</small>
        </span>
      </div>
      {since}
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
        <div className="live">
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
          <Body m={m} app={app} busy={busy} copied={copied} act={act} />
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
