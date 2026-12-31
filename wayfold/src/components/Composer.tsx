"use client";

import { type ReactNode, type RefObject } from "react";
import { AGENTS, THINKING, type Pick, type ThinkKey } from "@/lib/crew";
import type { Face } from "@/lib/front";
import type { SkillInfo } from "@/lib/skills";
import { Figure, I, Icon } from "./Figures";

export const STEPS: ThinkKey[] = ["quick", "auto", "deep", "deeper", "max"];

/** How hard to think, as bars. */
export function Levels({ k }: { k: ThinkKey }) {
  const at = Math.max(0, STEPS.indexOf(k) < 0 ? 2 : STEPS.indexOf(k));
  return (
    <span className="levels" aria-hidden="true">
      {STEPS.map((s, i) => (
        <i key={s} className={i <= at ? "on" : undefined} style={{ "--n": i } as React.CSSProperties} />
      ))}
    </span>
  );
}

export type Menu = "plus" | "who" | "think" | "skills";

/** What the box needs wherever it is. */
export type BoxProps = {
  draft: string;
  onDraft: (v: string) => void;
  box: RefObject<HTMLTextAreaElement | null>;
  onKey: (e: React.KeyboardEvent<HTMLTextAreaElement>, send: () => void) => void;
  onPaste: (e: React.ClipboardEvent) => void;
  chips: ReactNode; // the files, skill and so on you've added
  think: ThinkKey;
  skill?: SkillInfo;
  hasSkills: boolean;
  menu?: Menu; // the one that's open
  onMenu: (is: Menu) => void;
};
type Props = BoxProps & {
  face: Face; // whose colour it takes
  docked?: boolean;
  told?: boolean; // who answers is said over your words already
  plain?: boolean; // only words: what shapes an answer does nothing for a plan
  holder: string;
  who: Pick; // on the button that says who answers
  marks?: [number, number][]; // the words that decided it
  note?: ReactNode; // why it's them
  say: string; // on the button that sends
  ready: boolean;
  busy?: boolean;
  onSend: () => void;
  onStop?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
};

/** What you typed, with the words that decided who answers tinted. It sits behind the box, exactly under the letters. */
function Mirror({ text, marks }: { text: string; marks: [number, number][] }) {
  const out: ReactNode[] = [];
  let at = 0;
  for (const [a, b] of marks) {
    out.push(text.slice(at, a), <mark key={a}>{text.slice(a, b)}</mark>);
    at = b;
  }
  return (
    <div className="mirror" aria-hidden="true">
      {out}
      {text.slice(at)}
      {/\n$/.test(text) && "\u200b"}
    </div>
  );
}

/** The message box, with everything that shapes the answer in one row under it. The same on the front page and in a chat. */
export function Composer(p: Props) {
  const name = p.who === "auto" ? "Auto" : AGENTS[p.who].name;
  const level = THINKING[p.think].label;
  const more = { "aria-haspopup": "dialog" as const };
  return (
    <div className={`box c-${p.face}${p.docked ? " docked" : ""}${p.busy ? " busy" : ""}`}>
      {p.chips}
      <div className="box-words" onClick={(e) => e.target === e.currentTarget && p.box.current?.focus()}>
        <Mirror text={p.draft || p.holder} marks={p.draft ? (p.marks ?? []) : []} />
        <textarea
          ref={p.box}
          rows={1}
          value={p.draft}
          placeholder={p.holder}
          aria-label="Message"
          onChange={(e) => p.onDraft(e.target.value)}
          onKeyDown={(e) => p.onKey(e, p.onSend)}
          onPaste={p.onPaste}
          onFocus={p.onFocus}
          onBlur={p.onBlur}
        />
      </div>
      <div className={`box-rail${name.length < 6 || p.told ? " short" : ""}`}>
        {p.plain ? (
          <span className="box-gap" />
        ) : (
          <>
            <button className="ib" onClick={() => p.onMenu("plus")} aria-label="Add to your message" aria-expanded={p.menu === "plus"} {...more}>
              <Icon d={I.plus} />
            </button>
            {!p.told && <button className="tool who-btn" onClick={() => p.onMenu("who")} aria-label={`Who answers: ${name}`} aria-expanded={p.menu === "who"} {...more}>
              <Figure who={p.who} size={24} />
              <span>{name}</span>
              <Icon d={I.down} size={14} />
            </button>}
            {p.note ? <p className="box-note">{p.note}</p> : <span className="box-gap" />}
            <button className={`tool think${p.think === "auto" ? "" : " set"}`} onClick={() => p.onMenu("think")} aria-label={`How hard to think: ${level}`} title="How hard to think" aria-expanded={p.menu === "think"} {...more}>
              <Levels k={p.think} />
              <span>{p.think === "auto" ? "Thinking" : level}</span>
              <Icon d={I.down} size={14} />
            </button>
            {p.hasSkills && (
              <button className={`tool skill${p.skill ? " set" : ""}`} onClick={() => p.onMenu("skills")} aria-label={p.skill ? `Skill: ${p.skill.name}` : "Use a skill"} aria-expanded={p.menu === "skills"} {...more}>
                <Icon d={I.skill} size={18} />
                <span>Skill</span>
              </button>
            )}
          </>
        )}
        {p.busy && (
          <button className="btn go stop-it" onClick={p.onStop}>
            <Icon d={I.stop} size={15} />
            Stop
          </button>
        )}
        {(!p.busy || p.ready) && (
          <button className={`btn go send${p.say === "Send" ? " round" : ""}`} onClick={p.onSend} aria-label={p.say === "Send" ? "Send" : `Send: ${p.say}`} disabled={!p.ready}>
            <span>{p.say}</span>
            <Icon d={I.send} size={20} />
          </button>
        )}
      </div>
    </div>
  );
}
