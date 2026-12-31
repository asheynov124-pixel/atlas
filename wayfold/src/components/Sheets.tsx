"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CREW, MODELS, THINKING, type AgentId, type ModelKey, type Pick, type ThinkKey } from "@/lib/crew";
import type { Road } from "@/lib/lists";
import { searchSkills, type SkillInfo } from "@/lib/skills";
import { money } from "@/lib/spend";
import type { Chat } from "@/lib/store";
import { NOTES_MAX } from "@/lib/you";
import { Figure, I, Icon } from "./Figures";
import { Levels, STEPS } from "./Composer";
import { Row, Sheet } from "./Sheet";

// Everything that slides up over the app.

export function PortalSheet({ onClose, onAngle, onElse, onThree, onRoad }: { onClose: () => void; onAngle: () => void; onElse: () => void; onThree: () => void; onRoad: () => void }) {
  return (
    <Sheet title="Another way" beside onClose={onClose}>
      <Row icon={<Icon d={I.angle} />} title="Another angle" note="Same question, a fresh answer in a copy of this chat" onClick={onAngle} />
      <Row icon={<Icon d={I.you} />} title="Ask for another kind of help" note="It answers too, and says what it would change" onClick={onElse} />
      <Row icon={<Figure who="three" size={32} />} title="Three takes" note="Research, Write and Second opinion, then one verdict" onClick={onThree} />
      <Row icon={<Icon d={I.road} />} title="Copy this chat from here" note="Carry on in the copy. This one stays as it is." onClick={onRoad} />
    </Sheet>
  );
}

/** Choose a kind of help. `without` leaves out the one that already answered. */
export function WhoSheet({ title, pick, without, auto, onPick, onClose }: { title: string; pick?: Pick; without?: AgentId; auto?: boolean; onPick: (p: Pick) => void; onClose: () => void }) {
  return (
    <Sheet title={title} beside onClose={onClose}>
      {auto && <Row icon={<Figure who="auto" size={36} />} title="Auto" note="Picks the right one from what you ask" on={pick === "auto"} onClick={() => onPick("auto")} />}
      {CREW.filter((a) => a.id !== without).map((a) => (
        <Row key={a.id} icon={<Figure who={a.id} size={36} />} title={a.name} note={a.does} on={pick === a.id} onClick={() => onPick(a.id)} />
      ))}
    </Sheet>
  );
}

type PlusProps = {
  skill?: SkillInfo;
  suggested?: SkillInfo;
  canThree: boolean;
  skills: number; // how many there are to choose from
  onFiles: () => void;
  onSkills: () => void;
  onSkill: (id: string) => void;
  onThree: () => void;
  onTrip?: () => void;
  onClose: () => void;
};

export function PlusSheet(p: PlusProps) {
  return (
    <Sheet title="Add to your message" beside onClose={p.onClose}>
      <Row icon={<Icon d={I.photo} />} title="Photo or file" note="Pictures, PDFs, Word documents, text" onClick={p.onFiles} />
      {p.suggested && !p.skill && <Row icon={<Icon d={I.skill} />} title={`Use ${p.suggested.name}`} note={<>Suggested. {p.suggested.blurb}</>} onClick={() => p.onSkill(p.suggested!.id)} />}
      {p.skills > 0 && <Row icon={<Figure who="skill" size={32} />} title={p.skill ? "Change the skill" : "Use a skill"} note={p.skill ? `Using ${p.skill.name}` : `${p.skills} ways of working you’ve added`} onClick={p.onSkills} />}
      <Row icon={<Figure who="three" size={32} />} title="Three takes" note={p.canThree ? "Research, Write and Second opinion answer, then one verdict" : "Three separate answers to your next question, then one verdict"} onClick={p.onThree} />
      {p.onTrip && <Row icon={<Figure who="trip" size={32} />} title="A bigger job" note="Several steps, done in turn while you’re away. You approve the plan first." onClick={p.onTrip} />}
    </Sheet>
  );
}

/** How hard to think, and with which Claude. */
export function ThinkSheet({ think, model, auto, onThink, onModel, onClose }: { think: ThinkKey; model: ModelKey; auto: boolean; onThink: (k: ThinkKey) => void; onModel: (m: ModelKey) => void; onClose: () => void }) {
  const list = STEPS.includes(think) ? STEPS : [think, ...STEPS]; // an old chat may have one that isn't offered any more
  return (
    <Sheet title="How hard to think" beside onClose={onClose}>
      {list.map((k) => (
        <Row key={k} icon={<Levels k={k} />} title={THINKING[k].label} note={THINKING[k].blurb} on={k === think} onClick={() => (onThink(k), onClose())} />
      ))}
      <p className="fine pad">Harder thinking takes longer and costs more.</p>
      <details className="field">
        <summary>
          <b>Which Claude</b>
          <span>{auto ? "Auto" : MODELS[model].label}</span>
          <Icon d={I.down} size={16} />
        </summary>
        {auto ? (
          <small>Auto chooses the model too. To choose it yourself, first pick who answers.</small>
        ) : (
          <div className="seg" role="group" aria-label="Claude model">
            {(Object.keys(MODELS) as ModelKey[]).map((k) => (
              <button key={k} aria-pressed={k === model} onClick={() => onModel(k)}>
                {MODELS[k].label}
              </button>
            ))}
          </div>
        )}
      </details>
    </Sheet>
  );
}

export function SkillsSheet({ skills, chosen, typed, onPick, onClose }: { skills: SkillInfo[]; chosen?: string; typed?: string; onPick: (id: string | undefined) => void; onClose: () => void }) {
  const [query, setQuery] = useState(typed ?? "");
  const [at, setAt] = useState(0);
  const found = useMemo(() => searchSkills(skills, query), [skills, query]);
  // On a phone, taking the cursor straight away brings up the keyboard while the sheet is still opening, and
  // everything jumps. Wait for a tap, unless you got here by typing "/".
  const [typing] = useState(() => typed !== undefined || !window.matchMedia("(pointer: coarse)").matches);
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) document.getElementById(`sk-${at}`)?.scrollIntoView({ block: "nearest" });
  }, [at]);

  function onKey(e: React.KeyboardEvent) {
    moved.current = true;
    if (e.key === "ArrowDown") setAt((i) => Math.min(i + 1, found.length - 1));
    else if (e.key === "ArrowUp") setAt((i) => Math.max(i - 1, 0));
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      if (found[at]) onPick(found[at].id);
    } else return;
    e.preventDefault();
  }

  return (
    <Sheet title="Use a skill" tall beside onClose={onClose}>
      <label className="find">
        <Icon d={I.search} size={18} />
        <input
          data-first={typing || undefined}
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          onKeyDown={onKey}
          placeholder={`Search ${skills.length} skills`}
          aria-label="Search skills"
        />
      </label>
      {chosen && <Row icon={<Icon d={I.close} />} title="Turn the skill off" onClick={() => onPick(undefined)} />}
      {!found.length && <p className="quiet-note">No skill matches “{query.trim()}”.</p>}
      {found.map((k, i) => (
        <div key={k.id} id={`sk-${i}`} className={i === at && query ? "at" : undefined}>
          {!query.trim() && (i === 0 || (!k.pinned && (found[i - 1].pinned || found[i - 1].group !== k.group))) && <h3 className="cap">{k.pinned ? "Favorites" : k.group}</h3>}
          <Row icon={<Icon d={I.skill} />} title={k.name} note={k.blurb} on={k.id === chosen} onClick={() => onPick(k.id)} />
        </div>
      ))}
    </Sheet>
  );
}

/** The button that opens the menu: your initial, as on your phone. It has a dot when something in there needs a look. */
export function Me({ name, alert, row, onClick }: { name: string; alert?: string; row?: boolean; onClick: () => void }) {
  const first = /[\p{L}\p{N}]/u.exec(name)?.[0].toUpperCase();
  return (
    <button className={`me${row ? " row-me" : ""}`} aria-label={`Menu${alert ? `. ${alert}` : ""}`} title="Menu" onClick={onClick}>
      <span aria-hidden="true">{first ?? <Icon d={I.you} size={19} />}</span>
      {alert && <i className="dot" />}
      {row && (
        <>
          <b>{name || "Menu"}</b>
          <Icon d={I.down} size={16} />
        </>
      )}
    </button>
  );
}

const Tile = ({ d, c }: { d: string; c: string }) => (
  <span className="badge" style={{ "--size": "32px", "--tile": c } as React.CSSProperties} aria-hidden="true">
    <svg viewBox="0 0 24 24">
      <path d={d} />
    </svg>
  </span>
);

type MeProps = { name: string; spent: number; left: number | null; synced: string; trouble: boolean; onSpend: () => void; onYou: () => void; onSync: () => void; onBackUp: () => void; onRestore: () => void; onClose: () => void };

/** Everything that isn't a chat: what it costs, what it knows about you, and where your chats are kept. */
export function MenuSheet(p: MeProps) {
  return (
    <Sheet title={p.name || "Menu"} beside onClose={p.onClose}>
      <Row go icon={<Tile d={I.money} c="#32a852" />} title="Spending" note={`${money(p.spent)} today${p.left === null ? "" : `, ${money(p.left)} left`}`} onClick={p.onSpend} />
      <Row go icon={<Tile d={I.you} c="#1a8cec" />} title="About you" note="Your name, and what to keep in mind" onClick={p.onYou} />
      <Row go icon={<Tile d={I.sync} c="#0ba394" />} title="Sync" note={p.trouble ? <span className="err">{p.synced}</span> : p.synced} onClick={p.onSync} />
      <Row icon={<Tile d={I.save} c="#7259e6" />} title="Back up" note="Save every chat to a file" onClick={p.onBackUp} />
      <Row icon={<Tile d={I.open} c="#8a8a92" />} title="Restore" note="Bring chats back from a backup" onClick={p.onRestore} />
      <p className="fine pad">Wayfold can make mistakes. Powered by Claude.</p>
    </Sheet>
  );
}

/** What else you can do with an answer, and what it cost. */
export function AnswerSheet({ word, keep, kept, cost, onWord, onKeep, onClose }: { word: boolean; keep: boolean; kept: boolean; cost: number; onWord: () => void; onKeep: () => void; onClose: () => void }) {
  return (
    <Sheet title="This answer" beside onClose={onClose}>
      {word && <Row icon={<Icon d={I.file} />} title="Save as Word" note="A document, with its sources as footnotes" onClick={onWord} />}
      {keep && <Row icon={<Icon d={I.kept} />} title={kept ? "Open it in On it" : "Keep"} note={kept ? "You’re following this one" : "Save it, and check it for changes later"} onClick={onKeep} />}
      {cost > 0 && <p className="fine pad">This answer cost {money(cost)}.</p>}
    </Sheet>
  );
}

const LIMITS = [2, 5, 10, 20, null];

export function SpendSheet({ spent, left, goals, limit, paused, onLimit, onMore, onClose }: { spent: number; goals?: number; left: number | null; limit: number | null; paused: boolean; onLimit: (n: number | null) => void; onMore: () => void; onClose: () => void }) {
  const choices = LIMITS.includes(limit) ? LIMITS : [limit, ...LIMITS];
  return (
    <Sheet title={paused ? "Paused at today’s limit" : "Spending"} beside={!paused} onClose={onClose}>
      <dl className="sums">
        <div>
          <dt>Today, on this device</dt>
          <dd>{money(spent)}</dd>
        </div>
        {goals !== undefined && (
          <div>
            <dt>On it, this month, on its own limits</dt>
            <dd>{money(goals)}</dd>
          </div>
        )}
        {left !== null && (
          <div>
            <dt>Left in your Vercel credit</dt>
            <dd>{money(left)}</dd>
          </div>
        )}
      </dl>
      {paused && limit !== null && (
        <>
          <p>Anything you typed is still here. Nothing more is spent until you allow it, or until tomorrow.</p>
          <button className="btn go wide" data-first onClick={onMore}>
            Allow {money(limit)} more today
          </button>
        </>
      )}
      <div className="field">
        <b>Daily limit</b>
        <div className="seg" role="group" aria-label="Daily limit">
          {choices.map((n) => (
            <button key={String(n)} aria-pressed={n === limit} onClick={() => onLimit(n)}>
              {n === null ? "None" : `$${n}`}
            </button>
          ))}
        </div>
        <small>New messages pause once today’s total reaches it. An answer that has started finishes. A build stops at the limit and keeps what it has made. Each device keeps its own count.</small>
      </div>
    </Sheet>
  );
}

export function RoadsSheet({ roads, activeId, onOpen, onClose }: { roads: Road[]; activeId?: string; onOpen: (id: string) => void; onClose: () => void }) {
  return (
    <Sheet title="Copies of this chat" beside onClose={onClose}>
      {roads.map((r) => (
        <Row key={r.chat.id} icon={<Icon d={I.road} />} title={r.chat.dim === 1 ? "The original" : `Copy ${r.chat.dim}`} note={r.asked} on={r.chat.id === activeId} onClick={() => onOpen(r.chat.id)} />
      ))}
    </Sheet>
  );
}

export function ChatMenu({ chat, onBeside, onRename, onPin, onDelete, onClose }: { chat: Chat; onBeside?: () => void; onRename: (t: string) => void; onPin: () => void; onDelete: () => void; onClose: () => void }) {
  const [title, setTitle] = useState(chat.title);
  return (
    <Sheet title="This chat" beside onClose={onClose}>
      <form
        className="rename"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) onRename(title.trim());
        }}
      >
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} aria-label="Name" />
        <button className="btn go" type="submit" disabled={!title.trim() || title.trim() === chat.title}>
          Rename
        </button>
      </form>
      {onBeside && <Row icon={<Icon d={I.split} />} title="Open on another screen" note="Side by side with this one" onClick={onBeside} />}
      <Row icon={<Icon d={I.pin} />} title={chat.pinned ? "Unpin" : "Pin to the top"} onClick={onPin} />
      <Row icon={<Icon d={I.trash} />} title="Delete" note="You can undo this for a few seconds" onClick={onDelete} />
    </Sheet>
  );
}

export function YouSheet({ you, onSave, onClose }: { you: { name: string; notes: string }; onSave: (y: { name: string; notes: string }) => void; onClose: () => void }) {
  const [name, setName] = useState(you.name);
  const [notes, setNotes] = useState(you.notes);
  return (
    <Sheet title="About you" onClose={onClose}>
      <form
        className="you"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ name: name.trim(), notes: notes.trim() });
        }}
      >
        <label>
          <b>What to call you</b>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="given-name" />
        </label>
        <label>
          <b>What to know about you</b>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={NOTES_MAX} rows={7} placeholder={"I like short answers.\nI’m vegetarian.\nI’m learning to code."} />
        </label>
        <small>These go to Claude with every message, so keep client names and facts out. They’re saved on this device, and on your others if you sync. You can also say “remember this” in any chat.</small>
        <button className="btn go wide" type="submit">
          Save
        </button>
      </form>
    </Sheet>
  );
}
