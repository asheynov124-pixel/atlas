"use client";

import { useRef, useState } from "react";
import { gist } from "@/lib/front";
import { CAPS, DEFAULT_CAP, GOAL_WORDS, SAY_WORDS, checking, dayName, leftOf, perMonth, sortGoals, whereGoal, type Every, type Goal, type Way } from "@/lib/goals";
import { blankIn } from "@/lib/ideas";
import { money } from "@/lib/spend";
import { I, Icon } from "./Figures";
import { Markdown, Sources } from "./Markdown";
import { Sheet } from "./Sheet";
import type { Goals } from "./useGoals";

// What you've handed over: the page with all of it, and the page of each one.

/** Things to hand over, with their blanks in square brackets. */
export const HAND: { title: string; text: string }[] = [
  { title: "Buy at the right time", text: "I need a new [thing] by [date]. Narrow it down to three, track what they cost, and tell me when to buy." },
  { title: "Get us there for less", text: "Get us to [place] in [month] for under [budget] each, and have a plan for the trip ready." },
  { title: "Keep me current", text: "Keep me current on [topic]. Once a week, only what changed and why it matters." },
  { title: "Teach me, a bit a week", text: "Get me good at [subject] by [date]. One short lesson a week that builds on the last." },
];

const EVERY: Record<Every, string> = { day: "Every day", week: "Every week" };
const cents = (usd: number) => (usd < 1 ? `${Math.round(usd * 100)}¢` : `$${usd.toFixed(2)}`);

/** How often, and the most it can spend. The same before it starts and after. */
function Dials({ every, cap, onEvery, onCap }: { every: Every; cap: number; onEvery: (e: Every) => void; onCap: (n: number) => void }) {
  return (
    <>
      <div className="goal-dial">
        <b>How often it checks</b>
        <div className="seg" role="group" aria-label="How often it checks">
          {(["day", "week"] as const).map((e) => (
            <button key={e} aria-pressed={e === every} onClick={() => onEvery(e)}>
              {EVERY[e]}
            </button>
          ))}
        </div>
      </div>
      <div className="goal-dial">
        <b>The most it can spend a month</b>
        <div className="seg" role="group" aria-label="The most it can spend a month">
          {CAPS.map((n) => (
            <button key={n} aria-pressed={n === cap} onClick={() => onCap(n)}>
              ${n}
            </button>
          ))}
        </div>
        <small>Checks usually come to about {cents(perMonth(every))} a month. At the limit it rests until next month, unless you raise it.</small>
      </div>
    </>
  );
}

function Plan({ way, limit }: { way: Pick<Way, "every" | "watch" | "tell" | "limit">; limit?: boolean }) {
  return (
    <dl className="goal-plan">
      <div>
        <dt>{EVERY[way.every]}</dt>
        <dd>{way.watch}</dd>
      </div>
      <div>
        <dt>You’ll hear</dt>
        <dd>{way.tell}</dd>
      </div>
      {limit && way.limit && (
        <div>
          <dt>Can’t do</dt>
          <dd>{way.limit}</dd>
        </div>
      )}
    </dl>
  );
}

/** How it will be handled, to look over before it starts. */
function HandOver({ goals }: { goals: Goals }) {
  const d = goals.draft!;
  const [every, setEvery] = useState<Every>();
  const [cap, setCap] = useState(DEFAULT_CAP);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const way = d.way && { ...d.way, every: every ?? d.way.every };
  return (
    <section className="goal-new" aria-label="What you’re handing over">
      <p className="bubble">{d.goal}</p>
      {way ? (
        <div className="goal-card">
          <h2>Here’s how I’ll handle it</h2>
          <Plan way={way} limit />
          {way.ask && (
            <label className="goal-ask">
              <b>{way.ask}</b>
              <input value={said} onChange={(e) => setSaid(e.target.value)} maxLength={SAY_WORDS} placeholder="You can leave this blank" />
            </label>
          )}
          <Dials every={way.every} cap={cap} onEvery={setEvery} onCap={setCap} />
          {d.error && <p className="err">{d.error}</p>}
          <div className="acts">
            <button
              className="btn go"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void goals.start(cap, way, way.ask && said.trim() ? `${way.ask} ${said.trim()}` : "").then(() => setBusy(false));
              }}
            >
              Start
            </button>
            <button className="btn" disabled={busy} onClick={goals.drop}>
              Not now
            </button>
          </div>
          <p className="fine">Goals are kept on the server, where it can read them while you’re away. Leave out client names and facts.</p>
        </div>
      ) : d.error ? (
        <div className="goal-card">
          <p className="err">{d.error}</p>
          <div className="acts">
            <button className="btn" onClick={goals.drop}>
              OK
            </button>
          </div>
        </div>
      ) : (
        <p className="goal-live" role="status">
          <i className="ring" />
          Working out how to handle it…
          <button className="txt" onClick={goals.drop}>
            Cancel
          </button>
        </p>
      )}
    </section>
  );
}

/** Something only you can decide. */
function Needs({ g, name, onSay, onOpen }: { g: Goal; name?: boolean; onSay: (text: string) => void; onOpen?: () => void }) {
  const n = g.need!;
  return (
    <article className="goal-need">
      {name && <small>{g.name}</small>}
      <h3>{n.title}</h3>
      {n.text && <p>{n.text}</p>}
      <div className="acts">
        {n.choices.map((c, i) => (
          <button key={c} className={i ? "btn" : "btn go"} onClick={() => onSay(`${n.title} ${c}`)}>
            {c}
          </button>
        ))}
        {onOpen && (
          <button className="btn bare" onClick={onOpen}>
            {n.choices.length ? "Read more" : "Answer"}
          </button>
        )}
      </div>
    </article>
  );
}

function List({ title, list, onOpen }: { title: string; list: Goal[]; onOpen: (id: string) => void }) {
  if (!list.length) return null;
  return (
    <section>
      <h2 className="goal-cap">{title}</h2>
      <ul className="goal-list">
        {list.map((g) => {
          const news = g.did.find((d) => d.found === "changed");
          return (
            <li key={g.id}>
              <button onClick={() => onOpen(g.id)}>
                <span>
                  <b>{g.name}</b>
                  {news && <small className="goal-news">{gist(news.text, 120)}</small>}
                  <small>
                    {checking(g) && <i className="ring" />}
                    {whereGoal(g)}
                  </small>
                </span>
                <Icon d={I.into} size={17} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type Props = {
  goals: Goals;
  notes: string; // what you've said about yourself
  room: () => boolean; // within today's limit
  onOpen: (id: string) => void;
  onToast: (text: string) => void;
  children?: React.ReactNode; // the answers you've kept
};

export function OnItView({ goals, notes, room, onOpen, onToast, children }: Props) {
  const [text, setText] = useState("");
  const [from, setFrom] = useState(""); // the example it began as
  const box = useRef<HTMLTextAreaElement>(null);
  const list = sortGoals(goals.list);
  const needs = list.filter((g) => g.need);
  const on = list.filter((g) => g.state === "on");
  const off = list.filter((g) => g.state !== "on");
  const pick = (a: number, b: number) => (box.current?.focus(), box.current?.setSelectionRange(a, b));
  function send() {
    const goal = text.trim();
    if (!goal) return;
    const left = blankIn(text, from);
    if (left) {
      onToast(`Fill in “${text.slice(left[0] + 1, left[1] - 1)}” first.`);
      return pick(...left);
    }
    if (!room()) return;
    goals.plan(goal, notes);
    setText("");
    setFrom("");
  }
  const say = (g: Goal, words: string) => void goals.tell(g.id, { do: "say", text: words }).then((ok) => ok && onToast(`Noted. It counts from the next check, ${dayName(g.next)}.`));

  return (
    <div className="kept onit">
      {goals.draft ? (
        <HandOver key={goals.draft.id} goals={goals} />
      ) : (
        <form
          className="goal-box"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            ref={box}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || window.matchMedia("(pointer: coarse)").matches) return;
              e.preventDefault();
              send();
            }}
            maxLength={GOAL_WORDS}
            rows={text.length > 70 ? 4 : 2}
            placeholder="What should I take care of?"
            aria-label="What should I take care of?"
          />
          <button className="btn go send round" type="submit" aria-label="Hand it over" disabled={!text.trim()}>
            <Icon d={I.send} />
          </button>
        </form>
      )}

      {goals.trouble && <p className="err">{goals.trouble}</p>}

      {needs.length > 0 && (
        <section>
          <h2 className="goal-cap">Needs you</h2>
          <div className="goal-needs">
            {needs.map((g) => (
              <Needs key={g.id} g={g} name onSay={(t) => say(g, t)} onOpen={() => onOpen(g.id)} />
            ))}
          </div>
        </section>
      )}

      <List title="Under way" list={on} onOpen={onOpen} />

      {!goals.list.length && !goals.draft && (
        <section>
          <p className="kept-intro">Say what you want to happen. Wayfold makes a plan, checks on it each day or week while you’re away, and comes back when there’s news or something to decide.</p>
          <ul className="goal-hand">
            {HAND.map((h) => (
              <li key={h.title}>
                <button
                  className="idea"
                  onClick={() => {
                    const was = text;
                    if (was.trim() && was !== from) return onToast("Clear what you’ve written first.");
                    setText(h.text);
                    setFrom(h.text);
                    requestAnimationFrame(() => pick(h.text.indexOf("["), h.text.indexOf("]") + 1));
                  }}
                >
                  <b>{h.title}</b>
                  <span>
                    {h.text.split(/(\[[^\]]+\])/).map((t, i) => (i % 2 ? <mark key={i}>{t.slice(1, -1)}</mark> : t))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <List title="Finished or paused" list={off} onOpen={onOpen} />
      {children}
      <p className="fine">Keep this to news and general topics: no client names or facts.</p>
    </div>
  );
}

const FOUND = { changed: "", same: "Nothing new", trouble: "Couldn’t check" };

/** One goal: where it stands, what it needs, and everything it has done. */
export function GoalPage({ g, goals, onGone, onToast }: { g: Goal; goals: Goals; onGone: () => void; onToast: (text: string) => void }) {
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const on = g.state === "on";
  const tell = async (o: Parameters<Goals["tell"]>[1]) => {
    setBusy(true);
    const ok = await goals.tell(g.id, o);
    setBusy(false);
    return ok;
  };
  const say = async (words: string) => {
    if (!(await tell({ do: "say", text: words }))) return;
    setText("");
    onToast(on ? `Noted. It counts from the next check, ${dayName(g.next)}.` : "Noted.");
  };
  const did = all ? g.did : g.did.slice(0, 5);
  return (
    <div className="kept onit goal">
      <p className="goal-live" role="status">
        {checking(g) && <i className="ring" />}
        {whereGoal(g)}
        {on && !checking(g) && g.why !== "limit" && (
          <button className="txt" disabled={busy} onClick={() => void tell({ do: "check" })}>
            Check now
          </button>
        )}
      </p>
      {goals.trouble && <p className="err">{goals.trouble}</p>}
      {g.need && <Needs g={g} onSay={(t) => void say(t)} />}

      {g.answer ? (
        <section className="goal-card">
          <small>Where it stands{g.checked ? `, checked ${dayName(g.checked)}` : ""}</small>
          <div className="prose">
            <Markdown text={g.answer} />
          </div>
          <Sources list={g.sources} label="Pages it found" />
        </section>
      ) : (
        <section className="goal-card">
          <small>What you asked for</small>
          <p>{g.goal}</p>
        </section>
      )}

      {g.state !== "done" && (
        <form
          className="goal-box"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) void say(text.trim());
          }}
        >
          <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={SAY_WORDS} rows={text.length > 60 ? 3 : 1} placeholder={g.need ? "Or answer in your own words" : "Tell it something that matters"} aria-label="Tell it something" />
          <button className="btn go send round" type="submit" aria-label="Tell it" disabled={!text.trim() || busy}>
            <Icon d={I.send} />
          </button>
        </form>
      )}

      {g.did.length > 0 && (
        <section>
          <h2 className="goal-cap">What it did</h2>
          <ol className="goal-did">
            {did.map((d) => (
              <li key={d.id} className={d.found}>
                <time>{dayName(d.at)}</time>
                <p>{d.found === "changed" ? d.text : `${FOUND[d.found]}${d.found === "trouble" && d.text ? `. ${d.text}` : ""}`}</p>
              </li>
            ))}
          </ol>
          {g.did.length > 5 && (
            <button className="txt" onClick={() => setAll(!all)} aria-expanded={all}>
              {all ? "Show less" : `Show all ${g.did.length}`}
            </button>
          )}
        </section>
      )}

      <section>
        <h2 className="goal-cap">How it’s handled</h2>
        <div className="goal-card">
          {g.answer && <p>“{g.goal}”</p>}
          <Plan way={g} limit />
          {g.said.length > 0 && (
            <div className="goal-said">
              <b>What you’ve told it</b>
              <ul>
                {g.said.map((s) => (
                  <li key={s.at}>{s.text}</li>
                ))}
              </ul>
            </div>
          )}
          {g.state !== "done" && <Dials every={g.every} cap={g.cap} onEvery={(every) => void tell({ do: "every", every })} onCap={(cap) => void tell({ do: "cap", cap })} />}
          <p className="fine">
            Spent {money(g.cap - leftOf(g))} this month, {money(g.total)} in all.
          </p>
        </div>
      </section>

      <div className="acts">
        {on ? (
          <>
            <button className="btn" disabled={busy} onClick={() => void tell({ do: "pause" })}>
              Pause
            </button>
            <button className="btn" disabled={busy} onClick={() => void tell({ do: "done" })}>
              It’s finished
            </button>
          </>
        ) : (
          <button className="btn go" disabled={busy} onClick={() => void tell({ do: "go" })}>
            {g.state === "done" ? "Start it again" : "Carry on"}
          </button>
        )}
        <button className="btn" disabled={busy} onClick={() => setSure(true)}>
          Delete
        </button>
      </div>
      {sure && (
        <Sheet title={`Delete “${g.name}”?`} onClose={() => setSure(false)}>
          <p>It stops, and everything it found goes. This can’t be undone.</p>
          <button
            className="btn go wide"
            onClick={() => {
              setSure(false);
              onGone();
              void goals.tell(g.id, { do: "remove" });
            }}
          >
            Delete
          </button>
        </Sheet>
      )}
    </div>
  );
}
