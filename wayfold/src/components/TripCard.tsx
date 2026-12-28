"use client";

import { useEffect, useRef, useState } from "react";
import { AGENTS, CREW, type AgentId } from "@/lib/crew";
import { gist } from "@/lib/front";
import { money } from "@/lib/spend";
import { CAPS, MOST_STOPS, TASK_MAX, spentOf, usualCost, type Order, type Trip, type TripStop } from "@/lib/trips";
import { Figure, I, Icon } from "./Figures";
import { Markdown, Sources } from "./Markdown";
import { GONE } from "./useTrips";
import { Sheet } from "./Sheet";

/** What you can do to a trip. */
export type TripActs = {
  change: (msgId: string, fn: (t: Trip) => Trip) => void;
  start: (msgId: string, anew?: boolean) => void;
  tell: (msgId: string, order: Order) => void;
  redo: (msgId: string, i: number, note: string, all: boolean) => void;
  replan: (msgId: string) => void;
};

type Props = { msgId: string; trip: Trip; trouble?: string; past?: boolean; bar?: boolean; acts: TripActs };

export const dollars = (n: number) => `$${n.toFixed(2)}`;

/** How much a trip may spend before it stops to ask. */
export function CapChoice({ trip, onCap, label = "The most it can spend" }: { trip: Trip; onCap: (n: number) => void; label?: string }) {
  const usual = usualCost(trip.stops);
  return (
    <div className="trip-cap">
      <div className="seg" role="group" aria-label={label}>
        {CAPS.map((c) => (
          <button key={c} aria-pressed={c === trip.cap} onClick={() => onCap(c)}>
            {dollars(c)}
          </button>
        ))}
      </div>
      <small>
        A job like this usually costs {dollars(usual[0])} to {dollars(usual[1])}. If it reaches your limit, it pauses and asks.
        {trip.cap < usual[0] && " This limit will probably pause it before it’s done."}
      </small>
    </div>
  );
}

/** What you last told a trip, until something comes of it. When it didn't get through, you can say it again. */
function useTold(now: string, trouble?: string): [Order["do"] | "", (what: Order["do"]) => void] {
  const [told, setTold] = useState<{ now: string; what: Order["do"] } | null>(null);
  useEffect(() => {
    if (trouble) setTold(null);
  }, [trouble, told]);
  return [told?.now === now && !trouble ? told.what : "", (what) => setTold({ now, what })];
}

/** What a trip that can't go on by itself is waiting for. In place of the message box when it's the latest thing said, otherwise in the chat. */
export function TripAsks({ msgId, trip, trouble, acts }: { msgId: string; trip: Trip; trouble?: string; acts: TripActs }) {
  const { cap, why, stops } = trip;
  const [told, setTold] = useTold(`${trip.leg}:${trip.read}`, trouble);
  const spent = spentOf(trip);
  const more = CAPS.find((c) => c > cap) ?? cap * 2;
  const at = stops.findIndex((s) => s.state === "going");
  const choice = (order: Order, words: string, then: string) => (
    <button
      className={order.do === "go" ? "btn go" : "btn"}
      disabled={!!told}
      onClick={() => {
        setTold(order.do);
        acts.tell(msgId, order);
      }}
    >
      {told === order.do ? then : words}
    </button>
  );
  if (trouble === GONE)
    return (
      <div className="trip-ask">
        <b>Wayfold has lost track of this job.</b>
        <span>If another of your devices picked it up, it arrives here with the next sync. Otherwise you can carry on from the last finished step.</span>
        <div className="acts">
          <button className="btn go" onClick={() => acts.start(msgId, true)}>
            Carry on from here
          </button>
        </div>
      </div>
    );
  return (
    <div className="trip-ask">
      <b>{why === "limit" ? `It has reached your ${dollars(cap)} limit.` : at < 0 ? "It needs you." : `${AGENTS[stops[at].who].name} couldn’t finish step ${at + 1}.`}</b>
      <span>
        {why === "limit" ? `${money(spent)} spent so far.` : trip.said} Everything done is kept.
      </span>
      <div className="acts">
        {why === "limit" ? choice({ do: "go", cap: more, paid: spent }, `Go up to ${dollars(more)}`, "Carrying on…") : choice({ do: "go", cap, paid: spent }, "Try again", "Trying again…")}
        {why !== "limit" && choice({ do: "skip" }, "Skip this step", "Skipping…")}
        {choice({ do: "stop" }, "Stop", "Stopping…")}
      </div>
      {trouble && <span role="status">{trouble}</span>}
    </div>
  );
}

/** Whether a trip is stuck until you say something. */
export const isStuck = (t: Trip, trouble?: string) => t.state === "paused" || (t.state === "going" && trouble === GONE);

/** Change one stop before setting off. */
function StopSheet({ trip, i, onSave, onRemove, onMove, onClose }: { trip: Trip; i: number; onSave: (who: AgentId, task: string) => void; onRemove?: () => void; onMove: (by: -1 | 1, who: AgentId, task: string) => void; onClose: () => void }) {
  const stop = trip.stops[i];
  const [who, setWho] = useState<AgentId>(stop?.who ?? "blip");
  const [task, setTask] = useState(stop?.task ?? "");
  return (
    <Sheet title={stop ? `Step ${i + 1}` : "Add a step"} onClose={onClose}>
      <form
        className="trip-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (task.trim()) onSave(who, task.trim());
        }}
      >
        <label>
          <b>Who does it</b>
          <span className="trip-who">
            <Figure who={who} size={48} />
            <select value={who} onChange={(e) => setWho(e.target.value as AgentId)}>
              {CREW.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.role}: {a.name}
                </option>
              ))}
            </select>
          </span>
          <small>{AGENTS[who].does}</small>
        </label>
        <label>
          <b>What they do</b>
          <textarea rows={4} maxLength={TASK_MAX} value={task} onChange={(e) => setTask(e.target.value)} />
        </label>
        {stop && trip.stops.length > 1 && (
          <div className="pair">
            <button type="button" className="btn" disabled={i === 0} onClick={() => onMove(-1, who, task.trim())}>
              Move earlier
            </button>
            <button type="button" className="btn" disabled={i === trip.stops.length - 1} onClick={() => onMove(1, who, task.trim())}>
              Move later
            </button>
          </div>
        )}
        <button className="btn go wide" disabled={!task.trim()}>
          Save
        </button>
        {onRemove && (
          <button type="button" className="btn wide" onClick={onRemove}>
            Remove this step
          </button>
        )}
      </form>
    </Sheet>
  );
}

function RedoSheet({ trip, i, first, onNote, onRedo, onClose }: { trip: Trip; i: number; first: string; onNote: (note: string) => void; onRedo: (note: string, all: boolean) => void; onClose: () => void }) {
  const [note, setNote] = useState(first);
  const after = trip.stops.length - 1 - i;
  return (
    <Sheet title={`Redo step ${i + 1}`} onClose={onClose}>
      <form className="trip-form" onSubmit={(e) => e.preventDefault()}>
        <label>
          <b>What should {AGENTS[trip.stops[i].who].name} change?</b>
          <textarea rows={3} maxLength={2000} value={note} placeholder="Leave it empty for a fresh try" onChange={(e) => (setNote(e.target.value), onNote(e.target.value))} />
        </label>
        <button className="btn go wide" onClick={() => onRedo(note.trim(), false)}>
          {after ? "Redo it and update the result" : "Redo it"}
        </button>
        {after > 1 && (
          <button className="btn wide" onClick={() => onRedo(note.trim(), true)}>
            Redo it and every step after it
          </button>
        )}
        <small>
          It can spend up to {dollars(trip.cap)}. This version stays in the chat as an earlier version.
        </small>
      </form>
    </Sheet>
  );
}

const nameOf = (s: TripStop) => AGENTS[s.who].name;
const stopsOf = (n: number) => `${n} ${n === 1 ? "step" : "steps"}`;

/** Where the trip is, what it has cost, and the one thing you can do about it. */
function Now({ trip, trouble, waiting, onStop, onCarryOn }: { trip: Trip; trouble?: string; waiting: boolean; onStop: () => void; onCarryOn: () => void }) {
  const { stops, state } = trip;
  const on = stops.find((s) => s.state === "going");
  const at = stops.findIndex((s) => s.state !== "done");
  const place = `${at + 1 || stops.length} of ${stops.length}`;
  const next = on ?? stops[at];
  let title = `Step ${place}`;
  let who = on ? `${nameOf(on)}: ${doing(on)}` : next ? `${nameOf(next)} is next` : "Finishing";
  let note = "You can close Wayfold. They’ll keep going.";
  if (state === "stopped") {
    title = "You stopped this job";
    who = stops.some((s) => s.text) ? "What they did is below." : "Nothing was finished.";
    note = "";
  } else if (state === "paused") {
    title = `Paused at step ${place}`;
    who = trouble === GONE ? "Wayfold lost touch with it here." : "Choose below how to go on.";
    note = "";
  } else if (!trip.run) {
    title = "Starting";
    who = next ? `${nameOf(next)} goes first` : "";
    note = "Keep Wayfold open for a moment.";
  }
  return (
    <div className="trip-now">
      <div className="trip-head">
        <Figure who={next?.who ?? "trip"} size={44} />
        <div>
          <b>{title}</b>
          <span>{who}</span>
        </div>
        {state === "going" && trip.run && (
          <button className="btn" disabled={waiting} onClick={onStop}>
            <Icon d={I.stop} size={17} />
            {waiting ? "Stopping…" : "Stop"}
          </button>
        )}
        {state === "stopped" && (
          <button className="btn go" onClick={onCarryOn}>
            Carry on
          </button>
        )}
      </div>
      {/* One block for each stop: full when it's done, moving while someone is at work, hollow when it was skipped. The words say the same. */}
      <div className="trip-blocks" aria-hidden="true">
        {stops.map((s) => (
          <i key={s.id} className={`c-${s.who} ${s.skipped ? "skip" : s.state === "going" && state !== "going" ? "cut" : (s.state ?? "")}`} />
        ))}
      </div>
      <p className="trip-sum">
        <span>
          <b>{money(spentOf(trip))}</b> {state === "stopped" ? "spent" : `of ${dollars(trip.cap)}`}
        </span>
        <span>{(state !== "paused" && trouble) || note}</span>
      </p>
    </div>
  );
}

const doing = (s: TripStop) => `${s.status || (s.text ? "Writing" : "Starting")}…`;

const above = "This is the result above.";

/** A stop on the road, on one line: what came of it, or once you open it, what it was for. */
function Stop({ s, i, trip, past, open, onOpen, onRedo }: { s: TripStop; i: number; trip: Trip; past?: boolean; open: boolean; onOpen: (on: boolean) => void; onRedo?: () => void }) {
  const { stops, state } = trip;
  const live = s.state === "going" && state === "going" && !past;
  const isResult = state === "done" && s === stops.findLast((x) => x.state === "done" && x.text?.trim());
  const next = state === "going" && !stops.some((x) => x.state === "going") && s === stops.find((x) => !x.state);
  const says = s.skipped ? "Skipped" : s.state === "cut" ? "Cut short" : s.state === "done" ? "Done" : s.state === "going" ? (live ? "" : past ? "Not finished" : "Paused") : past ? "" : state === "stopped" ? "Not started" : next ? "Goes next" : "Still to come";
  const line = (
    <>
      <i>{i + 1}</i>
      <Figure who={s.who} size={32} />
      <span className="trip-line">
        <b>{nameOf(s)}</b>
        <span>{live || open ? s.task : isResult ? above : (!s.skipped && gist(s.text ?? "", 120)) || s.task}</span>
        {says === "Done" ? <Icon d={I.check} size={17} /> : says && <em>{says}</em>}
        {says === "Done" && <span className="sr">Done</span>}
      </span>
    </>
  );
  if (live)
    return (
      <li className={`trip-live c-${s.who}`} aria-current="step">
        <div className="trip-stop">{line}</div>
        {/* The newest words stay in view, unless you scroll back. Then it stays open for you once it's done. */}
        {s.text && (
          <div className="trip-words" tabIndex={0} role="group" aria-label={`What ${nameOf(s)} has so far`} onScroll={(e) => e.currentTarget.scrollTop < -8 && !open && onOpen(true)}>
            <div className="prose writing">
              <Markdown text={s.text} />
            </div>
          </div>
        )}
        {(s.status || !s.text) && (
          <p className="trip-doing">
            {/search|source/i.test(s.status ?? "") ? <Icon d={I.globe} size={17} /> : <i className="ring" />}
            {doing(s)}
          </p>
        )}
      </li>
    );
  // Nothing to open: it's still to come, or nothing came of it.
  if (!s.state || !(s.text?.trim() || s.sources?.length || onRedo)) return <li className={`trip-stop c-${s.who}${s.state && !s.skipped ? "" : " later"}`}>{line}</li>;
  return (
    <li className={`c-${s.who}`}>
      <details open={open} onToggle={(e) => e.currentTarget.open !== open && onOpen(e.currentTarget.open)}>
        <summary className={`trip-stop${s.skipped ? " later" : ""}`}>
          {line}
          <Icon d={I.down} size={18} />
        </summary>
        <div className="trip-work">
          {isResult ? (
            <p>{above}</p>
          ) : (
            s.text && (
              <div className="prose">
                <Markdown text={s.text} />
              </div>
            )
          )}
          {s.sources && <Sources list={s.sources} />}
          {onRedo && (
            <button className="btn" onClick={onRedo}>
              <Icon d={I.retry} size={17} />
              Redo this step
            </button>
          )}
        </div>
      </details>
    </li>
  );
}

/** A trip in a chat: the plan before it sets off, then the road: where they are, and what came of each stop. */
export function TripCard({ msgId, trip: real, trouble, past, bar, acts }: Props) {
  const [editing, setEditing] = useState<number | null>(null);
  const [redoing, setRedoing] = useState<number | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const notes = useRef<Record<number, string>>({}); // what you asked a redo to change, in case it can't set off or the sheet closes
  const [told, setTold] = useTold(`${real.leg}:${real.state}`, trouble);
  // One the server no longer has isn't moving, whatever it last said.
  const trip: Trip = trouble === GONE && real.state === "going" ? { ...real, state: "paused" } : real;
  const { stops, cap, state } = trip;
  const change = (fn: (t: Trip) => Trip) => acts.change(msgId, fn);

  if (state === "plan" && !past) {
    const setStops = (fn: (s: TripStop[]) => TripStop[]) => {
      change((t) => ({ ...t, stops: fn(t.stops) }));
      setEditing(null);
    };
    return (
      <div className="trip">
        <ol className="trip-plan" aria-label="The steps of this job">
          {stops.map((s, i) => (
            <li key={s.id}>
              <button className="trip-stop" onClick={() => setEditing(i)} aria-label={`Change step ${i + 1}: ${nameOf(s)}, ${AGENTS[s.who].role}. ${s.task}`}>
                <i>{i + 1}</i>
                <Figure who={s.who} size={36} />
                <span className="row-text">
                  <b>{s.task}</b>
                  <small>
                    {nameOf(s)}, {AGENTS[s.who].role}
                  </small>
                </span>
                <Icon d={I.down} size={18} />
              </button>
            </li>
          ))}
        </ol>
        <div className="acts">
          {stops.length < MOST_STOPS && (
            <button className="btn" onClick={() => setEditing(stops.length)}>
              <Icon d={I.plus} size={17} />
              Add a step
            </button>
          )}
          <button className="btn" onClick={() => acts.replan(msgId)}>
            <Icon d={I.retry} size={17} />
            Plan again
          </button>
          <span className="fine">Press a step to change it.</span>
        </div>
        {/* The newest plan starts from the foot of the screen. An older one keeps its own button. */}
        {!bar && (
          <div className="trip-own">
            <b>The most it can spend</b>
            <CapChoice trip={trip} onCap={(c) => change((t) => ({ ...t, cap: c }))} />
            <p className="fine">Wayfold’s server can read the job while it runs. Leave out client names and anything confidential.</p>
            {trip.said && <div className="err">{trip.said}</div>}
            <button className="btn go" onClick={() => acts.start(msgId)}>
              Start
            </button>
          </div>
        )}
        {editing !== null && (
          <StopSheet
            key={`${editing}-${stops[editing]?.id}`}
            trip={trip}
            i={editing}
            onSave={(who, task) => setStops((list) => (list[editing] ? list.map((s, n) => (n === editing ? { ...s, who, task } : s)) : [...list, { id: `s${Date.now().toString(36)}`, who, task }]))}
            onRemove={stops[editing] && stops.length > 1 ? () => setStops((list) => list.filter((_, n) => n !== editing)) : undefined}
            onMove={(by, who, task) =>
              setStops((list) => {
                const next = list.map((s, n) => (n === editing ? { ...s, who, task: task || s.task } : s)); // with what you changed before moving it
                [next[editing], next[editing + by]] = [next[editing + by], next[editing]];
                return next;
              })
            }
            onClose={() => setEditing(null)}
          />
        )}
      </div>
    );
  }

  const toggle = (id: string, on: boolean) =>
    setOpen((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const skipped = stops.filter((s) => s.skipped).length;
  const spent = money(spentOf(trip));
  const road = (
    <ol className="trip-road" aria-label="The steps of this job">
      {stops.map((s, i) => (
        <Stop key={s.id} s={s} i={i} trip={trip} past={past} open={open.has(s.id)} onOpen={(on) => toggle(s.id, on)} onRedo={!past && state === "done" ? () => setRedoing(i) : undefined} />
      ))}
    </ol>
  );
  return (
    <div className="trip">
      {state === "done" ? (
        <details className="trip-fold" onToggle={(e) => e.currentTarget.open && e.currentTarget.scrollIntoView({ block: "nearest", behavior: "smooth" })}>
          <summary>
            <Icon d={I.trip} size={20} />
            <div className="trip-line">
              <h4>How it was done</h4>
              <span>
                {stopsOf(stops.length)}
                {skipped > 0 && `, ${skipped} skipped`}, {spent}
              </span>
            </div>
            <Icon d={I.down} size={18} />
          </summary>
          {road}
        </details>
      ) : past ? (
        <>
          {road}
          {spentOf(trip) > 0 && <p className="fine">{spent} spent</p>}
        </>
      ) : (
        <>
          <Now
            trip={trip}
            trouble={trouble}
            waiting={!!told}
            onStop={() => {
              setTold("stop");
              acts.tell(msgId, { do: "stop" });
            }}
            onCarryOn={() => acts.start(msgId, true)}
          />
          {!bar && isStuck(trip, trouble) && <TripAsks msgId={msgId} trip={trip} trouble={trouble} acts={acts} />}
          {road}
        </>
      )}
      {redoing !== null && state === "done" && (
        <RedoSheet
          trip={trip}
          i={redoing}
          first={notes.current[redoing] ?? ""}
          onNote={(note) => (notes.current[redoing] = note)}
          onRedo={(note, all) => {
            setRedoing(null);
            acts.redo(msgId, redoing, note, all);
          }}
          onClose={() => setRedoing(null)}
        />
      )}
    </div>
  );
}
