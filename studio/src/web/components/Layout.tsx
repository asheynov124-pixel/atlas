import { useEffect, useId, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Home, LayoutGrid, Mail, Hammer, Telescope, FileText, Bot, FlaskConical, Store, Factory, Swords, Trophy, Gamepad2, HousePlus, Skull, Settings, Menu, X, Sun, Moon, LogOut } from 'lucide-react';
import { api, dollars, money } from '../lib/api';
import { useBackupProblem, useShared, useSpendLimit } from '../lib/store';
import { cx } from './ui';

const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/made', label: 'Everything you made', icon: LayoutGrid },
  { to: '/arcade', label: 'Arcade', icon: Gamepad2 },
  { to: '/factory', label: 'App factory', icon: Factory, workflow: true },
  { to: '/factory?kind=clone', label: 'Clone and beat', icon: Swords, workflow: true },
  { to: '/duel', label: 'Forecast duel', icon: Trophy, workflow: true },
  { to: '/house', label: 'Buy a house or walk away', icon: HousePlus, workflow: true },
  { to: '/trade', label: 'Kill my trade', icon: Skull, workflow: true },
  { to: '/build', label: 'Build', icon: Hammer },
  { to: '/research', label: 'Research', icon: Telescope },
  { to: '/docs', label: 'Documents', icon: FileText },
  { to: '/agents', label: 'Agents', icon: Bot },
  { to: '/lab', label: 'Lab', icon: FlaskConical },
  { to: '/mail', label: 'Email and calendar', icon: Mail },
  { to: '/market', label: 'Marketplace', icon: Store },
];

export function Logo({ className }: { className?: string }) {
  // Unique per copy: a shared id breaks when the first copy is hidden, which it is on phones.
  const id = useId();
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--c-accent)" />
          <stop offset="1" stopColor="var(--c-accent2)" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${id})`} />
      <path d="M9 23 16 8l7 15M11.8 18h8.4" stroke="white" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function useTheme() {
  const [light, setLight] = useState(() => {
    try {
      return localStorage.getItem('atlas-theme') === 'light';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    document.documentElement.classList.toggle('light', light);
    try {
      localStorage.setItem('atlas-theme', light ? 'light' : 'dark');
    } catch {
      /* private mode */
    }
  }, [light]);
  return [light, setLight] as const;
}

export function Layout({ children, full }: { children: ReactNode; full?: boolean }) {
  const [open, setOpen] = useState(false);
  const [light, setLight] = useTheme();
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  const limit = useSpendLimit(loc.pathname);
  const backupProblem = useBackupProblem(loc.pathname);
  const { settings } = useShared();
  const links = NAV.filter((n) => !n.workflow || settings?.workflows?.enabled);
  // Two entries share /factory, so tell them apart by the rest of the address.
  const clone = loc.pathname === '/factory' && loc.search === '?kind=clone';

  const nav = (
    <nav className="flex h-full flex-col gap-1 overflow-y-auto p-3 *:shrink-0">
      <div className="mb-4 flex items-center gap-2.5 px-2 pt-1">
        <Logo className="size-7" />
        <div className="leading-tight">
          <div className="text-[15px] font-semibold tracking-tight">Atlas Studio</div>
          <div className="text-[12px] text-faint">build · research · agents</div>
        </div>
      </div>
      {links.map((n) => (
        <NavLink
          key={n.to}
          to={n.to}
          end={n.end}
          className={({ isActive }) =>
            cx('flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition max-md:min-h-11 pointer-coarse:min-h-11', (n.to.startsWith('/factory') ? isActive && n.to.includes('?') === clone : isActive) ? 'bg-panel2 font-medium text-ink' : 'text-mute hover:bg-panel2/60 hover:text-ink')
          }
        >
          <n.icon className="size-4" />
          {n.label}
        </NavLink>
      ))}
      <div className="mt-auto space-y-1">
        {limit && (
          <Link to="/settings#spend" className="mb-2 block shrink-0 rounded-lg border border-line px-2.5 py-2 text-xs text-mute hover:text-ink">
            <span className="flex justify-between gap-2">
              This month
              <span className="font-medium text-ink">
                {money(limit.spent)}
                {limit.on && <span className="font-normal text-mute"> of {dollars(limit.usd)}</span>}
              </span>
            </span>
            {limit.on && (
              <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-line">
                <span
                  className={cx('block h-full rounded-full', limit.state === 'paused' ? 'bg-bad' : limit.state === 'near' ? 'bg-warn' : 'bg-accent')}
                  style={{ width: `${Math.min(100, (limit.spent / limit.usd) * 100)}%` }}
                />
              </span>
            )}
          </Link>
        )}
        <NavLink to="/settings" className={({ isActive }) => cx('flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm max-md:min-h-11 pointer-coarse:min-h-11', isActive ? 'bg-panel2 text-ink' : 'text-mute hover:text-ink')}>
          <Settings className="size-4" /> Settings
        </NavLink>
        <div className="flex gap-1">
          <button onClick={() => setLight(!light)} className="flex flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-mute hover:text-ink" title="Toggle theme">
            {light ? <Moon className="size-4" /> : <Sun className="size-4" />} {light ? 'Dark' : 'Light'}
          </button>
          <button
            onClick={() => api.post('/auth/logout').then(() => location.reload())}
            className="rounded-lg px-2.5 py-2 text-mute hover:text-ink"
            title="Sign out"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </nav>
  );

  return (
    <div className="flex h-full">
      <aside className="hidden w-56 shrink-0 border-r border-line bg-panel md:block">{nav}</aside>
      {open && (
        <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={() => setOpen(false)}>
          <aside className="h-full w-64 border-r border-line bg-panel" onClick={(e) => e.stopPropagation()}>
            {nav}
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className={cx('flex h-12 shrink-0 items-center gap-2 border-b px-1.5 md:hidden', loc.pathname === '/' ? 'border-transparent' : 'border-line')}>
          <button onClick={() => setOpen(true)} aria-label="Menu">
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          <Logo className="size-6" />
          <span className="font-semibold">Atlas Studio</span>
        </div>
        {limit && (limit.state === 'near' || limit.state === 'paused') && (
          <div role="status" className={cx('flex items-center gap-3 border-b border-line px-4 text-sm', limit.state === 'paused' ? 'bg-bad/10' : 'bg-warn/10')}>
            <span className="min-w-0 flex-1 py-2">
              {limit.state === 'paused'
                ? `AI work is paused: you've reached your ${dollars(limit.usd)} monthly limit. It starts again on ${limit.resetsOn}.`
                : `You've used ${money(limit.spent)} of your ${dollars(limit.usd)} monthly limit.`}
            </span>
            <Link to="/settings#spend" className="inline-flex min-h-11 shrink-0 items-center font-medium text-accent">
              Change limit
            </Link>
          </div>
        )}
        {backupProblem && (
          <div role="status" className="flex items-center gap-3 border-b border-line bg-warn/10 px-4 text-sm">
            <span className="min-w-0 flex-1 py-2">Nightly backups have stopped working.</span>
            <Link to="/settings#backups" className="inline-flex min-h-11 shrink-0 items-center font-medium text-accent">
              See why
            </Link>
          </div>
        )}
        <main className={cx('min-h-0 flex-1', full ? 'overflow-hidden' : 'overflow-y-auto')}>{full ? children : <div className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8">{children}</div>}</main>
      </div>
    </div>
  );
}
