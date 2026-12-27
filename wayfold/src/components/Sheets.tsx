"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AGENTS, CREW, MODELS, THINKING, type AgentId, type ModelKey, type Pick, type ThinkKey } from "@/lib/crew";
import { faceOf } from "@/lib/front";
import type { Road } from "@/lib/lists";
import { searchSkills, type SkillInfo } from "@/lib/skills";
import { money } from "@/lib/spend";
import type { Chat } from "@/lib/store";
import { NOTES_MAX } from "@/lib/you";
import { Figure, I, Icon } from "./Figures";
import { Row, Sheet } from "./Sheet";

// Everything that slides up over the app.

export function PortalSheet({ onClose, onAngle, onElse, onThree, onRoad }: { onClose: () => void; onAngle: () => void; onElse: () => void; onThree: () => void; onRoad: () => void }) {
  return (
    <Sheet title="Take this somewhere else" onClose={onClose}>
      <Row icon={<Icon d={I.angle} />} title="Another angle" note="Same question, a fresh answer on its own road" onClick={onAngle} />
      <Row icon={<Figure who="milo" size={30} />} title="Ask someone else" note="A second crew member answers too" onClick={onElse} />
      <Row icon={<Icon d={I.three} />} title="Get three takes" note="Dr. Voss, Quill and Milo, then one verdict" onClick={onThree} />
      <Row icon={<Icon d={I.road} />} title="Start a new road from here" note="A copy that goes its own way. The original stays as it is." onClick={onRoad} />
    </Sheet>
  );
}

/** Choose a crew member. `without` leaves out the one who already answered. */
export function WhoSheet({ title, pick, without, auto, onPick, onClose }: { title: string; pick?: Pick; without?: AgentId; auto?: boolean; onPick: (p: Pick) => void; onClose: () => void }) {
  return (
    <Sheet title={title} onClose={onClose}>
      {auto && <Row icon={<Figure who="auto" size={36} />} title="Auto" note="Picks the right one from what you ask" on={pick === "auto"} onClick={() => onPick("auto")} />}
      {CREW.filter((a) => a.id !== without).map((a) => (
        <Row key={a.id} icon={<Figure who={a.id} size={36} />} title={`${a.role}: ${a.name}`} note={a.does} on={pick === a.id} onClick={() => onPick(a.id)} />
      ))}
    </Sheet>
  );
}

const STEPS: ThinkKey[] = ["quick", "auto", "deep", "deeper", "max"];

type PlusProps = {
  skill?: SkillInfo;
  suggested?: SkillInfo;
  skillCount: number;
  think: ThinkKey;
  model: ModelKey;
  auto: boolean;
  canThree: boolean;
  onFiles: () => void;
  onSkills: () => void;
  onSkill: (id: string) => void;
  onThink: (k: ThinkKey) => void;
  onModel: (m: ModelKey) => void;
  onThree: () => void;
  onTrip?: () => void;
  onClose: () => void;
};

export function PlusSheet(p: PlusProps) {
  const at = STEPS.indexOf(p.think);
  const t = THINKING[p.think];
  return (
    <Sheet title="Add to your message" onClose={p.onClose}>
      <Row icon={<Icon d={I.photo} />} title="Photo or file" note="Pictures, PDFs, Word documents, text" onClick={p.onFiles} />
      {p.suggested && !p.skill && <Row icon={<Icon d={I.bolt} />} title={`Use ${p.suggested.name}`} note={<>Suggested. {p.suggested.blurb}</>} onClick={() => p.onSkill(p.suggested!.id)} />}
      {p.skillCount > 0 && <Row icon={<Icon d={I.bolt} />} title={p.skill ? "Change the skill" : "Use a skill"} note={p.skill ? `Using ${p.skill.name}` : `${p.skillCount} to choose from`} onClick={p.onSkills} />}
      <Row icon={<Icon d={I.three} />} title="Get three takes" note={p.canThree ? "Dr. Voss, Quill and Milo, then one verdict" : "Dr. Voss, Quill and Milo answer your next question"} onClick={p.onThree} />
      {p.onTrip && <Row icon={<Icon d={I.trip} />} title="Send the crew on a trip" note="For bigger jobs. They work while you're away." onClick={p.onTrip} />}
      <div className="field">
        <label htmlFor="think">
          <b>How hard to think</b>
          <span>{t.label}</span>
        </label>
        <input id="think" type="range" min={0} max={STEPS.length - 1} step={1} value={at < 0 ? 1 : at} aria-valuetext={t.label} onChange={(e) => p.onThink(STEPS[Number(e.target.value)])} />
        <small>{t.blurb} Harder thinking takes longer and costs more.</small>
      </div>
      <details className="field">
        <summary>
          <b>Advanced</b>
          <span>{p.auto ? "Auto" : MODELS[p.model].label}</span>
        </summary>
        {p.auto ? (
          <small>Auto also chooses the Claude model. To choose it yourself, first pick who answers.</small>
        ) : (
          <div className="seg" role="group" aria-label="Claude model">
            {(Object.keys(MODELS) as ModelKey[]).map((k) => (
              <button key={k} aria-pressed={k === p.model} onClick={() => p.onModel(k)}>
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
    <Sheet title="Use a skill" tall onClose={onClose}>
      <label className="find stay">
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
      {!found.length && <p className="quiet">No skill matches “{query.trim()}”.</p>}
      {found.map((k, i) => (
        <div key={k.id} id={`sk-${i}`} className={i === at && query ? "at" : undefined}>
          {!query.trim() && (i === 0 || (!k.pinned && (found[i - 1].pinned || found[i - 1].group !== k.group))) && <h3 className="cap">{k.pinned ? "Favorites" : k.group}</h3>}
          <Row icon={<Icon d={I.bolt} />} title={k.name} note={k.blurb} on={k.id === chosen} onClick={() => onPick(k.id)} />
        </div>
      ))}
    </Sheet>
  );
}

const LIMITS = [2, 5, 10, 20, null];

export function SpendSheet({ spent, left, limit, paused, onLimit, onMore, onClose }: { spent: number; left: number | null; limit: number | null; paused: boolean; onLimit: (n: number | null) => void; onMore: () => void; onClose: () => void }) {
  const choices = LIMITS.includes(limit) ? LIMITS : [limit, ...LIMITS];
  return (
    <Sheet title={paused ? "Paused at today's limit" : "Spending"} onClose={onClose}>
      <dl className="sums">
        <div>
          <dt>Today, on this device</dt>
          <dd>{money(spent)}</dd>
        </div>
        {left !== null && (
          <div>
            <dt>Left in your Vercel credit</dt>
            <dd>{money(left)}</dd>
          </div>
        )}
      </dl>
      {paused && limit !== null && (
        <>
          <p>What you typed is still in the box. Nothing more is spent until you allow it, or until tomorrow.</p>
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
        <small>New messages pause once today&apos;s total reaches it. A reply that has started always finishes, so a day can end slightly over. Each device keeps its own count.</small>
      </div>
    </Sheet>
  );
}

export function RoadsSheet({ roads, activeId, onOpen, onClose }: { roads: Road[]; activeId?: string; onOpen: (id: string) => void; onClose: () => void }) {
  return (
    <Sheet title="Roads in this chat" onClose={onClose}>
      {roads.map((r) => (
        <Row key={r.chat.id} icon={<Figure who={faceOf(r.chat)} size={34} />} title={r.chat.dim === 1 ? "The original" : `Road ${r.chat.dim}`} note={r.asked} on={r.chat.id === activeId} onClick={() => onOpen(r.chat.id)} />
      ))}
    </Sheet>
  );
}

export function ChatMenu({ chat, onBeside, onRename, onPin, onDelete, onClose }: { chat: Chat; onBeside?: () => void; onRename: (t: string) => void; onPin: () => void; onDelete: () => void; onClose: () => void }) {
  const [title, setTitle] = useState(chat.title);
  return (
    <Sheet title="This chat" onClose={onClose}>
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
    <Sheet title="Notes about you" onClose={onClose}>
      <form
        className="you"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ name: name.trim(), notes: notes.trim() });
        }}
      >
        <label>
          <b>What the crew calls you</b>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="given-name" />
        </label>
        <label>
          <b>What they should know</b>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={NOTES_MAX} rows={7} placeholder={"I like short answers.\nI'm vegetarian.\nI'm learning to code."} />
        </label>
        <small>These go to Claude with every message, so keep client names and facts out. They&apos;re saved on this device, and on your others if you sync. You can also tell anyone on the crew to remember something.</small>
        <button className="btn go wide" type="submit">
          Save
        </button>
      </form>
    </Sheet>
  );
}

export const roleOf = (p: Pick) => (p === "auto" ? "Auto" : AGENTS[p].name);
