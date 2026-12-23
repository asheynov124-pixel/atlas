import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, KeyRound, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useShared, modelLabel } from '../lib/store';
import { cx } from './ui';

const FAMILY_DOT: Record<string, string> = {
  anthropic: 'bg-[#d97757]',
  openai: 'bg-[#10a37f]',
  xai: 'bg-white',
  google: 'bg-[#4285f4]',
  nous: 'bg-[#a855f7]',
  openrouter: 'bg-[#6366f1]',
  ollama: 'bg-[#f59e0b]',
  mock: 'bg-mute',
};

/**
 * One picker for every model on the platform. Shows unconfigured providers greyed out with
 * a link to add the key, plus "role" shortcuts (Default, Fast…) that follow Settings.
 */
export function ModelPicker({ value, onChange, allowRoles = false, compact = false, className }: { value: string; onChange: (v: string) => void; allowRoles?: boolean; compact?: boolean; className?: string }) {
  const { providers, settings } = useShared();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [alignRight, setAlignRight] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', h);
    return () => document.removeEventListener('pointerdown', h);
  }, []);

  const isRole = !value.includes(':');
  const resolved = isRole ? settings?.models?.[value] ?? value : value;
  const pid = resolved.split(':')[0];
  const label = isRole ? `${value[0].toUpperCase()}${value.slice(1)} · ${modelLabel(resolved, providers)}` : modelLabel(value, providers);

  const roles = ['default', 'build', 'fast', 'research', 'docs'];
  const ql = q.toLowerCase();

  return (
    <div ref={ref} className={cx('relative', className)}>
      <button
        type="button"
        onClick={(e) => {
          // The menu is 320px wide: open it leftwards when it wouldn't fit to the right.
          setAlignRight(e.currentTarget.getBoundingClientRect().left + 328 > window.innerWidth);
          setOpen((o) => !o);
        }}
        className={cx('inline-flex max-w-full items-center gap-2 rounded-lg border border-line bg-panel2 text-left text-xs hover:border-faint', compact ? 'h-7 px-2' : 'h-8 px-2.5')}
        title={resolved}
      >
        <span className={cx('size-2 shrink-0 rounded-full', FAMILY_DOT[pid] ?? 'bg-accent')} />
        <span className="truncate">{label}</span>
        <ChevronDown className="size-3.5 shrink-0 text-mute" />
      </button>
      {open && (
        <div className={cx(alignRight ? 'right-0' : 'left-0', 'absolute bottom-full z-40 mb-1 max-h-[60vh] w-80 overflow-y-auto rounded-xl border border-line bg-panel p-1.5 shadow-2xl max-md:fixed max-md:inset-x-3 max-md:bottom-3 max-md:mb-0 max-md:w-auto')}>
          <div className="sticky top-0 z-10 mb-1 flex items-center gap-2 rounded-lg border border-line bg-panel2 px-2">
            <Search className="size-3.5 text-mute" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search models…" className="h-8 w-full bg-transparent text-xs outline-none" />
          </div>
          {allowRoles && !q && (
            <div className="mb-1 border-b border-line pb-1">
              <div className="px-2 py-1 text-[12px] font-semibold uppercase tracking-wider text-faint">Follow settings</div>
              {roles.map((r) => (
                <Item key={r} active={value === r} onClick={() => (onChange(r), setOpen(false))}>
                  <span className="capitalize">{r}</span>
                  <span className="ml-auto truncate text-faint">{modelLabel(settings?.models?.[r] ?? '', providers)}</span>
                </Item>
              ))}
            </div>
          )}
          {providers?.map((p) => {
            const models = p.models.filter((m) => !ql || m.id.toLowerCase().includes(ql) || (m.label ?? '').toLowerCase().includes(ql) || p.family.toLowerCase().includes(ql));
            if (!models.length) return null;
            return (
              <div key={p.id} className="mb-1">
                <div className="flex items-center gap-2 px-2 py-1 text-[12px] font-semibold uppercase tracking-wider text-faint">
                  <span className={cx('size-1.5 rounded-full', FAMILY_DOT[p.id] ?? 'bg-accent')} />
                  {p.family}
                  <span className="font-normal normal-case tracking-normal">({p.label})</span>
                  {!p.configured && (
                    <Link to="/settings" className="tap ml-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap normal-case tracking-normal text-accent" onClick={() => setOpen(false)}>
                      <KeyRound className="size-3" /> add key
                    </Link>
                  )}
                </div>
                {models.slice(0, q ? 50 : 12).map((m) => {
                  const ref2 = `${p.id}:${m.id}`;
                  return (
                    <Item key={ref2} active={value === ref2} disabled={!p.configured} onClick={() => (onChange(ref2), setOpen(false))}>
                      <span className="truncate">{m.label ?? m.id}</span>
                      <span className="ml-auto flex gap-1">
                        {m.tags?.slice(0, 2).map((t) => (
                          <span key={t} className="rounded bg-panel2 px-1 text-[12px] text-faint">
                            {t}
                          </span>
                        ))}
                      </span>
                    </Item>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Item({ children, active, onClick, disabled }: { children: React.ReactNode; active?: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cx('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-panel2 disabled:opacity-40', active && 'bg-accent/10 text-ink')}
    >
      <Check className={cx('size-3 shrink-0', active ? 'text-accent' : 'opacity-0')} />
      {children}
    </button>
  );
}
