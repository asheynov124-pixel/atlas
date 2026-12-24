import type { ComponentType } from 'react';
import { Link } from 'react-router-dom';
import { cx } from '../ui';
import type { News } from './news';
import { CloneScene, DuelScene, FactoryScene, HouseScene, TradeScene } from './scenes';

type Workflow = { to: string; label: string; hint: string; Scene: ComponentType };

const FACTORY: Workflow = { to: '/factory', label: 'App factory', hint: 'Describe an app. Two AIs each build one, a third checks both, and you pick the winner.', Scene: FactoryScene };
const CLONE: Workflow = { to: '/factory?kind=clone', label: 'Clone and beat', hint: 'Name an app you like. Get your own version that fixes what its users complain about.', Scene: CloneScene };
const DUEL: Workflow = { to: '/duel', label: 'Forecast duel', hint: 'You against ChatGPT, Gemini and Grok on next week’s economic numbers.', Scene: DuelScene };
const HOUSE: Workflow = { to: '/house', label: 'Buy a house or walk away', hint: 'Paste a listing for a two-to-four-family. Get a yes or no, the highest price to offer, and the spreadsheet.', Scene: HouseScene };
const TRADE: Workflow = { to: '/trade', label: 'Kill my trade', hint: 'Name a stock you want to buy and why. It tries to talk you out of it before any money goes in.', Scene: TradeScene };

/** In the order they are shown. */
export const ALL = [FACTORY, CLONE, DUEL, HOUSE, TRADE];

const FOCUS = 'rounded-[1.25rem] outline-offset-4 outline-accent focus-visible:outline-2';

/** The five workflows, each with its own drawing. The app factory leads; the rest sit two across, or four on a wide screen. */
export function Workflows({ news }: { news: Record<string, News | undefined> }) {
  const one = (w: Workflow) => (
    <div key={w.to} className="min-w-0">
      <Link to={w.to} className={cx('block', FOCUS)}>
        <w.Scene />
        <h3 className="font-display mt-3 text-[1.1875rem] leading-[1.15] text-balance">{w.label}</h3>
        <p className="mt-1 text-[13px] leading-[1.4] text-mute text-pretty">{w.hint}</p>
      </Link>
      <NewsLine news={news[w.to]} />
    </div>
  );
  return (
    <section aria-labelledby="workflows" className="mt-7 md:mt-12">
      <h2 id="workflows" className="font-display text-[1.375rem] leading-tight">
        Workflows
      </h2>
      <p className="mt-0.5 text-sm text-mute">Start one and it runs by itself to a finished result.</p>

      <div className="mt-4 lg:grid lg:grid-cols-[1.5fr_1fr] lg:items-center lg:gap-x-7">
        <Link to={FACTORY.to} aria-label={`${FACTORY.label}. ${FACTORY.hint}`} className={cx('block', FOCUS)}>
          <FactoryScene />
          <Words w={FACTORY} className="lg:hidden" />
        </Link>
        <div className="min-w-0">
          <Link to={FACTORY.to} tabIndex={-1} aria-hidden className="hidden lg:block">
            <Words w={FACTORY} />
          </Link>
          <NewsLine news={news[FACTORY.to]} />
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-6 md:gap-x-6 md:gap-y-8 lg:grid-cols-4 lg:gap-x-5">{[CLONE, DUEL, HOUSE, TRADE].map(one)}</div>
    </section>
  );
}

function Words({ w, className }: { w: Workflow; className?: string }) {
  return (
    <div className={className}>
      <h3 className="font-display mt-3 text-2xl leading-tight">{w.label}</h3>
      <p className="mt-1 text-sm leading-normal text-mute text-pretty">{w.hint}</p>
    </div>
  );
}

/** News that can wait. What can't is already under the box. */
function NewsLine({ news }: { news?: News }) {
  if (!news || news.needs) return null;
  return (
    <Link to={news.to} className="mt-0.5 flex min-h-11 items-center py-1.5 text-sm leading-relaxed font-medium underline decoration-1 underline-offset-4 outline-accent hover:decoration-2 focus-visible:outline-2">
      <span className="line-clamp-3 min-w-0 pb-0.5">{news.text}</span>
    </Link>
  );
}
