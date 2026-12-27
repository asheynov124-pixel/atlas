"use client";

import { useRef, useState } from "react";
import { sortKept, type Kept, type KeptUpdate } from "@/lib/kept";
import { Markdown, Sources } from "./Markdown";
import { atEnd, keepEdit, unsaved } from "./Question";
import { Turn } from "./Turn";

export type Checking = { id: string; status: string } | null;
export type CheckNote = { text: string; bad?: boolean };

function when(ms: number): string {
  const d = new Date(ms);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === new Date().toDateString()) return `today at ${time}`;
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

function Update({ u }: { u: KeptUpdate }) {
  return (
    <div className={`kept-update ${u.verdict}`}>
      <div className="kept-when">
        <b>{u.verdict === "changed" ? "What changed" : "Minor news"}</b>, found {when(u.at)}
      </div>
      <div className="prose">
        <Markdown text={u.body} />
      </div>
      <Sources list={u.sources} label={u.cited ? "Sources" : "Pages it read"} />
    </div>
  );
}

function Card({
  k,
  wide,
  checking,
  note,
  hasChat,
  onCheck,
  onStop,
  onEdit,
  onRemove,
  onOpenChat,
}: {
  k: Kept;
  wide: boolean;
  checking: Checking;
  note?: CheckNote;
  hasChat: boolean;
  onCheck: () => void;
  onStop: () => void;
  onEdit: (q: string) => void;
  onRemove: () => void;
  onOpenChat: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const mine = checking?.id === k.id;
  const card = useRef<HTMLElement>(null);
  // "Check" and "Stop" are one button. Just after it changes, a press was meant for what it said before.
  const turned = useRef({ mine, at: 0 });
  if (turned.current.mine !== mine) turned.current = { mine, at: Date.now() };
  const leave = (keep?: string) => {
    keepEdit(k.id, keep, k.question); // left with Escape: "Edit question" brings it back
    setEditing(null);
    requestAnimationFrame(() => card.current?.querySelector<HTMLElement>("[data-edit]")?.focus({ preventScroll: true }));
  };
  const latest = k.updates.find((u) => u.verdict === "changed");
  const older = k.updates.filter((u) => u !== latest);

  const face = latest ? "voss" : "auto";
  const question =
    editing === null ? (
      <h2 className="q s">{k.question}</h2>
    ) : (
      <form
        className="q-edit"
        onSubmit={(e) => {
          e.preventDefault();
          if (editing.trim()) onEdit(editing.trim());
          leave();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") leave(editing);
          else if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) e.currentTarget.requestSubmit();
        }}
      >
        <textarea ref={atEnd} value={editing} onChange={(e) => (setEditing(e.target.value), keepEdit(k.id, e.target.value, k.question))} rows={3} aria-label="Question to follow" autoFocus />
        <div className="kept-row">
          <button className="btn go" type="submit" disabled={!editing.trim()}>
            Save
          </button>
          <button className="btn" type="button" onClick={() => leave()}>
            Cancel
          </button>
        </div>
      </form>
    );

  return (
    <Turn
      face={face}
      fresh={false}
      wide={wide}
      question={
        <>
          {question}
          {k.earlier && k.earlier.length > 0 && <div className="kept-when">Asked after: “{k.earlier[k.earlier.length - 1]}”</div>}
        </>
      }
    >
      <article ref={card} className="kept-card">
        {latest ? (
          <Update u={latest} />
        ) : (
          <p className="kept-state">{k.checkedAt ? "No change when last checked" : "Not checked yet"}</p>
        )}
        <p className="kept-when">
          Kept {when(k.keptAt)}, {k.checkedAt ? `last checked ${when(k.checkedAt)}` : "not checked yet"}.
        </p>

        <div className="kept-row">
          {mine && (
            <span className="kept-status" role="status">
              {checking.status}…
            </span>
          )}
          <button
            key="check"
            className={mine ? "btn" : "btn go"}
            disabled={(!!checking && !mine) || editing !== null}
            onClick={() => Date.now() - turned.current.at > 500 && (mine ? onStop() : onCheck())}
          >
            {mine ? "Stop" : "Check for changes"}
          </button>
          <button className="btn" data-details onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? "Hide details" : "Details"}
          </button>
        </div>
        {note && !mine && (
          <div className={note.bad ? "err" : "kept-ok"} role="status">
            {note.text}
          </div>
        )}

        {open && (
          <div className="kept-details">
            {older.map((u) => (
              <Update key={u.id} u={u} />
            ))}
            <div>
              <div className="kept-when">
                <b>Original answer</b>, {when(k.answeredAt)}
              </div>
              <div className="prose">
                <Markdown text={k.answer} />
              </div>
              <Sources list={k.sources} />
            </div>
            <div className="kept-row">
              <button className="btn" data-edit onClick={() => setEditing(unsaved.get(k.id) ?? k.question)} disabled={mine}>
                Edit question
              </button>
              {hasChat && (
                <button className="btn" onClick={onOpenChat}>
                  Open chat
                </button>
              )}
              <button className="btn" onClick={onRemove} disabled={mine}>
                Stop following
              </button>
            </div>
          </div>
        )}
      </article>
    </Turn>
  );
}

export function KeptView(props: {
  kept: Kept[];
  wide: boolean;
  checking: Checking;
  notes: Record<string, CheckNote>;
  chatIds: Set<string>;
  onCheck: (k: Kept) => void;
  onStop: () => void;
  onEdit: (id: string, q: string) => void;
  onRemove: (id: string) => void;
  onOpenChat: (id: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  function remove(id: string, i: number) {
    props.onRemove(id);
    if (window.matchMedia("(pointer: coarse)").matches) return;
    requestAnimationFrame(() => {
      const left = list.current?.querySelectorAll<HTMLElement>("[data-details]");
      (left?.[Math.min(i, left.length - 1)] ?? list.current)?.focus({ preventScroll: true });
    });
  }
  return (
    <div ref={list} className="thread kept" tabIndex={-1}>
      <p className="kept-intro">
        Answers worth going back to. Tap Check for changes to search the web again. A check costs about the same as asking Dr. Voss. Keep news and general topics here: no client names or facts.
      </p>
      {props.kept.length === 0 && (
        <p className="kept-none">Nothing kept yet. Ask Dr. Voss a question, then tap Keep under the answer.</p>
      )}
      {sortKept(props.kept).map((k, i) => (
        <Card
          key={k.id}
          k={k}
          wide={props.wide}
          checking={props.checking}
          note={props.notes[k.id]}
          hasChat={props.chatIds.has(k.chatId)}
          onCheck={() => props.onCheck(k)}
          onStop={props.onStop}
          onEdit={(q) => props.onEdit(k.id, q)}
          onRemove={() => remove(k.id, i)}
          onOpenChat={() => props.onOpenChat(k.chatId)}
        />
      ))}
    </div>
  );
}
