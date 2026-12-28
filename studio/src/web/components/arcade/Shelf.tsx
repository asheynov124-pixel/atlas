import { useState } from 'react';
import { Link } from 'react-router-dom';
import { GOLDS_FOR_LOOK, PRIZE, type ArcadeCard } from '../../../server/arcade/types';
import { Modal, Spinner } from '../ui';
import { METAL } from './art';
import { CardFace } from './Cards';
import { beep } from './sound';
import { useArcade } from './state';

const LINK = 'inline-flex min-h-11 items-center justify-center rounded-lg px-5 font-medium';

export function Shelf({ high, onHigh }: { high: boolean; onHigh: (on: boolean) => void }) {
  const { data, failed, refresh } = useArcade();
  const [looking, setLooking] = useState<ArcadeCard | null>(null);
  if (!data)
    return failed ? (
      <div className="wrap">
        <h1 className="title">Your shelf couldn’t be loaded</h1>
        <button type="button" className="act" onClick={refresh}>
          Try again
        </button>
      </div>
    ) : (
      <div className="grid place-items-center py-20">
        <Spinner />
      </div>
    );
  const golds = data.cards.filter((c) => c.metal === 'gold').length;
  const spots: (ArcadeCard | null)[] = [...data.cards];
  while (spots.length < 4 || spots.length % 2) spots.push(null);
  const rows = Array.from({ length: spots.length / 2 }, (_, i) => spots.slice(i * 2, i * 2 + 2));
  return (
    <div className="wrap wide">
      <h1 className="title">Your trophy shelf</h1>
      <div className="goal">
        {golds >= GOLDS_FOR_LOOK ? (
          <button type="button" className="tap w-full text-left font-bold" aria-pressed={high} onClick={() => onHigh(!high)}>
            {high ? 'You’re in the high-roller room. Go back to red' : 'Three golds. Open the high-roller room'}
          </button>
        ) : (
          <b>
            {golds} of {GOLDS_FOR_LOOK} golds to open the high-roller room
          </b>
        )}
        <div aria-hidden>
          <i style={{ width: `${Math.min(100, (golds / GOLDS_FOR_LOOK) * 100)}%` }} />
        </div>
      </div>
      <div className="case">
        {rows.map((r, i) => (
          <div key={i}>
            <div className="shelf-row">
              {r.map((c, k) =>
                c ? (
                  <button
                    key={c.projectId}
                    type="button"
                    aria-label={`${c.name}. ${METAL[c.metal]}. ${c.line}.`}
                    onClick={() => {
                      beep(520, 0.1, 'triangle', 0.08);
                      setLooking(c);
                    }}
                  >
                    <CardFace card={c} />
                  </button>
                ) : i || k || !data.cards.length ? (
                  <span key={k} className="empty">
                    Your next app goes here
                  </span>
                ) : null,
              )}
            </div>
            <div className="plank" />
          </div>
        ))}
      </div>
      <p className="note">
        Metals come from real tests, and each app’s first one brings chips: {PRIZE.gold} for gold, {PRIZE.silver} for silver, {PRIZE.bronze} for bronze. Testing an app is free, and puts its picture on the card.
      </p>
      <Modal open={!!looking} onClose={() => setLooking(null)} title={looking?.name ?? ''}>
        {looking && (
          <div className="space-y-4">
            <p>
              <b>{METAL[looking.metal]}.</b> {looking.line}. {looking.next}
            </p>
            <div className="flex flex-col gap-2">
              <Link to={`/build/${looking.projectId}?view=app`} className={`${LINK} grad-bg text-white`}>
                Open it
              </Link>
              <Link to={`/build/${looking.projectId}?tab=test`} className={`${LINK} border border-line`}>
                {looking.metal === 'plain' ? 'Test it for free' : 'Test every button, free'}
              </Link>
              {looking.jobId && (
                <Link to={`/factory/${looking.jobId}`} className={`${LINK} border border-line`}>
                  See its race
                </Link>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
