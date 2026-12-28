import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BETS, type PracticeResponse } from '../../../server/arcade/types';
import { LIMIT_USD, type Side } from '../../../server/factory/types';
import { api } from '../../lib/api';
import { CostHint } from '../CostHint';
import { JOB_STATUS } from '../factory/words';
import { Select, toast } from '../ui';
import { Car } from './art';
import { beep } from './sound';
import { useArcade, useMachine } from './state';

const LIMITS = [3, 5, 10, 15, 25].filter((n) => n >= LIMIT_USD.min && n <= LIMIT_USD.max);

export function Garage() {
  const nav = useNavigate();
  const { data } = useArcade();
  const [m, setM] = useMachine();
  const [text, setText] = useState(m.idea?.text ?? '');
  const [mine, setMine] = useState<Side>('a');
  const [bet, setBet] = useState<number>(10);
  const [limit, setLimit] = useState<number>(LIMIT_USD.default);
  const [busy, setBusy] = useState<'real' | 'practice' | null>(null);
  const chips = data?.chips ?? 0;
  const chosen = bet <= chips ? bet : 0;
  const names = { a: data?.racers?.[0] ?? 'Orange car', b: data?.racers?.[1] ?? 'Blue car' };
  const kind = m.idea?.kind ?? 'dice';

  const go = async (what: 'real' | 'practice') => {
    setBusy(what);
    try {
      if (what === 'practice') {
        // Decided before the cars set off, so leaving half-way changes nothing.
        const result = await api.post<PracticeResponse>('/arcade/practice', { side: mine, chips: chosen });
        nav('/arcade/practice', { state: { ...result, side: mine, chips: chosen, kind, names } });
      } else {
        const r = await api.post<{ id: string }>('/arcade/race', { ask: text.trim(), limitUsd: limit, side: mine, chips: chosen });
        setM((x) => ({ ...x, idea: null }));
        nav(`/arcade/race/${r.id}`);
      }
    } catch (e) {
      toast((e as Error).message, 'bad');
      setBusy(null);
    }
  };

  return (
    <div className="wrap">
      {!!data?.races.length && (
        <section className="mt-4" aria-label="Your races">
          {data.races.slice(0, 4).map((r) => (
            <Link key={r.id} to={`/arcade/race/${r.id}`} className="going">
              <span className="min-w-0 flex-1 truncate font-bold">{r.name}</span>
              <span className="shrink-0 text-sm">{r.status === 'working' ? 'On the track now' : r.status === 'ready' ? 'At the finish' : JOB_STATUS[r.status].label}</span>
            </Link>
          ))}
        </section>
      )}
      <h1 className="title">Pick your racer</h1>
      <div className="bays">
        {(['a', 'b'] as const).map((s) => {
          const r = data?.record[names[s]];
          return (
            <button
              key={s}
              type="button"
              className="bay"
              aria-pressed={mine === s}
              onClick={() => {
                beep(500);
                setMine(s);
              }}
            >
              {mine === s && <em>Your pick</em>}
              <Car side={s} />
              <span className="block truncate px-2">{names[s]}</span>
              <small>{r ? `Won ${r.won} of ${r.ran}` : 'First race'}</small>
            </button>
          );
        })}
      </div>
      <div className="bets" role="group" aria-label="Play chips">
        <p>Play chips on {names[mine]}</p>
        {BETS.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={chosen === n}
            aria-label={n ? `${n} chips` : 'No chips, just watch'}
            disabled={n > chips}
            onClick={() => {
              beep(700);
              setBet(n);
            }}
          >
            {n}
          </button>
        ))}
      </div>
      <button type="button" className="act" disabled={!!busy} onClick={() => go('practice')}>
        {busy === 'practice' ? 'Warming up' : 'Practice race, free'}
      </button>
      <p className="note text-center">Pretend cars, nothing gets built, and your chips are in play.</p>

      <section className="real">
        <h2>Race for real</h2>
        {data && !data.racesOn ? (
          <p>
            Races are switched off. Turn on workflows in{' '}
            <Link to="/settings" className="tap font-bold underline">
              Settings
            </Link>{' '}
            to run one.
          </p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim() && !busy) go('real');
            }}
          >
            <p>Two AIs from different companies build your app, and you keep the one you like. This spends real money.</p>
            <label htmlFor="ask">What should they build?</label>
            <textarea id="ask" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Spin for an idea, or write your own" />
            <label className="limit">
              Stop spending at
              <Select className="h-11" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
                {LIMITS.map((n) => (
                  <option key={n} value={n}>
                    ${n}
                  </option>
                ))}
              </Select>
            </label>
            <CostHint className="on-paper mt-2" what="race" limit={limit} />
            <p className="mt-2">{chosen ? `Your ${chosen} chips say ${names[mine]} passes more checks. Another AI does the checking.` : 'No chips on this one. You’re just watching.'}</p>
            <button type="submit" className="act red" disabled={!text.trim() || !!busy}>
              {busy === 'real' ? 'Rolling out' : 'Start the real race'}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
