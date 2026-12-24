import { useRef } from 'react';
import { cx } from '../ui';

export const inWords = (c: number) => (c === 50 ? 'could go either way' : c === 0 ? 'certain it’s no' : c === 100 ? 'certain it’s yes' : c < 15 ? 'very unlikely' : c < 40 ? 'unlikely' : c < 50 ? 'leaning no' : c <= 60 ? 'leaning yes' : c <= 85 ? 'likely' : 'very likely');

/**
 * A 0-100% slider that starts with nothing chosen. The browser's own slider always has a value,
 * and on iPhone it only moves by dragging its handle, so this one takes a tap anywhere, a
 * sideways drag, or the arrow keys. A finger scrolling past it changes nothing.
 */
export function ChanceSlider({ value, onChange, label }: { value: number | null; onChange: (v: number | null) => void; label: string }) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; before: number | null; moved: boolean } | null>(null);
  const at = (x: number) => {
    const r = track.current!.getBoundingClientRect();
    return Math.round(Math.min(1, Math.max(0, (x - r.left) / r.width)) * 100);
  };
  const key = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? 100 : step ? (value === null ? 50 : value + step) : null;
    if (to === null) return;
    e.preventDefault();
    onChange(Math.min(100, Math.max(0, to)));
  };
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm" aria-hidden>
        <span className="text-mute">Your chance of “yes”</span>
        {value === null ? <span className="text-mute">Nothing chosen yet</span> : <span className="text-right"><b className="text-lg">{value}%</b> <span className="text-mute">{inWords(value)}</span></span>}
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value ?? undefined}
        aria-valuetext={value === null ? 'Nothing chosen yet' : `${value}%, ${inWords(value)}`}
        className="relative flex h-11 cursor-pointer touch-pan-y select-none items-center rounded-lg px-3 outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        onKeyDown={key}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, before: value, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || (!d.moved && Math.abs(e.clientX - d.x) < 5)) return;
          d.moved = true;
          onChange(at(e.clientX));
        }}
        onPointerUp={(e) => {
          if (drag.current) onChange(at(e.clientX));
          drag.current = null;
        }}
        onPointerCancel={() => {
          if (drag.current?.moved) onChange(drag.current.before);
          drag.current = null;
        }}
      >
        <div ref={track} className="relative h-2 w-full rounded-full bg-line">
          {value !== null && <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${value}%` }} />}
          {value !== null && <div className="absolute top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent bg-white shadow" style={{ left: `${value}%` }} />}
        </div>
      </div>
      <div className={cx('flex justify-between text-xs text-mute', value === null && 'text-ink')} aria-hidden>
        <span>0% no way</span>
        {value === null && <span>Tap or slide</span>}
        <span>100% certain</span>
      </div>
    </div>
  );
}
