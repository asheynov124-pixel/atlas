import { useRef, useState, type ReactNode } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { FieldRule } from '../../../server/house/maths';
import type { Label } from '../../../server/house/types';
import { cx } from '../ui';

const show = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 3 });
const parse = (s: string) => {
  const t = s.replace(/[$,%\s]/g, '');
  return /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null;
};
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** A number typed by hand, with its $ or % beside it. Only a number inside the limits is passed on. */
export function NumberBox({ value, onChange, rule, label, id, className, invalid, cents }: { value: number | null; onChange: (v: number | null) => void; rule: Pick<FieldRule, 'min' | 'max' | 'unit'>; label?: string; id?: string; className?: string; invalid?: boolean; /** A price that can have cents, so phones show a decimal point. */ cents?: boolean }) {
  // What is being typed, kept as it is until they leave the box.
  const [text, setText] = useState<string | null>(null);
  const dollars = rule.unit.startsWith('$');
  return (
    <span className={cx('flex h-11 min-w-0 items-center rounded-lg border bg-panel2 px-3 transition focus-within:border-accent/70 focus-within:ring-2 focus-within:ring-accent/20', invalid ? 'border-bad' : 'border-line', className)}>
      {dollars && <span aria-hidden className="text-mute">$</span>}
      <input
        id={id}
        aria-label={label}
        inputMode={cents || rule.unit === '%' || rule.unit === 'months' ? 'decimal' : 'numeric'}
        autoComplete="off"
        value={text ?? (value === null ? '' : show(value))}
        onFocus={(e) => {
          setText(e.target.value);
          e.target.select();
        }}
        onChange={(e) => {
          setText(e.target.value);
          const v = parse(e.target.value);
          if (v !== null && v >= rule.min && v <= rule.max) onChange(v);
          else if (!e.target.value.trim()) onChange(null);
        }}
        onBlur={() => {
          const v = text === null ? null : parse(text);
          if (v !== null && (v < rule.min || v > rule.max)) onChange(clamp(v, rule.min, rule.max));
          setText(null);
        }}
        className="min-w-0 flex-1 bg-transparent px-1 text-base tabular-nums outline-none"
      />
      {rule.unit === '%' && <span aria-hidden className="text-mute">%</span>}
    </span>
  );
}

/** Where a number came from. Words, so it never depends on colour. */
export const From = ({ children }: { children: ReactNode }) => <span className="inline-block rounded border border-line px-1.5 py-0.5 text-xs leading-none text-mute">{children}</span>;

/**
 * A slider that takes a tap anywhere, a sideways drag, or the arrow keys. A finger scrolling past
 * it changes nothing.
 */
export function Slider({ value, min, max, step, onChange, label, text }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; label: string; text: string }) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; before: number; moved: boolean } | null>(null);
  const snap = (v: number) => clamp(Number((Math.round(v / step) * step).toFixed(3)), min, max);
  const at = (x: number) => {
    const r = track.current!.getBoundingClientRect();
    return snap(min + clamp((x - r.left) / r.width, 0, 1) * (max - min));
  };
  const share = `${(clamp((value - min) / (max - min || 1), 0, 1) * 100).toFixed(2)}%`;
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={text}
      className="flex h-11 cursor-pointer touch-pan-y select-none items-center rounded-lg px-3.5 outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
        const to = e.key === 'Home' ? min : e.key === 'End' ? max : by ? snap(value + by * step) : null;
        if (to === null) return;
        e.preventDefault();
        onChange(to);
      }}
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
        <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: share }} />
        <div className="absolute top-1/2 size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent bg-white shadow" style={{ left: share }} />
      </div>
    </div>
  );
}

/** One number they can change: less, type it, more, and a slider when `slide` gives its range. */
export function NumberRow({ id, rule, name = rule.label, value, from, onChange, onSure, slide, note, children }: { id?: string; rule: FieldRule; name?: string; value: number | null; from?: Label; onChange: (v: number) => void; onSure?: () => void; slide?: [number, number, number?]; note?: ReactNode; children?: ReactNode }) {
  const unit = rule.unit === '$ a month' ? 'a month' : rule.unit === '$ a year' ? 'a year' : '';
  const step = (by: number) => {
    const v = value ?? rule.min;
    // Land on whole steps, so $649,900 goes to $645,000 or $650,000.
    const to = by > 0 ? Math.floor(v / rule.step + 1e-6) + 1 : Math.ceil(v / rule.step - 1e-6) - 1;
    onChange(clamp(Number((to * rule.step).toFixed(3)), rule.min, rule.max));
  };
  const button = 'grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-panel2 transition hover:border-faint disabled:opacity-40';
  const about = note ?? from?.note ?? rule.help;
  return (
    <div id={id} className="scroll-mt-32 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-40 flex-1">
          <div className="text-sm font-medium">
            {name}
            {unit && <span className="font-normal text-mute">, {unit}</span>}
          </div>
          {from && (
            <div className="mt-1">
              <From>{from.source}</From>
            </div>
          )}
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <button type="button" aria-label={`Less: ${name}`} disabled={value === null || value <= rule.min} onClick={() => step(-1)} className={button}>
            <Minus className="size-4" />
          </button>
          <NumberBox value={value} onChange={(v) => v !== null && onChange(v)} rule={rule} label={name} className="flex-1 sm:w-36 sm:flex-none" />
          <button type="button" aria-label={`More: ${name}`} disabled={value !== null && value >= rule.max} onClick={() => step(1)} className={button}>
            <Plus className="size-4" />
          </button>
        </div>
      </div>
      {slide && value !== null && (
        <div className="mt-1">
          <Slider label={name} value={value} min={slide[0]} max={slide[1]} step={slide[2] ?? rule.step} onChange={onChange} text={`${rule.unit.startsWith('$') ? '$' : ''}${show(value)}${rule.unit === '%' ? '%' : ''} ${unit}`.trim()} />
        </div>
      )}
      {children}
      {about && <p className="mt-1.5 text-xs text-mute">{about}</p>}
      {from?.guess && onSure && (
        <button type="button" onClick={onSure} className="min-h-11 text-sm font-medium text-accent">
          This number is right
        </button>
      )}
    </div>
  );
}

/** Two to four choices side by side, each a full-size button. */
export function Choice<T extends string | number | boolean | null>({ options, value, onChange, label }: { options: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-xl border border-line bg-panel2 p-1">
      {options.map((o) => (
        <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)} className={cx('min-h-11 min-w-0 flex-1 rounded-lg px-2 text-sm font-medium transition', o.value === value ? 'bg-panel text-ink shadow-sm ring-1 ring-accent' : 'text-mute hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
