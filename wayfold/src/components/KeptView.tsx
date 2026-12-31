"use client";

import { useRef, useState } from "react";
import { ago, changeOf } from "@/lib/front";
import { sortKept, type Kept, type KeptUpdate } from "@/lib/kept";
import { restsOn } from "@/lib/pages";
import { Figure, I, Icon } from "./Figures";
import { Markdown, Sources } from "./Markdown";
import { atEnd, keepEdit, unsaved } from "./Question";

export type Checking = { id: string; status: string } | null;
export type CheckNote = { text: string; bad?: boolean };

/** "3 hours ago", "yesterday", "on Dec 3". */
function when(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days < 1) return ago(ms);
  if (days === 1) return "yesterday";
  return `on ${d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) })}`;
}

/** What a check found, or the answer you kept, with the pages behind it. */
function Words({ title, u }: { title?: string; u: Pick<KeptUpdate, "body" | "sources" | "cited"> }) {
  return (
    <section className="kept-words">
      {title && <h3>{title}</h3>}
      <div className="prose">
        <Markdown text={u.body} />
      </div>
      <Sources list={u.sources} label={u.cited ? "Sources" : "Pages it read"} />
    </section>
  );
}

type CardProps = {
  k: Kept;
  checking: Checking;
  note?: CheckNote;
  hasChat: boolean;
  onCheck: () => void;
  onStop: () => void;
  onEdit: (q: string) => void;
  onRemove: () => void;
  onOpenChat: () => void;
};

function Card({ k, checking, note, hasChat, onCheck, onStop, onEdit, onRemove, onOpenChat }: CardProps) {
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
  const latest = changeOf(k);
  // What the last check came to. One that found a change is already said at the top.
  const found = k.updates[0]?.at === k.checkedAt ? k.updates[0]?.verdict : undefined;
  const came = !k.checkedAt ? "Not checked yet" : found === "changed" ? "" : `${found ? "Only minor news" : latest ? "Nothing new" : "No change"}${latest ? " since" : ""}. Checked ${when(k.checkedAt)}`;

  return (
    <article ref={card} className={`kept-card${latest ? " changed c-voss" : ""}`}>
      {latest && (
        <p className="kept-found">
          <Figure who="voss" size={26} />
          <b>Change found {when(latest.at)}</b>
        </p>
      )}
      {editing === null ? (
        <h2>{k.question}</h2>
      ) : (
        <form
          className="kept-edit"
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
          <div className="acts">
            <button className="btn go" type="submit" disabled={!editing.trim()}>
              Save
            </button>
            <button className="btn" type="button" onClick={() => leave()}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {!!k.earlier?.length && <p className="kept-when">You had just asked: “{k.earlier[k.earlier.length - 1]}”</p>}
      {latest && <Words u={latest} />}

      <div className="kept-foot">
        {mine ? (
          <p className="kept-live c-voss" role="status">
            <i className="ring" />
            {checking.status}…
          </p>
        ) : (
          came && <p className="kept-when">{came}</p>
        )}
        <div className="acts">
          <button key="check" className="btn" disabled={(!!checking && !mine) || editing !== null} onClick={() => Date.now() - turned.current.at > 500 && (mine ? onStop() : onCheck())}>
            {mine && <Icon d={I.stop} size={17} />}
            {mine ? "Stop" : "Check for changes"}
          </button>
          <button className="btn bare" data-details onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            Details
            <Icon d={I.down} size={17} />
          </button>
        </div>
      </div>
      {note && !mine && (
        <p className={note.bad ? "err" : "kept-ok"} role="status">
          {note.text}
        </p>
      )}

      {open && (
        <div className="kept-details">
          {k.updates.map((u) => u !== latest && <Words key={u.id} u={u} title={`${u.verdict === "changed" ? "An earlier change" : "Minor news"}, found ${when(u.at)}`} />)}
          <Words u={{ body: k.answer, sources: k.sources, cited: restsOn(k.answer, k.sources) }} title={`The answer you kept${k.answeredAt ? `, given ${when(k.answeredAt)}` : ""}`} />
          <div className="acts">
            <button className="btn" data-edit onClick={() => setEditing(unsaved.get(k.id) ?? k.question)} disabled={mine}>
              <Icon d={I.pencil} size={17} />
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
  );
}

export function KeptView(props: {
  kept: Kept[];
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
  // What had changed when you came comes first. After that nothing moves, so a card you check stays where you pressed it.
  const place = useRef(new Map<string, number>());
  const sorted = sortKept(props.kept).sort((a, b) => Number(!!changeOf(b)) - Number(!!changeOf(a)));
  for (const k of sorted) if (!place.current.has(k.id)) place.current.set(k.id, place.current.size);
  const cards = sorted.sort((a, b) => place.current.get(a.id)! - place.current.get(b.id)!);
  return (
    <div ref={list} className="kept" tabIndex={-1}>
      {cards.length > 0 ? (
        <p className="kept-intro">Answers you’re following. Press Check for changes to search the web again. A check costs about as much as an answer.</p>
      ) : (
        <div className="kept-none">
          <Icon d={I.kept} size={26} />
          <h2>Nothing kept yet</h2>
          <p>Ask Research a question, then press the three dots under the answer and choose Keep. It’s saved here, and you can have it checked for changes whenever you like.</p>
        </div>
      )}
      {cards.map((k, i) => (
        <Card
          key={k.id}
          k={k}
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
      <p className="fine">Keep news and general topics here: no client names or facts.</p>
    </div>
  );
}
