"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { AGENTS, COUNCIL, CREW, type AgentId, type Pick } from "@/lib/crew";
import { gist, sameSubject, stories, type Face, type Story } from "@/lib/front";
import { guess, missing } from "@/lib/guess";
import { ASKS, ideasFor, type Idea, type Kind } from "@/lib/ideas";
import { snippetOf, whenShort } from "@/lib/lists";
import { current, type Chat } from "@/lib/store";
import { Composer, type BoxProps } from "./Composer";
import { Figure, I, Icon } from "./Figures";
import { Light } from "./Light";
import { touch, type Shared } from "./Pane";

const OPEN: Record<Story["kind"], string> = { asks: "Choose what to do", changed: "See what changed", back: "Read it", going: "See how it’s going" };
const CHANGED = "An answer you kept has changed";
const RECENT = 3;
const FIRST = 6; // kinds of help a phone shows before you ask for the rest

const curly = (t: string) => t.replaceAll("'", "’");
const listOf = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);
const chatOf = (s?: Story) => (s && "chat" in s.to ? s.to.chat : undefined);

function greeting(name: string): string {
  const h = new Date().getHours();
  return `Good ${h < 5 || h >= 18 ? "evening" : h < 12 ? "morning" : "afternoon"}${name ? `, ${name}` : ""}`;
}

/** The chats you were last in, one for each conversation, without those the news is about. */
function recentOf(chats: Chat[], told: Set<string | undefined>): Chat[] {
  const roots = new Set<string>();
  return [...chats].sort((a, b) => b.updatedAt - a.updatedAt).filter((c) => current(c.messages).length && !told.has(c.id) && !roots.has(c.rootId) && roots.add(c.rootId)).slice(0, RECENT);
}

const LABEL = (k: Kind) => (k === "three" ? "Three takes" : k === "trip" ? "Bigger job" : AGENTS[k].name);

/** An idea read out loud: the colour that marks a blank can't be heard. */
const heardAs = (i: Idea) => `${i.title}. ${LABEL(i.for)}. ${i.text.replace(/\[([^\]]+)\]/g, "(blank: $1)")}`;

/** An idea's words, with its blanks standing out. */
const Blanks = ({ text }: { text: string }) => text.split(/(\[[^\]]+\])/).map((t, i) => (i % 2 ? <mark key={i}>{t.slice(1, -1)}</mark> : t));

type Props = {
  sh: Shared;
  second?: boolean; // opened beside another: just the question and the box
  header: ReactNode;
  box: BoxProps;
  waiting: boolean; // chats are still loading
  pick: Pick;
  onPick: (p: Pick) => void;
  tripping: boolean;
  onTrip: () => void;
  three: boolean;
  onThree: () => void;
  onIdea: (i: Idea) => void; // fills the box, and picks who it's for
  onSkills: () => void;
  files: boolean;
  ready: boolean;
  onFile: () => void;
  onSend: (as?: AgentId, marks?: [number, number][]) => void;
  onOpen: (chat: string) => void;
  onKept: () => void;
  onGoal: (id: string) => void;
  onChats: () => void;
};

/** The front page: somewhere to write, the kinds of help, things to ask, and the chats you were in. What you write lights up whoever should answer. */
export function Home(p: Props) {
  const { sh, pick, tripping, three, waiting, second } = p;
  const { draft, box } = p.box;
  const [choosing, setChoosing] = useState(false); // you asked to see every kind again
  const [more, setMore] = useState(false); // every kind of help, on a phone
  const [turn, setTurn] = useState(0); // how often you asked for other ideas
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
  const picked: Kind | undefined = tripping ? "trip" : three ? "three" : auto ? undefined : pick;

  const gone = useMemo(() => (draft && !tripping ? missing(draft, p.files) : null), [draft, p.files, tripping]);
  const before = useMemo(() => (judging && draft.length > 12 ? sameSubject(draft, sh.chats) : undefined), [judging, draft, sh.chats]);
  const { news, recent } = useMemo(() => {
    if (second) return { news: [], recent: [] }; // the first screen has them
    try {
      const news = stories(sh.chats, sh.kept, sh.trips.live, sh.aside, Date.now(), sh.goals.list);
      return { news, recent: recentOf(sh.chats, new Set(news.map(chatOf))) };
    } catch (e) {
      console.error("The news couldn't be read", e); // whatever is wrong with an old chat, you can still write
      return { news: [], recent: [] };
    }
  }, [second, sh.chats, sh.kept, sh.trips.live, sh.aside, sh.goals.list]);
  // Not until the chats are in: the server can't know what time it is where you are.
  const ideas = useMemo(() => (waiting ? [] : ideasFor(picked, turn)), [waiting, picked, turn]);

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
  const says = !draft && (auto || touch()) ? "" : sure ? `${name} will answer.` : lean ? `Probably ${AGENTS[lean].name}. Wayfold picks when you send.` : pair ? `${listOf(pair.map((x) => AGENTS[x].name))} could both take this. Wayfold picks when you send.` : "";
  const tells = gone ? ` The ${gone} isn’t here yet.` : before ? ` You have a chat called ${before.title}.` : "";
  const [heard, setHeard] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setHeard(says + tells), 900);
    return () => clearTimeout(t);
  }, [says, tells]);

  const write = () => !touch() && box.current?.focus(); // on a phone that would bring up the keyboard
  function take(id: Pick) {
    setChoosing(false);
    p.onPick(id);
    write();
  }
  function everyone() {
    setChoosing(true);
    p.onPick("auto");
    if (touch()) next.current = ".kinds h2";
    else write();
  }
  function use(i: Idea) {
    // At once, still inside your press: a phone only brings up its keyboard then.
    flushSync(() => {
      setChoosing(false);
      p.onIdea(i);
    });
    page.current?.scrollTo({ top: 0 });
    // The cursor over the first blank, so what you type takes its place.
    const at = i.text.indexOf("[");
    box.current?.focus();
    box.current?.setSelectionRange(at < 0 ? i.text.length : at, at < 0 ? i.text.length : i.text.indexOf("]", at) + 1);
  }
  const send = () => p.onSend(auto ? sure : undefined, sure ? marks : undefined);
  function putAside(s: Story) {
    sh.setAside(s.key);
    next.current = "h1";
    sh.setToast({ text: `Set aside. It’s still in ${"chat" in s.to ? "Chats" : "On it"}.`, undo: () => sh.bringBack(s.key) });
  }
  function go(s: Story) {
    sh.setAside(s.key);
    if ("chat" in s.to) p.onOpen(s.to.chat);
    else if ("goal" in s.to) p.onGoal(s.to.goal);
    else p.onKept();
  }

  // One line inside the box, so nothing under it moves. What's missing comes first, then a chat you had about
  // this, then who will answer. What you picked yourself is on the button already.
  const note = gone ? (
    <>
      The {gone} isn’t here yet. Paste it or{" "}
      <button className="txt" onClick={p.onFile}>
        add it
      </button>
    </>
  ) : before ? (
    <>
      You have a chat on this<span className="why">: “{gist(before.title, 28)}”</span>.{" "}
      <button className="txt" onClick={() => p.onOpen(before.id)}>
        Open it
      </button>
    </>
  ) : tripping || three || !auto ? undefined : sure || lean ? (
    <>
      {sure ? <>{name} will answer{words.length > 0 && <span className="why">, because you wrote {listOf(words)}</span>}.</> : `Probably ${AGENTS[lean!].name}.`}{" "}
      <button className="txt" onClick={everyone}>
        Change
      </button>
    </>
  ) : pair ? (
    <>
      {pair.map((x) => AGENTS[x].name).join(" or ")}.<span className="why"> Wayfold picks when you send.</span>{" "}
      <button className="txt" onClick={pair.includes("milo") ? p.onThree : everyone}>
        {pair.includes("milo") ? "Get three takes" : "Choose"}
      </button>
    </>
  ) : choosing ? (
    <>
      Pick a kind of help below<span className="why">, or leave it to Wayfold</span>.
    </>
  ) : undefined;

  // The first of what's new is said in the sky, under your name. Any other comes after the ideas.
  const top = news[0];
  const whatsNew = news.length > 1 && (
    <section>
      <h2>Also new</h2>
      <ul className="news">
        {news.slice(1).map((s) => (
          <li key={s.key} data-chat={chatOf(s)}>
            <button className="open" onClick={() => go(s)}>
              <b>{s.kind === "changed" ? CHANGED : s.title}</b>
              <small>{s.kind === "changed" ? `${s.title} You asked: “${s.note}”` : curly(s.note)}</small>
              <span>{OPEN[s.kind]}</span>
            </button>
            <button className="ib" aria-label={`Set aside: ${s.title}`} title="Set aside" onClick={() => putAside(s)}>
              <Icon d={I.close} size={16} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
  const chosen = !!sure || three || tripping;
  // Whoever is lit has to be in sight.
  const all = more || three || tripping || choosing || [face, ...maybe].some((x) => CREW.findIndex((a) => a.id === x) >= FIRST);
  const kind = (who: Face, label: string, does: string, onTake: () => void) => {
    const on = who === face && chosen;
    const could = maybe.includes(who) || (three && COUNCIL.some((x) => x === who));
    return (
      <li key={who} className={`c-${who}${on ? " on" : could ? " could" : ""}`}>
        <button aria-pressed={on} title={does} onClick={on && !(judging && sure) ? () => take("auto") : onTake}>
          <Figure who={who} size={24} />
          <span>{label}</span>
        </button>
      </li>
    );
  };

  return (
    <div className="home">
      {p.header}
      <div ref={page} className="scroll">
        <div className="sky">
          <Light />
          <div className="sky-in hello">
            <h1 className="sky-name" tabIndex={-1}>
              {second ? "What can I help with?" : waiting ? "\u00a0" : greeting(sh.name)}
            </h1>
            {!second &&
              (top ? (
                <div className={`top-news${top.kind === "asks" ? " asks" : ""}`} data-chat={chatOf(top)}>
                  <button className="open" onClick={() => go(top)} title={OPEN[top.kind]}>
                    <span>
                      <b>{top.kind === "changed" ? CHANGED : top.title}</b> <i>{top.kind === "changed" ? top.title : curly(top.note)}</i>
                    </span>
                    <Icon d={I.into} size={16} />
                  </button>
                  <button className="ib" aria-label={`Set aside: ${top.title}`} title="Set aside" onClick={() => putAside(top)}>
                    <Icon d={I.close} size={16} />
                  </button>
                </div>
              ) : (
                <p className="sky-say">What can I help with?</p>
              ))}
          </div>
        </div>
        <div className="home-in">
          <div>
            <Composer {...p.box} face={face} who={sure ?? "auto"} told={three || tripping} holder={picked ? ASKS[picked] : "Ask anything, or describe an app"} marks={marks} note={note} say={tripping ? "Make the plan" : three ? "Ask all three" : "Send"} ready={p.ready} onFocus={keep} onSend={send} />
          </div>

          {(!second || choosing) && (
            <section className="kinds">
              <div className="head">
                <h2 tabIndex={-1}>What kind of help?</h2>
                {!all && (
                  <button className="txt few" onClick={() => ((next.current = `.kinds li:nth-child(${FIRST + 1}) button`), setMore(true))}>
                    Show all
                  </button>
                )}
              </div>
              <ul className={`${all ? "all" : ""}${chosen || maybe.length ? " judged" : ""}`}>
                {CREW.map((a) => kind(a.id, a.name, a.does, () => take(a.id)))}
                {kind("three", "Three takes", "Research, Write and Second opinion each answer, then one verdict.", p.onThree)}
                {kind("trip", "Bigger job", "Several steps, done in turn while you’re away. You approve the plan first.", p.onTrip)}
                {p.box.hasSkills && (
                  <li className="c-skill">
                    <button title="Your own ways of working" onClick={p.onSkills}>
                      <Figure who="skill" size={24} />
                      <span>Skills</span>
                    </button>
                  </li>
                )}
              </ul>
            </section>
          )}

          {!second && ideas.length > 0 && (
            <section className="ideas">
              <div className="head">
                <h2>{picked ? LABEL(picked) : "Try one of these"}</h2>
                {!picked && (
                  <button className="txt" onClick={() => setTurn(turn + 1)}>
                    More ideas
                  </button>
                )}
              </div>
              {picked && <p>{picked === "three" ? "Three separate answers, then one verdict." : picked === "trip" ? "Several steps, done in turn while you’re away. You approve the plan first." : AGENTS[picked].does}</p>}
              <ul key={`${picked}${turn}`}>
                {ideas.map((i) => (
                  <li key={i.title}>
                    <button className={`idea c-${i.for}`} aria-label={heardAs(i)} onClick={() => use(i)}>
                      <b>{i.title}</b>
                      <span>
                        <Blanks text={i.text} />
                      </span>
                      {!picked && <i>{LABEL(i.for)}</i>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {whatsNew}

          {recent.length > 0 && (
            <section className="recent">
              <div className="head">
                <h2>Recent chats</h2>
                <button className="txt" onClick={p.onChats}>
                  See all
                </button>
              </div>
              <ul>
                {recent.map((c) => (
                  <li key={c.id} data-chat={c.id}>
                    <button onClick={() => p.onOpen(c.id)}>
                      <span>
                        <b>{c.title}</b>
                        <small>{gist(snippetOf(c), 90)}</small>
                      </span>
                      <time>{whenShort(c.updatedAt)}</time>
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
