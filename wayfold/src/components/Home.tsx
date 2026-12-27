"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { AGENTS, COUNCIL, CREW, type AgentId, type Pick } from "@/lib/crew";
import { faceOf, sameSubject, stories, usualFor, type Story } from "@/lib/front";
import { guess, missing } from "@/lib/guess";
import { homeLine } from "@/lib/home-line";
import { Line } from "@/lib/line";
import { whenShort } from "@/lib/lists";
import { money } from "@/lib/spend";
import { Figure, Glyph, I, Icon } from "./Figures";
import { touch, type Shared } from "./Pane";

const STARTERS: AgentId[] = ["blip", "quill", "milo"];

const SHORT: Partial<Record<AgentId, string>> = { milo: "Opinion" }; // what fits on a phone's fold

const TALL = 1.24; // the line height in .write
const ROWS = [2, 3, 4, 5, 7]; // how many rows each size may take before the next one down
const WORD_ENDS = /[\s\u3000-\u9fff\uac00-\ud7af]$/; // Chinese, Japanese and Korean can break anywhere

/** The sizes your words can be set at here, largest first. */
function sizes(width: number): number[] {
  if (width >= 860) return [64, 54, 44, 35, 28, 22].map((n) => (n > 22 ? Math.round(n * Math.min(1.1, Math.max(0.66, width / 1148))) : n));
  return width >= 600 ? [54, 46, 38, 31, 25, 21] : width < 350 ? [27, 25, 23, 21, 19] : [38, 33, 28, 24, 21, 19];
}

/** What you typed, with the words that decided who answers marked. It sits behind the box, so the line can follow it. */
function Mirror({ text, marks }: { text: string; marks: [number, number][] }) {
  const out: ReactNode[] = [];
  let at = 0;
  for (const [a, b] of marks) {
    out.push(text.slice(at, a), <mark key={a}>{text.slice(a, b)}</mark>);
    at = b;
  }
  out.push(text.slice(at));
  return (
    <div className="mirror" aria-hidden="true">
      {out}
      {/\n$/.test(text) && "\u200b"}
    </div>
  );
}

const listOf = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

type Props = {
  sh: Shared;
  header: ReactNode;
  chips: ReactNode; // the files, skill and so on you've added
  roomy: boolean;
  width: number; // 0 until it has been measured
  waiting: boolean; // chats are still loading
  draft: string;
  onDraft: (v: string) => void;
  box: RefObject<HTMLTextAreaElement | null>;
  onKey: (e: React.KeyboardEvent<HTMLTextAreaElement>, send: () => void) => void;
  onPaste: (e: React.ClipboardEvent) => void;
  pick: Pick;
  onPick: (p: Pick) => void;
  tripping: boolean;
  onTrip: () => void;
  three: boolean;
  files: boolean;
  added: boolean; // something's in the message besides words
  ready: boolean;
  onPlus: () => void;
  onFile: () => void;
  onSend: (as?: AgentId, marks?: [number, number][]) => void;
  onOpen: (chat: string) => void;
  onKept: () => void;
};

/** The front page: what's new, seven people folded in a strip, and somewhere to write. What you write opens the strip to whoever should answer. */
export function Home(p: Props) {
  const { sh, draft, pick, tripping, three, roomy, box, width } = p;
  const [choosing, setChoosing] = useState(false); // you asked to see everyone again
  const [focused, setFocused] = useState(false);
  const [most, setMost] = useState(3); // how many stories fit
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const line = useRef<Line | null>(null);
  const folds = useRef<HTMLUListElement>(null);
  const news = useRef<HTMLDivElement>(null);
  const write = useRef<HTMLDivElement>(null);
  const fit = useRef({ text: "", width: 0, at: 0, n: 0 });
  const next = useRef(""); // where the cursor goes once the page has changed
  const was = useRef<{ key: string; at: Map<string, DOMRect> }>({ key: "", at: new Map() });

  const g = useMemo(() => guess(draft), [draft]);
  const auto = pick === "auto";
  const judging = auto && !choosing && !tripping && !three;
  const sure = !auto ? pick : judging && g.state === "sure" ? g.who : undefined;
  const lean = judging && g.state === "probably" ? g.who : undefined;
  const pair = three ? COUNCIL : judging && g.state === "either" && g.who && g.other ? [g.who, g.other] : undefined;
  const open: AgentId[] = sure ? [sure] : lean ? [lean] : (pair ?? []);
  const writing = focused || !!draft || !auto || tripping || three || p.added;
  const marks = auto && open.length && !three ? g.marks : [];
  const words = useMemo(() => [...new Set(marks.map(([a, b]) => draft.slice(a, b).trim()))].slice(0, 3), [draft, marks]);
  const holder = tripping ? "What should the crew get done?" : three ? "What should all three answer?" : sure && !auto ? `Ask ${AGENTS[sure].name}` : "What do you need?";

  const gone = useMemo(() => (draft && !tripping ? missing(draft, p.files) : null), [draft, p.files, tripping]);
  const before = useMemo(() => (judging && draft.length > 12 ? sameSubject(draft, sh.chats) : undefined), [judging, draft, sh.chats]);
  const front = useMemo(() => stories(sh.chats, sh.kept, sh.trips.live, sh.aside), [sh.chats, sh.kept, sh.trips.live, sh.aside]);
  const usual = useMemo(() => (sure ? usualFor(sure, sh.chats) : undefined), [sure, sh.chats]);
  const past = useMemo(() => (sure ? [...sh.chats].filter((c) => faceOf(c) === sure).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 2) : []), [sure, sh.chats]);

  // Start afresh once the box is empty again.
  useEffect(() => {
    if (!draft) setChoosing(false);
  }, [draft]);

  // Set your words as large as they'll go. Measured, and only between words, so nothing jumps under your typing.
  useLayoutEffect(() => {
    const el = write.current;
    const f = fit.current;
    if (!el || !width) return;
    const afresh = !draft || !f.text || width !== f.width || Math.abs(draft.length - f.text.length) > 3 || draft.length < f.n * 0.6;
    f.text = draft;
    if (!afresh && !WORD_ENDS.test(draft)) return;
    const all = sizes(width);
    let at = afresh ? 0 : f.at;
    for (; ; at++) {
      el.style.fontSize = `${all[at]}px`;
      if (at === all.length - 1 || Math.round(el.offsetHeight / (all[at] * TALL)) <= ROWS[at]) break;
    }
    fit.current = { text: draft, width, at, n: draft.length };
  }, [draft, width, holder]);

  // As many stories as fit whole, so nothing is cut off by the strip.
  useLayoutEffect(() => setMost(3), [front, width, p.waiting]);
  useLayoutEffect(() => {
    const el = news.current;
    if (el && most > 1 && el.scrollHeight > el.clientHeight + 1) setMost(most - 1);
  });

  const shape = `${sure ?? ""}|${lean ?? ""}|${pair ?? ""}|${writing}|${roomy}`;
  const now = useRef({ roomy, writing, open, sure: !!sure || three, three });
  now.current = { roomy, writing, open, sure: !!sure || three, three };

  // Settle the strip where it now belongs, sliding each fold from where it was, and pull the line across.
  useLayoutEffect(() => {
    const el = host.current;
    if (!el || !canvas.current || !width) return;
    line.current ??= new Line(canvas.current, el);
    const moved = was.current.key !== shape;
    const at = new Map<string, DOMRect>();
    for (const li of folds.current?.children ?? []) {
      if ((li as HTMLElement).hidden) continue;
      const id = (li as HTMLElement).dataset.fold!;
      const to = li.getBoundingClientRect();
      const from = was.current.at.get(id);
      at.set(id, to);
      const bg = li.querySelector(".bg");
      if (!moved || !bg?.animate || !was.current.key || !to.width || window.matchMedia("(prefers-reduced-motion: reduce)").matches) continue;
      bg.animate(from ? [{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})` }, { transform: "none" }] : [{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: "cubic-bezier(.2, .8, .25, 1)" });
    }
    was.current = { key: shape, at };
    const { d, key } = homeLine(el, now.current);
    line.current.to(d, key);
    // Messages from the app sit just above the strip.
    const app = el.closest<HTMLElement>(".app");
    if (app && !roomy && folds.current) app.style.setProperty("--strip", `${Math.round(app.getBoundingClientRect().bottom - folds.current.getBoundingClientRect().top)}px`);
    if (!next.current) return;
    const goal = el.querySelector<HTMLElement>(next.current);
    next.current = "";
    if (document.activeElement !== box.current) goal?.focus({ preventScroll: true });
  });

  // And again whenever something moves for another reason: the window, the fonts, the news being scrolled.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let frame = 0;
    const again = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!line.current) return;
        const { d, key } = homeLine(el, now.current);
        line.current.to(d, key, true);
      });
    };
    let tall = el.clientHeight;
    const watch = new ResizeObserver(() => {
      if (el.clientHeight !== tall) setMost(3);
      tall = el.clientHeight;
      again();
    });
    watch.observe(el);
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    dark.addEventListener("change", again);
    el.addEventListener("scroll", again, true);
    let here = true;
    void document.fonts?.ready.then(() => here && again());
    return () => {
      here = false;
      cancelAnimationFrame(frame);
      watch.disconnect();
      dark.removeEventListener("change", again);
      el.removeEventListener("scroll", again, true);
      line.current?.stop();
    };
  }, []);

  // Say who will answer, once you pause. Not on every letter.
  const says = !draft && (auto || touch()) ? "" : sure ? `${AGENTS[sure].name}, ${AGENTS[sure].role}, will answer.` : lean ? `Probably ${AGENTS[lean].name}. Wayfold decides when you send.` : pair && !three ? `${listOf(pair.map((x) => AGENTS[x].name))} could both take this. Wayfold decides when you send.` : "";
  const tells = gone ? ` The ${gone} isn't here yet.` : before ? " You asked about this before." : "";
  const [heard, setHeard] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setHeard(says + tells), 900);
    return () => clearTimeout(t);
  }, [says, tells]);

  function take(id: AgentId) {
    setChoosing(false);
    p.onPick(id);
    if (touch()) next.current = ".opened h2";
    else box.current?.focus();
  }
  function everyone() {
    setChoosing(true);
    p.onPick("auto");
    if (touch()) next.current = `[data-fold="${sure}"] button`;
    else box.current?.focus();
  }
  function putAside(s: Story) {
    sh.setAside(s.key);
    next.current = ".lead .story";
    sh.setToast({ text: `Set aside. It's still in ${s.kind === "changed" ? "Kept" : "Chats"}.`, undo: () => sh.bringBack(s.key) });
  }
  function go(s: Story) {
    sh.setAside(s.key);
    if ("chat" in s.to) p.onOpen(s.to.chat);
    else p.onKept();
  }
  const send = () => p.onSend(auto ? sure : undefined, sure && !three && !tripping ? marks : undefined);
  const label = tripping ? "Plan the trip" : three ? "Ask all three" : sure ? `Ask ${AGENTS[sure].name}` : "Send";

  // One row on a phone, whatever it says, so the strip below your thumb stays put.
  const hint = gone ? (
    <>
      The {gone} isn&apos;t here yet. Paste or{" "}
      <button className="txt" onClick={p.onFile}>
        add it
      </button>
    </>
  ) : before ? (
    <>
      You asked about this before.{" "}
      <button className="txt" onClick={() => p.onOpen(before.id)}>
        Carry on there?
      </button>
    </>
  ) : tripping ? (
    "You see the plan before anyone sets off."
  ) : three ? (
    "Three answers, then one verdict."
  ) : sure ? (
    !roomy && draft && AGENTS[sure].does
  ) : pair ? (
    `Either could take this. Tap one, or ${roomy ? "Wayfold decides when you send" : "just send"}.`
  ) : lean ? (
    `Probably ${AGENTS[lean].name}. Tap someone else if that's wrong.${roomy ? " Wayfold decides when you send." : ""}`
  ) : draft ? (
    "Tap someone, or Wayfold decides when you send."
  ) : (
    "Say it your way, or tap someone."
  );

  const opened = (id: AgentId) => {
    const a = AGENTS[id];
    return (
      <div className="opened">
        <div className="who">
          <Glyph who={id} />
          <div>
            <h2 tabIndex={-1}>{a.name}</h2>
            <p>
              {a.role}
              {words.length > 0 && <span className="from">, from {listOf(words.map((w) => `“${w}”`))}</span>}
            </p>
          </div>
          <button className="txt else" onClick={everyone}>
            <span className="full">Someone else</span>
            <span className="brief">Change</span>
          </button>
        </div>
        <div className="about">
          {!draft && <p className="says">“{a.hello.replaceAll("'", "’")}”</p>}
          <p className={draft ? "wide-only" : undefined}>
            {a.does}
            {usual !== undefined && <> For you, that usually costs {usual < 0.01 ? "under 1¢" : `about ${money(usual)}`} an answer.</>}
          </p>
          {!draft && (
            <ul className="tries">
              <li>
                <button
                  onClick={() => {
                    p.onDraft(a.example);
                    if (!touch()) box.current?.focus();
                  }}
                >
                  <small>Try</small>
                  <b>{a.example}</b>
                </button>
              </li>
              {past.map((c) => (
                <li key={c.id}>
                  <button onClick={() => p.onOpen(c.id)}>
                    <small>{whenShort(c.updatedAt)}</small>
                    <b>{c.title}</b>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  };

  return (
    <div ref={host} className={`desk ${writing ? "writing" : "rest"}${sure ? ` sure c-${sure}` : ""}`}>
      <canvas ref={canvas} aria-hidden="true" />
      {p.header}
      <div className="cover">
        <div ref={write} className="write">
          <Mirror text={draft || holder} marks={marks} />
          <textarea
            ref={box}
            value={draft}
            placeholder={holder}
            aria-label="Message"
            rows={1}
            onChange={(e) => p.onDraft(e.target.value)}
            onKeyDown={(e) => p.onKey(e, send)}
            onPaste={p.onPaste}
            onFocus={() => touch() && setFocused(true)}
            onBlur={() => setTimeout(() => document.activeElement !== box.current && setFocused(false), 180)}
          />
        </div>
        <div className="chips">{p.chips}</div>
      </div>
      <div className="act">
        {writing && <p className="hint">{hint}</p>}
        <div className="act-row">
          <button className="ib quiet-ib" aria-label="Add to your message" onClick={p.onPlus}>
            <Icon d={I.plus} size={22} />
          </button>
          {!writing && (roomy || !width) && (
            <button className="txt wide-act" onClick={p.onTrip}>
              Send the crew on a trip
            </button>
          )}
          {(writing || roomy || !width) && (
            <button className="btn go send" onClick={send} aria-label={label === "Send" ? "Send" : `Send: ${label}`} disabled={!p.ready}>
              {label}
            </button>
          )}
        </div>
      </div>
      {!writing && (
        <div ref={news} className="news">
          {!p.waiting && (
            <>
              {front.length ? (
                <ul>
                  {front.slice(0, most).map((s, i) => (
                    <li key={s.key} className={i === 0 ? "lead" : undefined}>
                      <button className="story" onClick={() => go(s)}>
                        <Figure who={s.who} size={32} />
                        <span>
                          <b>{s.title}</b>
                          <small>{s.note}</small>
                        </span>
                      </button>
                      {i === 0 && s.why && (
                        <div className="why">
                          <p>{s.why}.</p>
                          <button className="txt" onClick={() => putAside(s)}>
                            Set aside
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <>
                  <p className="intro">Write it however it comes to you. Wayfold works out who should answer, and shows you as you type.</p>
                  <ul>
                    {STARTERS.slice(0, most).map((id) => (
                      <li key={id}>
                        <button className="story" onClick={() => p.onDraft(AGENTS[id].example)}>
                          <Figure who={id} size={32} />
                          <span>
                            <b>{AGENTS[id].example}</b>
                            <small>Try this one</small>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {!roomy && (
                <button className="txt slim-act" onClick={p.onTrip}>
                  Send the crew on a trip
                </button>
              )}
            </>
          )}
        </div>
      )}
      <div className="people">
        <ul ref={folds} className="folds" aria-label="Who answers">
          {CREW.map((a) => {
            const on = open.includes(a.id);
            const hide = !!sure ? !on : !!pair && !on;
            return (
              <li key={a.id} data-fold={a.id} hidden={hide} className={`c-${a.id}${on ? " on" : ""}${lean && !on ? " thin" : ""}`}>
                <span className="bg" aria-hidden="true" />
                {sure === a.id ? (
                  opened(a.id)
                ) : (
                  <button onClick={() => take(a.id)} aria-label={lean === a.id ? `Probably ${a.name}, ${a.role}` : `${a.role}, ${a.name}`} disabled={three}>
                    <Glyph who={a.id} />
                    <span className="name">
                      <b className={SHORT[a.id] && "has-short"} data-short={SHORT[a.id]}>
                        <span>{a.role}</span>
                      </b>
                      <i>
                        {lean === a.id && <em>Probably </em>}
                        {a.name}
                      </i>
                      <small>{a.does}</small>
                    </span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <p className="sr" role="status">
        {heard}
      </p>
    </div>
  );
}
