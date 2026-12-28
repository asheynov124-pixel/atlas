"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { filesOf, isWeb, savedKey, titleOf, versionsOf } from "@/lib/apps";
import { AGENTS, COUNCIL, CREW, type AgentId, type Pick } from "@/lib/crew";
import { faceOf, gist, sameSubject, stories, usualFor, type Face, type Story } from "@/lib/front";
import { guess, missing } from "@/lib/guess";
import { whenShort } from "@/lib/lists";
import { money } from "@/lib/spend";
import { current, type Chat } from "@/lib/store";
import { latestOf, whereIs, type Trip, type TripStop } from "@/lib/trips";
import { AppView } from "./AppView";
import { Composer, type BoxProps } from "./Composer";
import { Figure, I, Icon } from "./Figures";
import { touch, type Shared } from "./Pane";

const STARTERS: AgentId[] = ["chassis", "voss"]; // on a phone, where the list has no room for examples
const OPEN: Record<Story["kind"], string> = { asks: "Choose what to do", changed: "See what changed", back: "Read it", going: "See how it’s going", chat: "Open" };
const CHANGED = "An answer you kept has changed";

const curly = (t: string) => t.replaceAll("'", "’");
const listOf = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);
const chatOf = (s?: Story) => (s && "chat" in s.to ? s.to.chat : undefined);

function greeting(): string {
  const h = new Date().getHours();
  return h < 5 || h >= 18 ? "Good evening." : h < 12 ? "Good morning." : "Good afternoon.";
}

/** The time today, the day this week, or the date. */
function dayOf(at: number): string {
  const short = whenShort(at);
  return /^[A-Z][a-z]{2}$/.test(short) ? new Date(at).toLocaleDateString("en-US", { weekday: "long" }) : short;
}

/** Every trip on this device, as it stands now. */
const tripsIn = (chats: Chat[], live: Record<string, Trip>) =>
  chats.flatMap((c) => {
    const m = current(c.messages).findLast((x) => x.trip?.stops.length);
    return m?.trip ? [{ c, t: latestOf(m.trip, live[m.id]) }] : [];
  });

const stateOf = (s: TripStop, t: Trip) => (s.skipped ? "Skipped" : s.state === "done" ? "Done" : s.state === "cut" ? "Not finished" : s.state !== "going" ? "Still to come" : t.state === "going" ? "Working on it" : "Paused");

/** The newest version of the web app you were last working on. */
function newestApp(chats: Chat[]) {
  for (const c of [...chats].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const ids = [...versionsOf(c.messages.filter((m) => !m.streaming)).keys()];
    const m = c.messages.find((x) => x.id === ids.at(-1));
    const files = m && filesOf(m);
    if (files && isWeb(files)) return { c, files, who: m.agentId ?? "chassis", title: titleOf(files), version: ids.length, at: m.at ?? c.updatedAt };
  }
}

type Props = {
  sh: Shared;
  screen: number;
  second?: boolean; // opened beside another: just the question and the box
  header: ReactNode;
  box: BoxProps;
  roomy: boolean;
  width: number; // 0 until it has been measured
  waiting: boolean; // chats are still loading
  pick: Pick;
  onPick: (p: Pick) => void;
  tripping: boolean;
  onTrip: () => void;
  three: boolean;
  onThree: () => void;
  files: boolean;
  ready: boolean;
  onFile: () => void;
  onSend: (as?: AgentId, marks?: [number, number][]) => void;
  onOpen: (chat: string) => void;
  onKept: () => void;
};

/** The front page: what's new, somewhere to write, and who does what. What you write lights up whoever should answer. */
export function Home(p: Props) {
  const { sh, pick, tripping, three, waiting, second } = p;
  const { draft, box, onDraft } = p.box;
  const [choosing, setChoosing] = useState(false); // you asked to see everyone again
  const page = useRef<HTMLDivElement>(null);
  const next = useRef(""); // where the cursor goes once the page has changed

  const g = useMemo(() => guess(draft), [draft]);
  const auto = pick === "auto";
  const judging = auto && !choosing && !tripping && !three;
  const sure = three || tripping ? undefined : !auto ? pick : judging && g.state === "sure" ? g.who : undefined;
  const lean = judging && g.state === "probably" ? g.who : undefined;
  const pair = judging && g.state === "either" && g.who && g.other ? [g.who, g.other] : undefined;
  const maybe: Face[] = lean ? [lean] : (pair ?? []);
  const face: Face = tripping ? "trip" : three ? "three" : (sure ?? lean ?? "auto");
  const marks = judging && (sure || maybe.length) ? g.marks : [];
  const words = [...new Set(marks.map(([a, b]) => `“${draft.slice(a, b).trim()}”`))].slice(0, 2);
  const name = sure && AGENTS[sure].name;

  const gone = useMemo(() => (draft && !tripping ? missing(draft, p.files) : null), [draft, p.files, tripping]);
  const before = useMemo(() => (judging && draft.length > 12 ? sameSubject(draft, sh.chats) : undefined), [judging, draft, sh.chats]);
  const { front, trips, app } = useMemo(() => {
    if (second) return { front: [], trips: [], app: undefined }; // the first screen has the news
    try {
      return { front: stories(sh.chats, sh.kept, sh.trips.live, sh.aside), trips: tripsIn(sh.chats, sh.trips.live), app: newestApp(sh.chats) };
    } catch (e) {
      console.error("The news couldn't be read", e); // whatever is wrong with an old chat, you can still write
      return { front: [], trips: [], app: undefined };
    }
  }, [second, sh.chats, sh.kept, sh.trips.live, sh.aside]);

  const lead = front[0]?.kind === "chat" ? undefined : front[0];
  // The trip in the news, or one under way that you've set aside.
  const trip = trips.find((x) => front.some((s) => s.kind !== "chat" && chatOf(s) === x.c.id)) ?? trips.find((x) => x.t.state === "going");
  const away = trips.filter((x) => x.t.state === "going" && x !== trip && !front.some((s) => chatOf(s) === x.c.id));
  const rest = (lead ? front.slice(1) : front.slice(0, 2)).filter((s) => !trip || chatOf(s) !== trip.c.id);
  const one = trip && trip.c.id !== chatOf(lead) ? { id: trip.c.id, who: "trip" as Face, title: trip.t.name || trip.c.title, note: whereIs(trip.t) } : app && { id: app.c.id, who: app.who as Face, title: app.title, note: `Version ${app.version}, ${dayOf(app.at)}` };
  const fresh = !waiting && !second && !sh.chats.length;

  const about = !second && !auto && sure && !gone ? sure : undefined;
  const usual = useMemo(() => (about ? usualFor(about, sh.chats) : undefined), [about, sh.chats]);
  const past = useMemo(() => (about ? [...sh.chats].filter((c) => faceOf(c) === about).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 2) : []), [about, sh.chats]);

  // Start afresh once the box is empty again.
  useEffect(() => {
    if (draft.length < 2) setChoosing(false); // also when the first letter goes into an empty box, or over all the old words
  }, [draft]);

  useEffect(() => {
    if (!next.current) return;
    page.current?.querySelector<HTMLElement>(next.current)?.focus();
    next.current = "";
  });

  // The button that sends stays in view as your words grow, and when a keyboard opens.
  const keep = useCallback(() => {
    const el = box.current?.closest(".box");
    const view = page.current;
    const over = el && view ? el.getBoundingClientRect().bottom + 10 - view.getBoundingClientRect().bottom : 0;
    if (over > 0 && document.activeElement === box.current) view!.scrollTop += over;
  }, [box]);
  useEffect(() => {
    const watch = new ResizeObserver(keep);
    for (const el of [box.current?.closest(".box"), page.current]) if (el) watch.observe(el);
    return () => watch.disconnect();
  }, [box, keep]);

  // Say who will answer, once you pause. Not on every letter.
  const says = !draft && (auto || touch()) ? "" : sure ? `${name}, ${AGENTS[sure].role}, will answer.` : lean ? `Probably ${AGENTS[lean].name}. Wayfold picks when you send.` : pair ? `${listOf(pair.map((x) => AGENTS[x].name))} could both take this. Wayfold picks when you send.` : "";
  const tells = gone ? ` The ${gone} isn’t here yet.` : before ? ` You have a chat called ${before.title}.` : "";
  const [heard, setHeard] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setHeard(says + tells), 900);
    return () => clearTimeout(t);
  }, [says, tells]);

  const write = () => !touch() && box.current?.focus(); // on a phone that would bring up the keyboard
  const fill = (text: string) => {
    onDraft(text);
    if (touch()) next.current = ".send"; // what you pressed has gone
    else write();
  };
  function take(id: Pick) {
    setChoosing(false);
    p.onPick(id);
    write();
  }
  function everyone() {
    setChoosing(true);
    p.onPick("auto");
    if (touch()) next.current = ".who h2";
    else write();
  }
  function tryOut(id: AgentId) {
    const { example } = AGENTS[id];
    take(guess(example).who === id ? "auto" : id); // so whoever's example it is always answers it
    fill(example);
  }
  function putAside(s: Story) {
    sh.setAside(s.key);
    next.current = "h1";
    sh.setToast({ text: `Set aside. It’s still in ${s.kind === "changed" ? "Kept" : "Chats"}.`, undo: () => sh.bringBack(s.key) });
  }
  function go(s: Story) {
    sh.setAside(s.key);
    if ("chat" in s.to) p.onOpen(s.to.chat);
    else p.onKept();
  }

  // A trip and three takes say what they are in the box already, as something you can take off.
  const note = tripping || three ? undefined : sure || lean ? (
    <>
      {sure ? `${name} will answer${words.length ? `, because you wrote ${listOf(words)}` : ""}.` : `Probably ${AGENTS[lean!].name}. Wayfold picks when you send.`}{" "}
      <button className="txt" onClick={everyone}>
        Someone else
      </button>
    </>
  ) : pair ? (
    <>
      {pair.map((x) => AGENTS[x].name).join(" or ")}. Wayfold picks when you send.{" "}
      <button className="txt" onClick={pair.includes("milo") ? p.onThree : everyone}>
        {pair.includes("milo") ? "Get three takes instead" : "Choose someone"}
      </button>
    </>
  ) : choosing ? (
    "Pick someone, or Wayfold picks when you send."
  ) : draft ? (
    <>
      Wayfold picks when you send.{" "}
      <button className="txt" onClick={everyone}>
        Choose someone
      </button>
    </>
  ) : undefined;

  const slip = gone ? (
    <p>
      The {gone} isn’t here yet.{" "}
      <span>
        Paste it or{" "}
        <button className="txt" onClick={p.onFile}>
          add it
        </button>
      </span>
    </p>
  ) : before ? (
    <>
      <p>You have a chat called “{before.title}”.</p>
      <button className="btn" onClick={() => p.onOpen(before.id)}>
        Open it
      </button>
    </>
  ) : undefined;

  const chosen = !!sure || three || tripping;
  const row = (who: Face, role: string, does: string, onTake: () => void, id?: AgentId) => {
    const on = who === face && chosen;
    const could = maybe.includes(who) || (three && COUNCIL.some((x) => x === who));
    return (
      <li key={who} className={`c-${who}${on ? " on" : could ? " could" : ""}`}>
        <button className="pick" aria-pressed={on} onClick={on && !(judging && sure) ? () => take("auto") : onTake}>
          <Figure who={who} size={40} />
          <span className="name">
            <b>{role}</b>
            {id && <small>{maybe.includes(id) ? `${lean ? "Probably" : "Maybe"} ${AGENTS[id].name}` : AGENTS[id].name}</small>}
          </span>
          <span className="does">{does}</span>
        </button>
        {id && !draft && !chosen && (
          <button className="try" onClick={() => tryOut(id)}>
            {AGENTS[id].example}
          </button>
        )}
        {on && <Icon d={I.right} size={18} />}
      </li>
    );
  };

  return (
    <div className="home">
      {p.header}
      <div ref={page} className="scroll">
        <div className={`home-in${trip || app || about ? " has-side" : ""}`}>
          <div className="hello">
            <div>
              <h1 tabIndex={-1}>
                {!waiting && !second && <span>{greeting()} </span>}
                {lead ? `${lead.kind === "changed" ? CHANGED : lead.title}.` : "What do you need?"}
              </h1>
              {lead ? <p>{lead.kind === "changed" ? `“${lead.note}” ${lead.title}` : curly(lead.note)}</p> : !second && <p>An answer, cited research, or a working app.</p>}
            </div>
            {lead && (
              <div className="acts" data-chat={chatOf(lead)}>
                <button className="btn" onClick={() => go(lead)}>
                  {OPEN[lead.kind]}
                </button>
                <button className="btn bare" onClick={() => putAside(lead)}>
                  Set aside
                </button>
              </div>
            )}
          </div>

          <Composer
            {...p.box}
            face={face}
            lit={chosen}
            who={sure ?? "auto"}
            holder={tripping ? "What’s the job?" : three ? "What should all three answer?" : name ? `Ask ${name}` : "Ask anything, or describe an app to build"}
            marks={marks}
            note={note}
            say={tripping ? "Make the plan" : three ? "Ask all three" : name ? `Ask ${name}` : "Send"}
            ready={p.ready}
            onFocus={keep}
            onSend={() => p.onSend(auto ? sure : undefined, sure ? marks : undefined)}
          />

          {fresh && !draft && !about && !three && !tripping && (
            <ul className="starters" aria-label="Things to try">
              {STARTERS.map((id) => (
                <li key={id}>
                  <button onClick={() => tryOut(id)}>
                    <Figure who={id} size={28} />
                    {AGENTS[id].example}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="side">
            {slip && <div className="slip">{slip}</div>}
            {about && (
              <section className={`card about${draft ? " typed" : ""}`} aria-label={AGENTS[about].name}>
                <p className="says">“{curly(AGENTS[about].hello)}”</p>
                {usual !== undefined && <p>An answer usually costs you {usual < 0.01 ? "under 1¢" : `about ${money(usual)}`}.</p>}
                <ul className="short">
                  {past.map((c) => (
                    <li key={c.id}>
                      <button onClick={() => p.onOpen(c.id)}>
                        <span>
                          <b>{c.title}</b>
                          <small>{dayOf(c.updatedAt)}</small>
                        </span>
                        <Icon d={I.right} size={17} />
                      </button>
                    </li>
                  ))}
                  {!draft && (
                    <li>
                      <button onClick={() => fill(AGENTS[about].example)}>
                        <span>
                          <b>{AGENTS[about].example}</b>
                          <small>Try this one</small>
                        </span>
                      </button>
                    </li>
                  )}
                </ul>
              </section>
            )}
            {trip ? (
              <section className="card trip-card" hidden={!!slip || !!about} data-chat={trip.c.id}>
                <button className="card-head" onClick={() => p.onOpen(trip.c.id)}>
                  <Figure who="trip" size={30} />
                  <span>
                    <b>{trip.t.name || trip.c.title}</b>
                    <small>{whereIs(trip.t)}</small>
                  </span>
                  <Icon d={I.right} size={17} />
                </button>
                <ol>
                  {trip.t.stops.map((s) => {
                    const says = stateOf(s, trip.t);
                    return (
                      <li key={s.id} className={`c-${s.who}`}>
                        <Figure who={s.who} size={26} />
                        <span>
                          <b>{AGENTS[s.who].name}</b>
                          <small>{gist(s.task, 70)}</small>
                        </span>
                        {says === "Done" ? <Icon d={I.check} size={17} /> : says === "Working on it" ? <span className="ring" /> : null}
                        <small className={["Skipped", "Not finished", "Paused"].includes(says) ? "state" : "sr"}>{says}</small>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ) : (
              app && (
                <section className={`card app-card c-${app.who}`} hidden={!!slip || !!about}>
                  <button className="card-head" onClick={() => p.onOpen(app.c.id)}>
                    <Figure who={app.who} size={30} />
                    <span>
                      <b>{app.title}</b>
                      <small>
                        Version {app.version}, {dayOf(app.at)}
                      </small>
                    </span>
                    <span className="open">
                      Open
                      <Icon d={I.right} size={17} />
                    </span>
                  </button>
                  {/* Only run where it can be seen: a phone shows it as a tile in the list. */}
                  <div className="app-in">{p.width >= 860 && <AppView files={app.files} store={savedKey(app.c.rootId)} title={app.title} compact />}</div>
                </section>
              )
            )}
          </div>

          {(!second || choosing) && (
            <section className="who">
              <div className="who-head">
                <h2 tabIndex={-1}>{choosing || pair ? "Who should answer?" : chosen || maybe.length ? "Or pick someone else" : "Who does what"}</h2>
                {away.length > 0 && !slip && (
                  <button className="txt" onClick={() => (away.length > 1 ? sh.go(p.screen, { view: "chats" }) : p.onOpen(away[0].c.id))}>
                    {away.length} more {away.length > 1 ? "jobs" : "job"} under way
                  </button>
                )}
              </div>
              <ul className={`crew${chosen || maybe.length ? " judged" : ""}`}>
                {CREW.map((a) => row(a.id, a.role, a.does, () => take(a.id), a.id))}
                {row("three", "Three takes", "Dr. Voss, Quill and Milo each answer, then one verdict.", p.onThree)}
                {row("trip", "A bigger job", "Several of them work on it in turn. You approve the plan first.", p.onTrip)}
                {one && (
                  <li className={`one c-${one.who}`} data-chat={one.id === trip?.c.id ? one.id : undefined}>
                    <button className="pick" onClick={() => p.onOpen(one.id)}>
                      <Figure who={one.who} size={40} />
                      <span className="name">
                        <b>{one.title}</b>
                        <small>{one.note}</small>
                      </span>
                    </button>
                  </li>
                )}
              </ul>
            </section>
          )}

          {rest.length > 0 && (
            <section className={`also${rest.every((s) => s.kind === "chat") ? " past" : ""}`}>
              <h2>{rest.every((s) => s.kind === "chat") ? "Where you left off" : "Also"}</h2>
              <ul className="short">
                {rest.map((s) => (
                  <li key={s.key} className={s.kind === "chat" ? "past" : undefined} data-chat={chatOf(s)}>
                    <button onClick={() => go(s)}>
                      <Figure who={s.who} size={28} />
                      <span>
                        <b>{s.kind === "changed" ? CHANGED : s.title}</b>
                        <small>{s.kind === "changed" ? s.title : curly(s.note)}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
      <p className="sr" role="status">
        {heard}
      </p>
    </div>
  );
}
