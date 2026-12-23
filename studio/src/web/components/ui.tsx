import { forwardRef, useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes, type SelectHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2 } from 'lucide-react';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' | 'lg'; loading?: boolean; icon?: ReactNode }>(
  function Button({ variant = 'secondary', size = 'md', loading, icon, className, children, disabled, ...rest }, ref) {
    const v: Record<BtnVariant, string> = {
      primary: 'grad-bg text-white shadow-[0_6px_24px_-8px_var(--c-accent)] hover:brightness-110',
      secondary: 'bg-panel2 text-ink border border-line hover:border-faint',
      outline: 'border border-line text-ink hover:bg-panel2',
      ghost: 'text-mute hover:text-ink hover:bg-panel2',
      danger: 'bg-bad/15 text-bad border border-bad/30 hover:bg-bad/25',
    };
    const s = { sm: 'h-7 px-2.5 text-xs gap-1.5', md: 'h-9 px-3.5 text-sm gap-2', lg: 'h-11 px-5 text-[15px] gap-2' }[size];
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cx('inline-flex items-center justify-center rounded-lg font-medium transition select-none disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap', v[variant], s, className)}
        {...rest}
      >
        {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
        {children}
      </button>
    );
  },
);

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return (
    <input
      ref={ref}
      className={cx('h-9 w-full rounded-lg bg-panel2 border border-line px-3 text-sm text-ink placeholder:text-faint outline-none focus:border-accent/70 focus:ring-2 focus:ring-accent/20 transition', className)}
      {...rest}
    />
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return (
    <textarea
      ref={ref}
      className={cx('w-full rounded-lg bg-panel2 border border-line px-3 py-2 text-sm text-ink placeholder:text-faint outline-none focus:border-accent/70 focus:ring-2 focus:ring-accent/20 transition resize-y', className)}
      {...rest}
    />
  );
});

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx('h-9 rounded-lg bg-panel2 border border-line px-2.5 text-sm text-ink outline-none focus:border-accent/70', className)} {...rest}>
      {children}
    </select>
  );
}

export function Card({ className, children, onClick }: { className?: string; children: ReactNode; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={cx('rounded-xl border border-line bg-panel', onClick && 'cursor-pointer hover:border-faint transition', className)}>
      {children}
    </div>
  );
}

export function Badge({ children, tone = 'default', className }: { children: ReactNode; tone?: 'default' | 'good' | 'warn' | 'bad' | 'accent'; className?: string }) {
  const t = {
    default: 'bg-panel2 text-mute border-line',
    good: 'bg-good/10 text-good border-good/25',
    warn: 'bg-warn/10 text-warn border-warn/25',
    bad: 'bg-bad/10 text-bad border-bad/25',
    accent: 'bg-accent/10 text-accent border-accent/25',
  }[tone];
  return <span className={cx('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[12px] font-medium leading-none', t, className)}>{children}</span>;
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('size-4 animate-spin text-mute', className)} />;
}

export function Dots() {
  return (
    <span className="dot-pulse inline-flex gap-1">
      <span className="size-1.5 rounded-full bg-mute" />
      <span className="size-1.5 rounded-full bg-mute" />
      <span className="size-1.5 rounded-full bg-mute" />
    </span>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="inline-flex shrink-0 items-center justify-center"
      >
        <span className={cx('relative h-5 w-9 rounded-full transition', checked ? 'grad-bg' : 'bg-line')}>
          <span className={cx('absolute top-0.5 size-4 rounded-full bg-white shadow transition', checked ? 'left-[18px]' : 'left-0.5')} />
        </span>
      </button>
      {label && <span className="text-sm">{label}</span>}
    </label>
  );
}

export function Modal({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 pt-[8vh] backdrop-blur-sm" onMouseDown={onClose}>
      <div className={cx('w-full rounded-2xl border border-line bg-panel shadow-2xl', wide ? 'max-w-4xl' : 'max-w-lg')} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="font-semibold">{title}</div>
          <button onClick={onClose} className="inline-flex shrink-0 items-center justify-center text-mute hover:text-ink" aria-label="Close">
            <X className="size-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: { id: T; label: ReactNode; icon?: ReactNode }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={cx('inline-flex max-w-full overflow-x-auto rounded-lg border border-line bg-panel2 p-0.5', className)}>
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={cx('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition', value === t.id ? 'bg-panel text-ink shadow-sm' : 'text-mute hover:text-ink')}
        >
          {t.icon}
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line px-6 py-14 text-center">
      {icon && <div className="mb-3 text-faint">{icon}</div>}
      <div className="font-semibold">{title}</div>
      {children && <div className="mt-1 max-w-md text-sm text-mute">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, icon }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="flex items-center gap-3">
        {icon && <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-panel2 text-accent">{icon}</div>}
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-mute">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// ——— toasts ———
type Toast = { id: number; text: string; tone: 'good' | 'bad' | 'default' };
let push: (t: Toast) => void = () => {};
let n = 0;
export function toast(text: string, tone: Toast['tone'] = 'default') {
  push({ id: ++n, text, tone });
}
export function Toaster() {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => {
    push = (t) => {
      setList((l) => [...l, t]);
      setTimeout(() => setList((l) => l.filter((x) => x.id !== t.id)), 4200);
    };
  }, []);
  return createPortal(
    <div className="fixed bottom-4 left-4 right-4 z-[60] flex flex-col items-end gap-2">
      {list.map((t) => (
        <div
          key={t.id}
          className={cx(
            'max-w-sm rounded-xl border px-4 py-2.5 text-sm shadow-xl backdrop-blur',
            t.tone === 'good' && 'border-good/30 bg-good/15 text-ink',
            t.tone === 'bad' && 'border-bad/30 bg-bad/15 text-ink',
            t.tone === 'default' && 'border-line bg-panel text-ink',
          )}
        >
          {t.text}
        </div>
      ))}
    </div>,
    document.body,
  );
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <div className="mb-1.5 text-xs font-medium text-mute">{label}</div>
      {children}
      {hint && <div className="mt-1 text-xs text-faint">{hint}</div>}
    </label>
  );
}
