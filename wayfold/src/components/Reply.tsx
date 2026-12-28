"use client";

import { memo, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { AGENTS, MODELS } from "@/lib/crew";
import { filesOf, findApp, titleOf } from "@/lib/apps";
import { whenShort } from "@/lib/lists";
import { money } from "@/lib/spend";
import type { Msg } from "@/lib/store";
import { latestOf, type Trip } from "@/lib/trips";
import { restsOn, samePage } from "@/lib/pages";
import { pagesOf } from "@/lib/work-log";
import { Figure, I, Icon } from "./Figures";
import { hostOf, Markdown, Sources, type OnSource } from "./Markdown";
import { Sheet } from "./Sheet";
import { Takes } from "./Takes";
import { TripCard, isStuck, type TripActs } from "./TripCard";
import { Doing, NowStep, Pages, Work } from "./Work";

export type ReplyAct = "copy" | "word" | "keep" | "portal" | "retry" | "remember" | "forget" | "open-app";

type Props = {
  m: Msg;
  chatId?: string;
  wide: boolean; // room for sources beside the answer
  since?: ReactNode;
  bar?: boolean;
  app?: number; // this answer made that version of the chat's app
  appOpen?: boolean; // and it is the one showing
  bench?: ReactNode; // the workspace, when it is shown inside the chat
  last: boolean;
  past?: boolean; // in an earlier version of the chat
  busy: boolean;
  kept: boolean;
  copied: boolean;
  skillName?: string;
  act: (what: ReplyAct, id: string) => void;
  trips?: TripActs;
  live?: Trip;
  trouble?: string;
};

const TRIP_SAYS: Record<Trip["state"], string> = { plan: "Here’s the plan", going: "Working on it", paused: "Waiting for you", done: "Finished", stopped: "Stopped" };

/** One source by itself, where there's no room for them beside the answer. */
function SourceSheet({ n, url, m, onClose }: { n: number; url: string; m: Msg; onClose: () => void }) {
  const s = m.sources?.find((x) => samePage(x.url, url));
  const at = s?.url ?? url;
  return (
    <Sheet title={`Source ${n}`} beside onClose={onClose}>
      <div className="one-source">
        {s?.quote && <q>{s.quote}</q>}
        <p>
          {s?.title && <b>{s.title}</b>}
          <small>{hostOf(at)}</small>
        </p>
        <a className="btn go wide" href={at} target="_blank" rel="noreferrer">
          Open the page
        </a>
      </div>
    </Sheet>
  );
}

/** What everything about three takes cost together, once it is all known. */
const costOf = (m: Msg) => m.cost ?? (m.council && !m.streaming ? [...m.council, ...(m.verdict ? [m.verdict] : [])].reduce((n, p) => n + (p.cost ?? 0), 0) : 0);

/** What you can do with an answer. */
function Acts({ m, app, last, busy, kept, copied, act }: Pick<Props, "m" | "app" | "last" | "busy" | "kept" | "copied" | "act">) {
  if (m.streaming) return null;
  const cost = m.trip ? 0 : costOf(m); // a job's card has its own
  const again = last && !m.trip?.stops.length && (
    <button className="btn bare" onClick={() => act("retry", m.id)} disabled={busy}>
      <Icon d={I.retry} size={17} />
      Retry
    </button>
  );
  if (m.error) return again && <div className="acts">{again}</div>;
  return (
    <div className={`acts${last ? "" : " older"}`}>
      {(m.content || m.council?.some((p) => p.content)) && (
        <button className="btn bare" onClick={() => act("copy", m.id)}>
          <Icon d={copied ? I.check : I.copy} size={17} />
          {copied ? "Copied" : "Copy"}
        </button>
      )}
      {(m.content || m.council?.some((p) => p.content)) && !app && !m.build && (
        <button className="btn bare" onClick={() => act("word", m.id)} aria-label="Save as a Word document" title="Save as a Word document">
          <Icon d={I.file} size={17} />
          Word
        </button>
      )}
      {again}
      {m.sources && m.sources.length > 0 && m.content && (
        <button className={`btn bare${kept ? " on" : ""}`} onClick={() => act("keep", m.id)}>
          <Icon d={I.kept} size={17} />
          {kept ? "Kept" : "Keep"}
        </button>
      )}
      <button className="btn bare" onClick={() => act("portal", m.id)} disabled={busy} title="Ask someone else, get three takes, or copy this chat">
        <Icon d={I.road} size={17} />
        Portal
      </button>
      {cost > 0 && <span className="cost">{money(cost)}</span>}
    </div>
  );
}

/** One answer, or three takes, with what was done for it, what it rests on and what you can do next. */
export const Reply = memo(function Reply({ m, chatId, wide, since, bar, app, appOpen, bench, last, past, busy, kept, copied, skillName, act, trips, live, trouble }: Props) {
  const ref = useRef<HTMLElement>(null);
  const [lit, setLit] = useState<number>();
  const [shown, setShown] = useState<{ n: number; url: string }>();
  const [watched] = useState(!!m.streaming); // you saw it being written
  const { sources } = m;
  const onSource = useCallback<OnSource>((n, url) => {
    // By its address: a number Claude wrote itself can be any number.
    const at = (sources?.findIndex((s) => samePage(s.url, url)) ?? -1) + 1;
    const card = ref.current?.querySelector<HTMLElement>(`.rests [data-n="${at}"]`);
    if (!card) return setShown({ n, url });
    setLit(at);
    card.scrollIntoView({ block: "nearest" });
    card.focus({ preventScroll: true });
  }, [sources]);
  // An older answer holds its whole page in its words. The workspace shows that part.
  const words = useMemo(() => {
    const old = app && !m.build && !m.streaming ? findApp(m.content) : null;
    return old?.done ? [old.before, old.after].filter(Boolean).join("\n\n") : m.content;
  }, [m.content, m.build, m.streaming, app]);
  const acts = !past && <Acts {...{ m, app, last, busy, kept, copied, act }} />;

  if (m.council)
    return (
      <article className="reply c-three" aria-label="Three takes">
        <h3 className="sr" tabIndex={-1}>
          Three takes
        </h3>
        <Takes m={m} council={m.council} wide={wide} />
        {m.note && <div className="note">{m.note}</div>}
        {acts}
      </article>
    );

  const t = m.trip?.stops.length ? latestOf(m.trip, live) : null;
  const a = m.agentId ? AGENTS[m.agentId] : null;
  // One you've since asked to change, or set aside, is only there to read.
  const says = t && (t.state === "plan" && (past || !trips) ? "An earlier plan" : TRIP_SAYS[isStuck(t, trouble) ? "paused" : t.state]);
  const name = says || (a?.name ?? (m.trip ? "A bigger job" : "Wayfold"));
  const extra = [m.picked && "Wayfold picked", a && m.model && m.model !== a.model && MODELS[m.model].label, skillName].filter(Boolean).join(", ");
  const beside = wide && !!m.sources?.length;
  const rests = m.sources && restsOn(m.content, m.sources) ? "What this rests on" : "Pages it found"; // no numbers in the answer: it can't be said which it used
  const room = beside || (wide && watched && a?.method === "research"); // kept from the start, so nothing moves over when the sources arrive
  const found = wide && m.streaming && a?.method === "research" ? pagesOf(m.did).slice(0, 10) : [];
  const answer = (
    <>
      {words && (
        <div className={`prose${m.streaming ? " writing" : ""}`} data-top={app || m.build ? "" : undefined}>
          <Markdown text={words} onSource={onSource} />
        </div>
      )}
      {m.streaming && <NowStep m={m} chatId={chatId} />}
      {bench}
      {app && !appOpen && !bench && !m.streaming && !past && (
        <div className="app-row">
          <span className="badge c-chassis">
            <Icon d={I.play} />
          </span>
          <span className="row-text">
            <b>{titleOf(filesOf(m) ?? [])}</b>
            <small>Version {app}</small>
          </span>
          <button className="btn" onClick={() => act("open-app", m.id)}>
            Open
          </button>
        </div>
      )}
      {m.sources && !beside && <Sources list={m.sources} label={rests} />}
    </>
  );

  return (
    <article
      ref={ref}
      className={`reply c-${a?.id ?? "auto"}${t ? " tripping" : ""}${room ? " with-rests" : ""}`}
      aria-label={name}
    >
      <div className="read">
        <div className="by">
          {t ? (
            <span className="trio">
              {[...new Set(t.stops.map((s) => s.who))].slice(0, 4).map((who) => (
                <Figure key={who} who={who} />
              ))}
            </span>
          ) : (
            <Figure who={a?.id ?? (m.trip ? "trip" : "auto")} />
          )}
          <span className="by-name">
            <h3 tabIndex={-1}>{name}</h3>
            {!t && <small>{[a?.role, extra].filter(Boolean).join(". ")}</small>}
          </span>
          {m.streaming ? <Doing m={m} chatId={chatId} /> : m.at && <time className="by-time">{whenShort(m.at)}</time>}
        </div>
        {t ? (
          <>
            {t.state === "done" &&
              (words ? (
                <>
                  {answer}
                  {acts}
                </>
              ) : (
                <div className="note">Every step was skipped, so there’s nothing to show.</div>
              ))}
            <TripCard msgId={m.id} trip={t} trouble={trouble} past={past || !trips} bar={bar} acts={trips!} />
          </>
        ) : (
          <>
            {since}
            <Work m={m} />
            {m.error ? <div className="err">{m.error}</div> : answer}
            {!m.content && !m.streaming && !m.error && !m.note && !m.partial && !app && <div className="note">Nothing came back.</div>}
            {m.note && <div className="note">{m.note}</div>}
            {m.partial && <div className="note">Unfinished. Either the app closed before this reply was done, or it’s still being written in another window.</div>}
            {m.remember && !past && (
              <div className="memo">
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
            {acts}
          </>
        )}
      </div>
      {beside ? (
        <aside className="rests">
          <Sources list={m.sources!} label={rests} all lit={lit} />
        </aside>
      ) : (
        found.length > 0 && (
          <aside className="rests">
            <p className="cap">Found so far</p>
            <Pages list={found} />
          </aside>
        )
      )}
      {shown && <SourceSheet {...shown} m={m} onClose={() => setShown(undefined)} />}
    </article>
  );
});
