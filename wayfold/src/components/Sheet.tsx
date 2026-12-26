"use client";

import { useEffect, useRef } from "react";
import { I, Icon } from "./Figures";

let closedAt = -1000; // when the last sheet went away

/** A panel over the app: from the bottom on phones, in the middle on wide screens. Escape or a tap outside closes it. */
export function Sheet({ title, tall, onClose, children }: { title: string; tall?: boolean; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    // Going from one sheet to the next swaps them in place. Sliding up again would look like a glitch.
    if (performance.now() - closedAt < 150) d.classList.add("swap");
    if (!d.open) d.showModal();
    d.querySelector<HTMLElement>("[data-first]")?.focus({ preventScroll: true });
    return () => {
      d.close();
      closedAt = performance.now();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={tall ? "sheet tall" : "sheet"}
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
