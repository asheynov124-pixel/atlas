"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { AGENTS, COUNCIL, CREW, type AgentId, type Pick } from "@/lib/crew";
import { faceOf, sameSubject, stories, usualFor, type Story } from "@/lib/front";
import { guess, missing } from "@/lib/guess";
import { homeLine } from "@/lib/home-line";
import { Line } from "@/lib/line";
import { whenShort } from "@/lib/lists";
import { money } from "@/lib/spend";
import { current } from "@/lib/store";
import { Figure, Glyph, I, Icon } from "./Figures";
import { touch, type Shared } from "./Pane";

const STARTERS: AgentId[] = ["blip", "quill", "milo"];

/** Bigger words for a shorter question. */
function sizeOf(text: string, width: number, roomy: boolean): number {
  const wide = (text.match(/[\u1100-\uffdc]/g) ?? []).length; // Chinese, Japanese and Korean set about twice as wide
  const n = text.length + wide * 0.9 + (text.match(/\n/g) ?? []).length * 14;
  const [l, m, s, xs] = roomy ? [64, 52, 33, 21] : width >= 600 ? [54, 44, 31, 20] : width < 350 ? [27, 25, 21, 18] : [38, 31, 25, 19];
  const at = n <= 26 ? l : n <= 64 ? m : n <= 160 ? s : xs;
  return roomy && at > 21 ? Math.round(at * Math.min(1.1, Math.max(0.66, width / 1148))) : at;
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
  width: number;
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
  onSend: (as?: AgentId) => void;
  onOpen: (chat: string) => void;
  onKept: () => void;
};

/** The front page: what's new, seven people folded in a strip, and somewhere to write. What you write opens the strip to whoever should answer. */
export function Home(p: Props) {
  const { sh, draft, pick, tripping, three, roomy, box } = p;
  const [choosing, setChoosing] = useState(false); // you asked to see everyone again
  const [focused, setFocused] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const line = useRef<Line | null>(null);
  const folds = useRef<HTMLUListElement>(null);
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
  const holder = tripping ? "What should the crew get done?" : three ? "What do all three weigh?" : sure && !auto ? `Ask ${AGENTS[sure].name}` : "What do you need?";
  const size = sizeOf(draft || holder, p.width, roomy);

  const gone = useMemo(() => (draft && !tripping ? missing(draft, p.files) : null), [draft, p.files, tripping]);
  const before = useMemo(() => (judging && draft.length > 12 ? sameSubject(draft, sh.chats) : undefined), [judging, draft, sh.chats]);
  const front = useMemo(() => stories(sh.chats, sh.kept, sh.trips.live, sh.aside), [sh.chats, sh.kept, sh.trips.live, sh.aside]);
  const usual = useMemo(() => (sure ? usualFor(sure, sh.chats) : undefined), [sure, sh.chats]);
  const past = useMemo(() => (sure ? [...sh.chats].filter((c) => faceOf(c) === sure).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 2) : []), [sure, sh.chats]);

  // Start afresh once the box is empty again.
  useEffect(() => {
    if (!draft) setChoosing(false);
  }, [draft]);

  const shape = `${sure ?? ""}|${lean ?? ""}|${pair ?? ""}|${writing}|${roomy}`;
  const now = useRef({ roomy, writing, open, sure: !!sure || three });
  now.current = { roomy, writing, open, sure: !!sure || three };

  // Settle the strip where it now belongs, sliding each fold from where it was, and pull the line across.
  useLayoutEffect(() => {
    const el = host.current;
    if (!el || !canvas.current) return;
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
      bg.animate(from ? [{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})` }, { transform: "none" }] : [{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: "cubic-bezier(.2, .8, .25, 1)" });
    }
    was.current = { key: shape, at };
    line.current.to(homeLine(el, now.current));
  }, [shape, draft, size, front, p.chips, gone, before, p.waiting]);

  // And again whenever something moves for another reason: the window, the fonts, the news being scrolled.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let frame = 0;
    const again = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => line.current?.to(homeLine(el, now.current), true));
    };
    const watch = new ResizeObserver(again);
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
  const says = !draft ? "" : sure ? `${AGENTS[sure].name}, ${AGENTS[sure].role}, will answer.` : lean ? `Probably ${AGENTS[lean].name}. Wayfold decides when you send.` : pair && !three ? `${listOf(pair.map((x) => AGENTS[x].name))} could both take this. Wayfold decides when you send.` : "";
  const [heard, setHeard] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setHeard(says), 900);
    return () => clearTimeout(t);
  }, [says]);

  function take(id: AgentId) {
    setChoosing(false);
    p.onPick(id);
    if (!touch()) box.current?.focus();
  }
  function everyone() {
    setChoosing(true);
    p.onPick("auto");
  }
  function go(s: Story) {
    sh.setAside(s.key);
    if ("chat" in s.to) p.onOpen(s.to.chat);
    else p.onKept();
  }
  const send = () => p.onSend(auto ? sure : undefined);
  const label = tripping ? "Plan the trip" : three ? "Ask all three" : sure ? `Ask ${AGENTS[sure].name}` : "Send";

  const hint = gone ? (
    <>
      The {gone} isn&apos;t here yet. Paste it in, or{" "}
      <button className="txt" onClick={p.onFile}>
        add the file
      </button>
    </>
  ) : before ? (
    <>
      You asked about this before.{" "}
      <button className="txt" onClick={() => p.onOpen(before.id)}>
        Carry on there instead?
      </button>
    </>
  ) : tripping || three ? null : !draft && writing && !sure ? (
    "Write it however it comes to you, or tap someone."
  ) : pair ? (
    "Either could take this. Tap one, or Wayfold decides when you send."
  ) : lean ? (
    "Tap someone else if that's wrong. Wayfold decides when you send."
  ) : draft && !sure ? (
    choosing || g.state !== "quiet" ? "Tap someone, or Wayfold decides when you send." : null
  ) : null;

  const opened = (id: AgentId) => {
    const a = AGENTS[id];
    return (
      <div className="opened">
        <div className="who">
          <Glyph who={id} />
          <div>
            <h2>{a.name}</h2>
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
          <p>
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
        <div className="write" style={{ fontSize: size }}>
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
        {p.chips}
      </div>
      <div className="act">
        {hint && <p className="hint">{hint}</p>}
        <div className="act-row">
          <button className="ib quiet-ib" aria-label="Add to your message" onClick={p.onPlus}>
            <Icon d={I.plus} size={22} />
          </button>
          {!writing && roomy && (
            <button className="txt" onClick={p.onTrip}>
              Send the crew on a trip
            </button>
          )}
          {(writing || roomy) && (
            <button className="btn go send" onClick={send} aria-label={label === "Send" ? "Send" : `Send: ${label}`} disabled={!p.ready}>
              {label}
            </button>
          )}
        </div>
      </div>
      {!writing && (
        <div className="news">
          {!p.waiting && (
            <>
              {front.length ? (
                <ul>
                  {front.map((s, i) => (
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
                          <button className="txt" onClick={() => sh.setAside(s.key)}>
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
                    {STARTERS.map((id) => (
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
                  <button onClick={() => take(a.id)} aria-label={`${a.role}, ${a.name}`} disabled={three}>
                    <Glyph who={a.id} />
                    <span className="name">
                      <b>{a.role}</b>
                      <i>{lean === a.id ? `Probably ${a.name}` : a.name}</i>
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
