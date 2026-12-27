import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Bot, Clapperboard, Factory, FileText, FlaskConical, Hammer, HousePlus, Mail, PenTool, Presentation, Skull, Swords, Table2, Telescope, Trash2, Trophy } from 'lucide-react';
import type { Made } from '../../../server/library';
import { money, timeAgo } from '../../lib/api';
import { cx } from '../ui';
import { STATES } from './words';

const ICONS: Record<Made['kind'], any> = { app: Hammer, race: Factory, research: Telescope, doc: FileText, agent: Bot, lab: FlaskConical, house: HousePlus, trade: Skull, forecast: Trophy, test: Hammer, mail: Mail, gone: Trash2 };
const BY_WORD: Record<string, any> = { Slides: Presentation, Spreadsheet: Table2, Whiteboard: PenTool, Animation: Clapperboard, 'Clone and beat': Swords };

/** One thing that was made. `usd` is the amount to show, so the same row works for a month or for all time. */
export function MadeRow({ made: m, usd, detail, action }: { made: Made; usd?: number; detail?: boolean; action?: ReactNode }) {
  const Icon = BY_WORD[m.what] ?? ICONS[m.kind];
  const inside = (
    <>
      <Icon className="size-[1.125rem] shrink-0 text-mute" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate leading-snug">{m.name}</span>
        {detail && m.detail && <span className="line-clamp-2 text-sm leading-snug text-mute">{m.detail}</span>}
        <span className="block text-[13px] leading-snug text-mute">
          {[m.what, m.at && timeAgo(m.at)].filter(Boolean).join(', ')}
          {m.state && <span className={m.state === 'working' ? 'text-accent' : 'text-warn'}>, {STATES[m.state]}</span>}
        </span>
      </span>
      {usd !== undefined && <span className={cx('shrink-0 text-sm tabular-nums', usd < 0.005 && 'text-mute')}>{usd >= 0.005 ? money(usd) : m.inRace ? 'In the race' : 'Free'}</span>}
    </>
  );
  const box = 'flex min-h-14 min-w-0 flex-1 items-center gap-3.5 rounded-lg py-2 text-[15px] md:-mx-3 md:px-3';
  return (
    <li className="flex items-center gap-1">
      {m.to ? (
        <Link to={m.to} className={cx(box, 'outline-accent hover:bg-panel2 focus-visible:outline-2')}>
          {inside}
        </Link>
      ) : (
        <div className={box}>{inside}</div>
      )}
      {action}
    </li>
  );
}
