"use client";

import { useEffect, useRef } from "react";
import { I, Icon } from "./Figures";

/** A panel over the app: from the bottom on phones, in the middle on wide screens. Escape or a tap outside closes it. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!d.open) d.showModal();
    d.querySelector<HTMLElement>("[data-first]")?.focus();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="sheet-in">
        <header>
          <h2>{title}</h2>
          <button className="ib" aria-label="Close" onClick={onClose}>
            <Icon d={I.close} />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </dialog>
  );
}

/** One choice in a sheet. */
export function Row({ icon, title, note, on, onClick, disabled }: { icon: React.ReactNode; title: string; note?: React.ReactNode; on?: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button className="row" onClick={onClick} disabled={disabled} aria-pressed={on}>
      <span className="row-icon">{icon}</span>
      <span className="row-text">
        <b>{title}</b>
        {note && <small>{note}</small>}
      </span>
      {on && <Icon d={I.check} />}
    </button>
  );
}
