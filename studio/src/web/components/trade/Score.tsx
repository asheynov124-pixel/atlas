import { Check, X } from 'lucide-react';
import { niceDate, usd } from '../../../server/house/maths';
import type { Scorecard, TradeJob } from '../../../server/trade/types';
import { timeAgo } from '../../lib/api';
import { Card, cx } from '../ui';
import { AnswerMark } from './Answer';
import { ANSWER_WORD, besideMarket, cardNote, cardRows, moved, price, rightWords, wouldBe } from './words';

const box = 'min-w-0 p-4 [overflow-wrap:anywhere] sm:p-5';
// The last day can be a weekend, so its closing price can be from a day before.
const ENDED = { date: 'It reached the last day. Closing price', stop: 'It fell to your “sell if it falls to” price', target: 'It reached your “sell if it reaches” price' };

/** What the stock really did after the answer, at each fixed look. */
export function ScoreCard({ job }: { job: TradeJob }) {
  const s = job.score;
  if (!s || !job.answer) return null;
  const last = s.end?.result ?? s.latest;
  const Mark = s.end?.right ? Check : X;
  return (
    <Card className={box}>
      <h2 className="font-semibold">What it did since</h2>
      <p className="mt-0.5 text-sm text-mute">
        {s.start ? `Counted from ${niceDate(s.start.date)}, when it closed at ${price(s.start.close)}.` : `Counted from the first closing price after this answer, on ${niceDate(s.from)} or the next trading day.`} Dividends count.
      </p>
      {last ? (
        <div className="mt-4">
          <p className="text-3xl font-bold capitalize leading-none tracking-tight tabular-nums">{moved(last.pct)}</p>
          <p className="mt-2 text-sm">
            {wouldBe(job.amount, last, !!s.end)} {besideMarket(last)} <span className="text-mute">{s.end ? `${ENDED[s.end.how]} on ${niceDate(s.end.date)}.` : s.latest && `Closing price on ${niceDate(s.latest.date)}.`}</span>
          </p>
        </div>
      ) : (
        <p className="mt-3 text-sm">Too soon to say. Nothing has closed since then.</p>
      )}
      {s.end && (
        <p className={cx('mt-3 flex items-center gap-2 font-medium', s.end.right === null && 'text-mute')}>
          {s.end.right !== null && <Mark aria-hidden className={cx('size-5 shrink-0', s.end.right ? 'text-good' : 'text-bad')} strokeWidth={3} />}
          {rightWords(job.answer.kind, s.end.right)}
        </p>
      )}
      <ul className="mt-4 divide-y divide-line border-t border-line text-sm">
        {s.checks.map((c) => (
          <li key={c.label} className="flex items-baseline justify-between gap-3 py-2.5">
            <span className="min-w-0">
              <span className="font-medium">{c.label}</span> <span className="text-mute">{niceDate(c.date)}</span>
            </span>
            <span className="shrink-0 text-right">
              {c.result ? (
                <>
                  <span className="block font-medium tabular-nums">{moved(c.result.pct)}</span>
                  {c.result.marketPct !== null && <span className="block text-xs text-mute tabular-nums">S&amp;P 500 {moved(c.result.marketPct)}</span>}
                </>
              ) : (
                <span className="text-mute">Not yet</span>
              )}
            </span>
          </li>
        ))}
      </ul>
      {s.end && s.end.how !== 'date' && <p className="mt-2 text-xs text-mute">These looks follow the stock itself, even after this trade was over.</p>}
      {(s.trouble || s.lookedAt) && (
        <p className="mt-2 text-xs text-mute">
          {s.trouble} {s.lookedAt && `Prices last looked up ${timeAgo(s.lookedAt)}.`}
        </p>
      )}
    </Card>
  );
}

/** How the answers have done, once at least one trade is over. */
export function ScorecardCard({ card }: { card: Scorecard }) {
  const rows = cardRows(card);
  if (!rows) return null;
  return (
    <Card className={box}>
      <h2 className="font-semibold">How the answers have done</h2>
      <ul className="mt-2 divide-y divide-line">
        {rows.map((r) => (
          <li key={r.kind} className="flex items-center gap-3 py-3">
            <AnswerMark kind={r.kind} className="size-8 text-lg" />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{ANSWER_WORD[r.kind]}</span>
              <span className="block text-sm text-mute">{r.said}</span>
            </span>
            <span className="shrink-0 text-right">
              <span className="block font-semibold tabular-nums">{usd(Math.abs(r.usd))}</span>
              <span className="block text-xs text-mute">{Math.round(r.usd) === 0 ? 'about even' : r.usd < 0 ? 'would be lost' : 'would be made'}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-sm text-mute">
        {cardNote(card)}
        {card.open > 0 && ` ${card.open} still being followed.`}
      </p>
    </Card>
  );
}
