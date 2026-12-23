import { useState } from 'react';
import { Star, Scale, Clock, BadgeCheck, CheckCircle2, Plug, BookOpen, Bot, LayoutTemplate, Puzzle, Terminal, Globe } from 'lucide-react';
import { timeAgo } from '../../lib/api';
import { Badge, cx } from '../ui';
import { fmtStars, type MarketItem } from './types';

const TYPE_ICON = {
  template: LayoutTemplate,
  skill: BookOpen,
  mcp: Plug,
  plugin: Puzzle,
  agent: Bot,
} as const;

function Preview({ item }: { item: MarketItem }) {
  const [failed, setFailed] = useState(false);
  const Icon = TYPE_ICON[item.type];
  if (!item.image || failed) {
    const initials = (item.name || '?')
      .replace(/[^A-Za-z0-9 ]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('');
    return (
      <div className="relative grid aspect-[2/1] place-items-center overflow-hidden bg-gradient-to-br from-accent/25 via-panel2 to-accent2/20">
        <Icon className="absolute right-3 top-3 size-4 text-mute" />
        <span className="text-2xl font-semibold tracking-tight text-ink/80">{initials}</span>
      </div>
    );
  }
  return (
    <div className="aspect-[2/1] overflow-hidden bg-panel2">
      <img src={item.image} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" />
    </div>
  );
}

export function MarketCard({ item, onOpen }: { item: MarketItem; onOpen: () => void }) {
  const showImage = item.type === 'template' || (item.type !== 'agent' && !!item.image);
  const Icon = TYPE_ICON[item.type];
  return (
    <button onClick={onOpen} className="group flex flex-col overflow-hidden rounded-xl border border-line bg-panel text-left transition hover:-translate-y-0.5 hover:border-faint hover:shadow-[0_12px_40px_-20px_var(--c-accent)]">
      {showImage && <Preview item={item} />}
      <div className="flex flex-1 flex-col p-3.5">
        <div className="flex items-start gap-2.5">
          {!showImage &&
            (item.avatar ? (
              <img src={item.avatar} alt="" loading="lazy" className="size-8 shrink-0 rounded-lg border border-line bg-panel2" onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')} />
            ) : (
              <div className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-panel2 text-accent">
                <Icon className="size-4" />
              </div>
            ))}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-semibold">{item.name}</span>
              {item.official && <BadgeCheck className="size-3.5 shrink-0 text-accent2" aria-label="Official" />}
            </div>
            {item.owner && (
              <div className="truncate text-[11px] text-faint">
                {item.owner}/{item.repo}
                {item.path ? `/${item.path}` : ''}
              </div>
            )}
          </div>
          {item.installed && (
            <Badge tone="good" className="shrink-0">
              <CheckCircle2 className="size-3" /> Installed
            </Badge>
          )}
        </div>
        <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-mute">{item.description || <span className="italic text-faint">No description</span>}</p>
        {item.mcp && (
          <div className="mt-2 flex items-center gap-1.5 truncate rounded-md bg-panel2 px-2 py-1 font-mono text-[10.5px] text-mute">
            {item.mcp.transport === 'http' ? <Globe className="size-3 shrink-0" /> : <Terminal className="size-3 shrink-0" />}
            <span className="truncate">{item.mcp.summary}</span>
          </div>
        )}
        {item.agent && (
          <div className="mt-2 flex flex-wrap gap-1">
            {item.agent.tools.map((t) => (
              <Badge key={t}>{t}</Badge>
            ))}
          </div>
        )}
        <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3 text-[11px] text-faint">
          {item.stars != null && (
            <span className="inline-flex items-center gap-0.5">
              <Star className="size-3" /> {fmtStars(item.stars)}
            </span>
          )}
          {item.license && (
            <span className="inline-flex items-center gap-0.5">
              <Scale className="size-3" /> {item.license}
            </span>
          )}
          {item.updatedAt && (
            <span className="inline-flex items-center gap-0.5">
              <Clock className="size-3" /> {timeAgo(Date.parse(item.updatedAt))}
            </span>
          )}
          {item.language && <span className={cx('rounded bg-panel2 px-1')}>{item.language}</span>}
          {item.category && <span className="rounded bg-panel2 px-1">{item.category}</span>}
          {item.version && <span className="rounded bg-panel2 px-1">v{item.version}</span>}
        </div>
      </div>
    </button>
  );
}
