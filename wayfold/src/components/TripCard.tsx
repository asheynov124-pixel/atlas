"use client";

import { useState } from "react";
import { AGENTS, CREW, type AgentId } from "@/lib/crew";
import { money } from "@/lib/spend";
import { CAPS, MOST_STOPS, TASK_MAX, spentOf, usualCost, whereIs, type Order, type Trip, type TripStop } from "@/lib/trips";
import { Figure, I, Icon } from "./Figures";
import { Leaves } from "./Leaves";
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
        A trip like this usually costs {dollars(usual[0])} to {dollars(usual[1])}. If it reaches your limit, it pauses and asks.
        {trip.cap < usual[0] && " This limit will probably pause it before it's done."}
      </small>
    </div>
  );
}

/** What a trip that can't go on by itself is waiting for. Under the message box's place when it's the latest thing said, otherwise in the chat. */
export function TripAsks({ msgId, trip, trouble, acts }: { msgId: string; trip: Trip; trouble?: string; acts: TripActs }) {
  const [asked, setAsked] = useState(""); // what you last told it, until something comes of it
  const { cap, why } = trip;
  const now = `${trip.leg}:${trip.read}`;
  const waiting = asked === now && !trouble;
  const spent = spentOf(trip);
  const more = CAPS.find((c) => c > cap) ?? cap * 2;
  const tell = (order: Order) => {
    setAsked(now);
    acts.tell(msgId, order);
  };
  if (trouble === GONE)
    return (
      <div className="trip-ask">
        <b>Wayfold isn&apos;t holding this trip any more.</b>
        <span>If another of your devices picked it up, it arrives here with the next sync. Otherwise you can carry on from the last finished stop.</span>
        <div className="acts">
          <button className="btn dark" onClick={() => acts.start(msgId, true)}>
            Carry on from here
          </button>
        </div>
      </div>
    );
  return (
    <div className="trip-ask">
      <b>{why === "limit" ? `They’ve come to your ${dollars(cap)} limit.` : "They need you."}</b>
      <span>{why === "limit" ? `${money(spent)} spent so far. Everything done is kept.` : trip.said}</span>
      <div className="acts">
        {why === "limit" ? (
          <button className="btn dark" disabled={waiting} onClick={() => tell({ do: "go", cap: more, paid: spent })}>
            Go up to {dollars(more)}
          </button>
        ) : (
          <>
            <button className="btn dark" disabled={waiting} onClick={() => tell({ do: "go", cap, paid: spent })}>
              Try again
            </button>
            <button className="btn dark" disabled={waiting} onClick={() => tell({ do: "skip" })}>
              Skip this stop
            </button>
          </>
        )}
        <button className="btn dark" disabled={waiting} onClick={() => tell({ do: "stop" })}>
          End the trip
        </button>
      </div>
      {trouble && <span>{trouble}</span>}
    </div>
  );
}

/** Whether a trip is stuck until you say something. */
export const isStuck = (t: Trip, trouble?: string) => t.state === "paused" || (t.state === "going" && trouble === GONE);

/** Change one stop before setting off. */
function StopSheet({ trip, i, onSave, onRemove, onMove, onClose }: { trip: Trip; i: number; onSave: (who: AgentId, task: string) => void; onRemove?: () => void; onMove: (by: -1 | 1) => void; onClose: () => void }) {
  const stop = trip.stops[i];
  const [who, setWho] = useState<AgentId>(stop?.who ?? "blip");
  const [task, setTask] = useState(stop?.task ?? "");
  return (
    <Sheet title={stop ? `Stop ${i + 1}` : "Add a stop"} onClose={onClose}>
      <form
        className="trip-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (task.trim()) onSave(who, task.trim());
        }}
      >
        <label>
          <b>Who does it</b>
          <select value={who} onChange={(e) => setWho(e.target.value as AgentId)}>
            {CREW.map((a) => (
              <option key={a.id} value={a.id}>
                {a.role}: {a.name}
              </option>
            ))}
          </select>
          <small>{AGENTS[who].does}</small>
        </label>
        <label>
          <b>What they do</b>
          <textarea rows={4} maxLength={TASK_MAX} value={task} onChange={(e) => setTask(e.target.value)} />
        </label>
        {stop && trip.stops.length > 1 && (
          <div className="pair">
            <button type="button" className="btn" disabled={i === 0} onClick={() => onMove(-1)}>
              Move earlier
            </button>
            <button type="button" className="btn" disabled={i === trip.stops.length - 1} onClick={() => onMove(1)}>
              Move later
            </button>
          </div>
        )}
        <button className="btn go wide" disabled={!task.trim()}>
          Save
        </button>
        {onRemove && (
          <button type="button" className="btn wide" onClick={onRemove}>
            Remove this stop
          </button>
        )}
      </form>
    </Sheet>
  );
}

function RedoSheet({ trip, i, onRedo, onClose }: { trip: Trip; i: number; onRedo: (note: string, all: boolean) => void; onClose: () => void }) {
  const [note, setNote] = useState("");
  const after = trip.stops.length - 1 - i;
  return (
    <Sheet title={`Redo stop ${i + 1}`} onClose={onClose}>
      <form className="trip-form" onSubmit={(e) => e.preventDefault()}>
        <label>
          <b>What should {AGENTS[trip.stops[i].who].name} change?</b>
          <textarea rows={3} maxLength={2000} value={note} placeholder="Leave it empty for a fresh try" onChange={(e) => setNote(e.target.value)} />
        </label>
        <button className="btn go wide" onClick={() => onRedo(note.trim(), false)}>
          {after ? "Redo it and update the result" : "Redo it"}
        </button>
        {after > 1 && (
          <button className="btn wide" onClick={() => onRedo(note.trim(), true)}>
            Redo it and every stop after it
          </button>
        )}
        <small>
          It can spend up to {dollars(trip.cap)}. This version stays in the chat as an earlier version.
        </small>
      </form>
    </Sheet>
  );
}

const stateOf = (s: TripStop, paused: boolean) =>
  s.skipped ? "Skipped" : s.state === "done" ? "Done" : s.state === "cut" ? "Cut short" : s.state === "going" ? (paused ? "Paused" : `${s.status || (s.text ? "Writing" : "Starting")}…`) : "";

/** A trip in a chat: the plan before it sets off, the road while it's under way, and each stop's work. */
export function TripCard({ msgId, trip: real, trouble, past, bar, acts }: Props) {
  const [editing, setEditing] = useState<number | null>(null);
  const [redoing, setRedoing] = useState<number | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [asked, setAsked] = useState(""); // what you last told it, until something comes of it
  // One the server no longer has isn't moving, whatever it last said.
  const trip: Trip = trouble === GONE && real.state === "going" ? { ...real, state: "paused" } : real;
  const { stops, cap, state } = trip;
  const planning = state === "plan" && !past;
  const spent = spentOf(trip);
  const change = (fn: (t: Trip) => Trip) => acts.change(msgId, fn);
  const setStops = (fn: (s: TripStop[]) => TripStop[]) => change((t) => ({ ...t, stops: fn(t.stops) }));
  const toggle = (id: string, on: boolean) =>
    setOpen((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  function onStop(i: number) {
    if (planning) return setEditing(i);
    toggle(stops[i].id, true);
    requestAnimationFrame(() => document.getElementById(`${msgId}-${stops[i].id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }
  const now = `${trip.leg}:${state}`;
  const tell = (order: Order) => {
    setAsked(now);
    acts.tell(msgId, order);
  };
  const waiting = asked === now && !trouble;

  return (
    <div className="trip">
      {!past && state === "going" && (
        <div className="trip-now">
          <div>
            <b>{trip.run ? whereIs(trip) : "Setting off"}</b>
            <small>{trouble ? trouble : trip.run ? "You can close Wayfold. They'll keep going." : "Keep Wayfold open for a moment."}</small>
          </div>
          {trip.run && (
            <button className="btn" disabled={waiting} onClick={() => tell({ do: "stop" })}>
              <Icon d={I.stop} size={17} />
              {waiting ? "Stopping…" : "Stop"}
            </button>
          )}
        </div>
      )}
      <Leaves trip={trip} onStop={onStop} verb={planning ? "Change" : "Open"} />

      {planning ? (
        <>
          <p className="note">Tap a stop to change who does it, or what they do.</p>
          <div className="acts">
            {stops.length < MOST_STOPS && (
              <button className="btn" onClick={() => setEditing(stops.length)}>
                <Icon d={I.plus} size={17} />
                Add a stop
              </button>
            )}
            <button className="btn" onClick={() => acts.replan(msgId)}>
              <Icon d={I.retry} size={17} />
              Plan again
            </button>
          </div>
          {/* The newest plan starts from the bar at the foot of the screen. An older one keeps its own button. */}
          {!bar && (
            <>
          <b>The most it can spend</b>
          <CapChoice trip={trip} onCap={(c) => change((t) => ({ ...t, cap: c }))} />
          <p className="fineprint">Wayfold&apos;s server can read a trip while it&apos;s under way. Leave out client names and facts, and anything else confidential.</p>
          {trip.said && <div className="err">{trip.said}</div>}
          <button className="btn go wide" onClick={() => acts.start(msgId)}>
            Start the trip
          </button>
            </>
          )}
        </>
      ) : (
        <>
          {!past && !bar && isStuck(trip, trouble) && <TripAsks msgId={msgId} trip={trip} trouble={trouble} acts={acts} />}
          {!past && state === "stopped" && (
            <div className="trip-now">
              <div>
                <b>You stopped this trip</b>
                <small>What they finished is below.</small>
              </div>
              <button className="btn go" onClick={() => acts.start(msgId, true)}>
                Carry on
              </button>
            </div>
          )}
          <div className="trip-work">
            {stops.map((s, i) => (s.state || s.skipped || past) && (
              <details key={s.id} id={`${msgId}-${s.id}`} className="card take" open={open.has(s.id)} onToggle={(e) => e.currentTarget.open !== open.has(s.id) && toggle(s.id, e.currentTarget.open)}>
                <summary className="who">
                  <Figure who={s.who} size={34} thinking={s.state === "going" && state === "going"} />
                  <span>
                    <b>
                      {i + 1}. {AGENTS[s.who].name}
                    </b>
                    <small>{stateOf(s, state === "paused") || AGENTS[s.who].role}</small>
                  </span>
                </summary>
                <div className="trip-task">{s.task}</div>
                {state === "done" && i === stops.length - 1 && !s.skipped ? (
                  <div className="note">This is the result above.</div>
                ) : (
                  s.text && (
                    <div className="prose">
                      <Markdown text={s.text} />
                      {s.state === "going" && state === "going" && <span className="caret" />}
                    </div>
                  )
                )}
                {s.sources && <Sources list={s.sources} />}
                {!past && state === "done" && (
                  <button className="btn" onClick={() => setRedoing(i)}>
                    <Icon d={I.retry} size={17} />
                    Redo this stop
                  </button>
                )}
              </details>
            ))}
          </div>
          <p className="trip-sum">
            {money(spent)} spent{state !== "done" && `, up to ${dollars(cap)}`}
          </p>
        </>
      )}

      {editing !== null && planning && (
        <StopSheet
          key={`${editing}-${stops[editing]?.id}`}
          trip={trip}
          i={editing}
          onSave={(who, task) => {
            setStops((list) => (list[editing] ? list.map((s, n) => (n === editing ? { ...s, who, task } : s)) : [...list, { id: `s${Date.now().toString(36)}`, who, task }]));
            setEditing(null);
          }}
          onRemove={
            stops[editing] && stops.length > 1
              ? () => {
                  setStops((list) => list.filter((_, n) => n !== editing));
                  setEditing(null);
                }
              : undefined
          }
          onMove={(by) => {
            setStops((list) => {
              const next = [...list];
              [next[editing], next[editing + by]] = [next[editing + by], next[editing]];
              return next;
            });
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {redoing !== null && state === "done" && (
        <RedoSheet
          trip={trip}
          i={redoing}
          onRedo={(note, all) => {
            const i = redoing;
            setRedoing(null);
            acts.redo(msgId, i, note, all);
          }}
          onClose={() => setRedoing(null)}
        />
      )}
    </div>
  );
}
