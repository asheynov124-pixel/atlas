import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { jobBadge, raceToShow } from '../factory/words';
import { houseLine, houseToShow } from '../house/words';
import { tradeLine, tradeToShow } from '../trade/words';
import type { ListJobsResponse } from '../../../server/factory/types';
import type { DuelResponse } from '../../../server/duel/types';
import type { ListHousesResponse } from '../../../server/house/types';
import type { ListTradesResponse } from '../../../server/trade/types';

/** `needs` means it is stuck, or finished, until you do something. Everything else is just news. */
export type News = { text: string; to: string; needs: boolean };

/** What is going on in each workflow, by its address. Looked up on opening and when you come back, never on a timer. */
export function useNews(on: boolean) {
  const [news, setNews] = useState<Record<string, News | undefined>>({});
  useEffect(() => {
    if (!on) return;
    const load = async () => {
      const [races, duel, houses, trades] = await Promise.all([api.get<ListJobsResponse>('/factory').catch(() => null), api.get<DuelResponse>('/duel').catch(() => null), api.get<ListHousesResponse>('/house').catch(() => null), api.get<ListTradesResponse>('/trade').catch(() => null)]);
      const race = (kind: 'factory' | 'clone'): News | undefined => {
        const j = raceToShow(races?.jobs ?? [], kind);
        if (!j) return;
        const { label, tone } = jobBadge(j.status, j.finishState);
        return { text: `${label}: ${j.name ?? j.ask}`, to: `/factory/${j.id}`, needs: j.status === 'ready' || tone === 'warn' };
      };
      const week = duel?.current;
      const text = week?.status === 'open' ? 'Your turn to answer' : week?.status === 'asking' ? 'The AIs are answering' : !week && duel?.past[0]?.status === 'scored' ? 'Last week’s results are in' : null;
      const house = houseToShow(houses?.houses ?? []);
      const trade = tradeToShow(trades?.trades ?? []);
      setNews({
        '/factory': race('factory'),
        '/factory?kind=clone': race('clone'),
        '/duel': text ? { text, to: '/duel', needs: week?.status === 'open' } : undefined,
        // A verdict stays the latest news for good, so it only counts as needing you while the job is stuck.
        '/house': house && { text: houseLine(house), to: `/house/${house.id}`, needs: house.status === 'waiting' || house.status === 'paused' },
        '/trade': trade && { text: tradeLine(trade), to: `/trade/${trade.id}`, needs: trade.due || trade.status === 'paused' },
      });
    };
    load();
    const back = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [on]);
  return news;
}
