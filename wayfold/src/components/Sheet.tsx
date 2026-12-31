"use client";

import { useLayoutEffect, useRef } from "react";
import { I, Icon } from "./Figures";

let closedAt = -1000; // when the last sheet went away
let opener: HTMLElement | null = null; // what you pressed to open it, kept as one sheet leads to the next
let pressed: { el: HTMLElement; at: number } | null = null; // the last button pressed: Safari doesn't give buttons the cursor
if (typeof document !== "undefined") document.addEventListener("click", (e) => ((el) => el && (pressed = { el, at: performance.now() }))((e.target as Element | null)?.closest?.("button, a") as HTMLElement | null), true);
const near: { of: HTMLElement | null } = { of: null };

/** Beside its button on a computer, on whichever side has more room. On a phone the styles ignore this. */
function place(d: HTMLElement, by: HTMLElement) {
  const b = by.getBoundingClientRect();
  const [w, h] = [window.innerWidth, window.innerHeight];
  const width = Math.min(400, w - 24);
  const over = b.top > h - b.bottom;
  d.classList.toggle("over", over);
  const set = (k: string, v: number) => d.style.setProperty(k, `${Math.round(v)}px`);
  set("--w", width);
  set("--x", Math.min(Math.max(12, b.left), w - width - 12));
  set("--y", over ? h - b.top + 8 : b.bottom + 8);
  set("--most", Math.min(620, (over ? b.top : h - b.bottom) - 20));
}

/** A panel over the app: from the bottom on phones, in the middle on wide screens, or with `beside`, next to what opened it. Escape or a tap outside closes it. */
export function Sheet({ title, tall, beside, onClose, children }: { title: string; tall?: boolean; beside?: boolean; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  // A layout effect, so it's undone while the panel is still on the page: that's what puts the cursor back.
  useLayoutEffect(() => {
    const d = ref.current;
    if (!d) return;
    const swap = performance.now() - closedAt < 150;
    const on = document.activeElement as HTMLElement | null;
    if (!swap || !opener?.isConnected) opener = on && on !== document.body ? on : null;
    // Going from one sheet to the next swaps them in place. Sliding up again would look like a glitch.
    if (swap) d.classList.add("swap");
    if (!swap || !near.of?.isConnected) near.of = pressed && performance.now() - pressed.at < 1500 && pressed.el.isConnected ? pressed.el : null;
    const by = beside ? near.of : null;
    const settle = () => by?.isConnected && place(d, by);
    if (by) {
      d.classList.add("near");
      settle();
      window.addEventListener("resize", settle);
    }
    if (!d.open) d.showModal();
    d.querySelector<HTMLElement>("[data-first]")?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener("resize", settle);
      d.close();
      closedAt = performance.now();
      // Nothing to go back to: what opened it is gone, or never had the cursor (Safari doesn't give it to buttons).
      setTimeout(() => {
        if (document.activeElement !== document.body || document.querySelector("dialog[open]")) return;
        if (opener?.isConnected) opener.focus({ preventScroll: true });
        // It can be there and still not take the cursor: it was switched off by what you chose.
        if (document.activeElement !== document.body || window.matchMedia("(pointer: coarse)").matches) return;
        const box = document.querySelector<HTMLElement>(".main.on textarea");
        (box?.offsetParent ? box : document.querySelector<HTMLElement>(".main.on .turn:last-child .tripping [tabindex]"))?.focus({ preventScroll: true });
      }, 60);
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

/** One choice in a sheet. `go`: it leads to another. */
export function Row({ icon, title, note, on, go, onClick, disabled }: { icon: React.ReactNode; title: React.ReactNode; note?: React.ReactNode; on?: boolean; go?: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button className="row" onClick={onClick} disabled={disabled} aria-pressed={on}>
      <span className="row-icon">{icon}</span>
      <span className="row-text">
        <b>{title}</b>
        {note && <small>{note}</small>}
      </span>
      {on && <Icon d={I.check} />}
      {go && <Icon d={I.into} size={17} />}
    </button>
  );
}
