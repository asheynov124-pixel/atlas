import type { Chat } from "@/lib/store";

/** One chat in the sidebar: open it, or delete it. */
export function ChatRow({ c, on, onOpen, onDelete }: { c: Chat; on: boolean; onOpen: () => void; onDelete: () => void }) {
  return (
    <div className={`chatrow${on ? " on" : ""}`}>
      <button className="open" onClick={onOpen} aria-current={on ? "page" : undefined}>
        <span className="t">{c.title}</span>
        {c.dim > 1 && <span className="dimtag">D{c.dim}</span>}
      </button>
      <button className="del" aria-label={`Delete ${c.title}`} onClick={onDelete}>
        ×
      </button>
    </div>
  );
}
